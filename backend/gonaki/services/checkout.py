from datetime import date, datetime, timedelta, timezone

from sqlalchemy import exists, select
from sqlalchemy.orm import Session

from gonaki.core.pricing import Price
from gonaki.db.models import Budget, Field, Payment, Scan, User
from gonaki.jobs import JobQueue
from gonaki.payments import PaymentService
from gonaki.services.budgets import BudgetLedger, InsufficientBudget
from gonaki.services.scans import ScanService

OWED_BATCH = 50
IN_FLIGHT = ("queued", "sending", "pending")


class CheckoutService:
    """Sells scans and season budgets, turns settled payments into work, and gives money back when work can't happen."""

    def __init__(self, session: Session, scans: ScanService, payments: PaymentService):
        self.session = session
        self.scans = scans
        self.payments = payments
        self.ledger = BudgetLedger(session)
        self.jobs = JobQueue(session)

    def buy_scan(self, user: User, field: Field) -> Scan:
        """Quotes the newest clear image and opens an invoice for it. No clear image means no charge."""
        quote = self.scans.quote(field)

        if not quote.available:
            return self._record_no_image(field, "manual")

        scan = Scan(field_id=field.id, trigger="manual", status="awaiting_payment", scene_id=quote.scene.id,
                    acquired_at=quote.scene.acquired_at, cloud_fraction=quote.cloud_fraction, price_ngn=quote.price.naira)
        payment = self.payments.request(user_id=user.id, field_id=field.id, purpose="scan", price=quote.price,
                                        description=f"Gonaki scan: {field.name}")
        scan.payment_id = payment.id

        self.session.add(scan)
        self.session.flush()
        return scan

    def fund_budget(self, user: User, field: Field, cap_ngn: int) -> tuple[Budget, Payment]:
        """Opens a season budget for auto-scans and bonuses, paid as one invoice."""
        budget = self.ledger.start(field.id, cap_ngn)
        payment = self.payments.request(user_id=user.id, field_id=field.id, purpose="budget",
                                        price=self.scans.pricer.naira(cap_ngn), description=f"Gonaki season budget: {field.name}")

        budget.funding_payment_id = payment.id

        return budget, payment

    def confirm(self, payment: Payment, client_settle_ms: int | None = None, wait_seconds: float = 0) -> Payment:
        """Checks a payment with the rail and acts on it once it settles or lapses."""
        if self.payments.refresh(payment, client_settle_ms, wait_seconds):
            self._settle(payment)
        elif payment.status in ("expired", "cancelled", "failed"):
            self._lapse(payment)

        return payment

    def send(self, payment: Payment) -> None:
        """Sends a queued payout the worker has marked as sending, and puts the money back if the rail refuses it."""
        self.payments.dispatch(payment)

        if payment.status == "failed":
            self._lapse(payment)

    def auto_scan(self, field: Field) -> Scan | None:
        """Runs one scheduled scan, paid from the field's budget. Turns auto-scan off when the budget runs out."""
        budget = self.ledger.open_for(field.id)
        field.next_auto_scan_on = date.today() + timedelta(days=field.auto_scan_days)

        if budget is None or budget.status != "active":
            field.auto_scan = False
            return None

        quote = self.scans.quote(field)
        if not quote.available:
            field.next_auto_scan_on = date.today() + timedelta(days=1)
            return self._record_no_image(field, "auto")

        scan = Scan(field_id=field.id, trigger="auto", status="queued", scene_id=quote.scene.id,
                    acquired_at=quote.scene.acquired_at, cloud_fraction=quote.cloud_fraction, price_ngn=quote.price.naira)
        self.session.add(scan)
        self.session.flush()

        try:
            self.ledger.charge(budget, "scan", quote.price.naira, scan_id=scan.id)
        except InsufficientBudget:
            scan.status = "cancelled"
            scan.error = "Season budget used up"
            field.auto_scan = False
            return scan

        self.jobs.enqueue("scan", {"scan_id": scan.id}, dedupe_key=f"scan:{scan.id}")
        return scan

    def stop_auto_scans(self, field: Field, owner: User) -> Payment | None:
        """Turns auto-scans off, closes the budget and sends what is left to the owner's in-app wallet.

        Without a linked wallet the balance stays on the closed budget until the owner links one.
        """
        field.auto_scan = False
        field.next_auto_scan_on = None
        budget = self.ledger.open_for(field.id)

        if budget is None:
            return None

        budget.status = "closed"
        budget.closed_at = datetime.now(timezone.utc)
        self.session.flush()
        queued = self.pay_owed(owner)

        return next((p for p in queued if p.budget_id == budget.id), None)

    def pay_owed(self, owner: User) -> list[Payment]:
        """Sends a user what Gonaki owes them once they have a wallet: balances on closed budgets and unsent refunds."""
        if not owner.fiber_pubkey:
            return []

        queued: list[Payment] = []
        budgets = self.session.scalars(
            select(Budget).join(Field, Field.id == Budget.field_id)
            .where(Field.owner_id == owner.id, Budget.status == "closed", Budget.balance_ngn > 0)
            .order_by(Budget.id).limit(OWED_BATCH)
        )
        for budget in budgets:
            remaining = self.ledger.withdraw(budget)
            if remaining:
                queued.append(self.payments.queue_send(user_id=owner.id, field_id=budget.field_id, purpose="refund",
                                                       price=self.scans.pricer.naira(remaining), destination=owner.fiber_pubkey,
                                                       budget_id=budget.id))

        retried = Payment.__table__.alias("retried")
        unsent = self.session.scalars(
            select(Payment.refund_of)
            .where(Payment.user_id == owner.id, Payment.status == "failed", Payment.refund_of.is_not(None),
                   ~exists().where(retried.c.refund_of == Payment.refund_of, retried.c.status != "failed"))
            .distinct().limit(OWED_BATCH)
        )
        for original_id in list(unsent):
            queued.extend(self._refund_payer(self.session.get(Payment, original_id)))

        return queued

    def in_flight(self, field_id: int) -> bool:
        """True while money for this field is still on its way to someone."""
        return self.session.scalar(
            select(exists().where(Payment.field_id == field_id, Payment.direction == "out", Payment.status.in_(IN_FLIGHT)))
        )

    def refund_scan(self, scan: Scan) -> None:
        """Gives back what a scan cost when it produced no health map: to its budget, or to the wallet that paid."""
        if scan.trigger == "auto":
            self.ledger.refund_scan(scan.id)
        elif scan.payment is not None and scan.payment.status == "paid":
            self._refund_payer(scan.payment)

    def _settle(self, payment: Payment) -> None:
        if payment.purpose == "scan":
            scan = self.session.scalars(select(Scan).where(Scan.payment_id == payment.id)).first()
            if scan is None or scan.status != "awaiting_payment":
                self._refund_payer(payment)
                return

            scan.status = "queued"
            self.jobs.enqueue("scan", {"scan_id": scan.id}, dedupe_key=f"scan:{scan.id}")
        elif payment.purpose == "budget":
            budget = self.session.scalars(
                select(Budget).where(Budget.funding_payment_id == payment.id).with_for_update().execution_options(populate_existing=True)
            ).first()
            if budget is None or budget.status != "awaiting_funding":
                self._refund_payer(payment)
                return

            self.ledger.fund(budget, payment.amount_ngn, payment.id)
            field = self.session.get(Field, budget.field_id)
            field.auto_scan = True
            field.next_auto_scan_on = field.next_auto_scan_on or date.today()

    def _lapse(self, payment: Payment) -> None:
        if payment.purpose == "scan":
            scan = self.session.scalars(select(Scan).where(Scan.payment_id == payment.id)).first()
            if scan and scan.status == "awaiting_payment":
                scan.status = "cancelled"
        elif payment.purpose == "budget":
            budget = self.session.scalars(select(Budget).where(Budget.funding_payment_id == payment.id)).first()
            if budget and budget.status == "awaiting_funding":
                budget.status = "closed"
                budget.closed_at = datetime.now(timezone.utc)
        elif payment.purpose in ("bonus", "refund") and payment.budget_id:
            self.ledger.credit(self.session.get(Budget, payment.budget_id), payment.purpose, payment.amount_ngn,
                               scan_id=payment.scan_id)

    def _refund_payer(self, payment: Payment) -> list[Payment]:
        """Sends a settled invoice back to whoever paid it, at the amount they paid, unless a refund is already under way."""
        if self.session.scalars(select(Payment.id).where(Payment.refund_of == payment.id, Payment.status != "failed")).first():
            return []

        payer = self.session.get(User, payment.user_id)
        refund = self.payments.queue_send(user_id=payer.id, field_id=payment.field_id, purpose="refund",
                                          price=Price(payment.amount_ngn, payment.amount_shannons), destination=payer.fiber_pubkey,
                                          refund_of=payment.id)

        return [refund]

    def _record_no_image(self, field: Field, trigger: str) -> Scan:
        scan = Scan(field_id=field.id, trigger=trigger, status="no_clear_image", price_ngn=0,
                    completed_at=datetime.now(timezone.utc))

        self.session.add(scan)
        self.session.flush()
        return scan
