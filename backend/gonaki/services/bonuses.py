from sqlalchemy import select
from sqlalchemy.orm import Session

from gonaki.core.pricing import ScanPricer
from gonaki.db.models import Field, FieldCaretaker, Payment, Scan, User
from gonaki.payments import PaymentService
from gonaki.services.budgets import BudgetLedger, InsufficientBudget

MIN_FLAGGED_HECTARES = 0.1
RECOVERED_SHARE = 0.5


class CaretakerBonuses:
    """Pays the field's caretakers over Fiber when a patch flagged in the last scan is healthy again."""

    def __init__(self, session: Session, payments: PaymentService, pricer: ScanPricer):
        self.session = session
        self.payments = payments
        self.pricer = pricer
        self.ledger = BudgetLedger(session)

    def recovered(self, scan: Scan) -> bool:
        if scan.previous_scan_id is None or not scan.summary:
            return False

        previous = self.session.get(Scan, scan.previous_scan_id)
        flagged_before = _flagged(previous.summary)
        flagged_now = _flagged(scan.summary)

        return flagged_before >= MIN_FLAGGED_HECTARES and flagged_now <= flagged_before * RECOVERED_SHARE

    def pay_for(self, scan: Scan) -> list[Payment]:
        """Queues one bonus per caretaker with a wallet, charged to the season budget, at most once per scan."""
        field: Field = scan.field
        budget = self.ledger.open_for(field.id)

        if not field.caretaker_bonus_ngn or budget is None or budget.status != "active" or not self.recovered(scan):
            return []
        if self.session.scalars(select(Payment.id).where(Payment.scan_id == scan.id, Payment.purpose == "bonus")).first():
            return []

        caretakers = self._caretakers_with_wallets(field.id)
        share = field.caretaker_bonus_ngn // len(caretakers) if caretakers else 0
        if not share:
            return []

        queued: list[Payment] = []
        for caretaker in caretakers:
            try:
                self.ledger.charge(budget, "bonus", share, scan_id=scan.id)
            except InsufficientBudget:
                break

            queued.append(self.payments.queue_send(user_id=caretaker.id, field_id=field.id, purpose="bonus",
                                                   price=self.pricer.naira(share), destination=caretaker.fiber_pubkey,
                                                   scan_id=scan.id, budget_id=budget.id))

        return queued

    def _caretakers_with_wallets(self, field_id: int) -> list[User]:
        return list(
            self.session.scalars(
                select(User)
                .join(FieldCaretaker, FieldCaretaker.user_id == User.id)
                .where(FieldCaretaker.field_id == field_id, User.fiber_pubkey.is_not(None))
                .order_by(User.id)
                .limit(10)
            )
        )


def _flagged(summary: dict | None) -> float:
    if not summary:
        return 0.0
    return float(summary.get("stressed_ha", 0)) + float(summary.get("weakening_ha", 0))

