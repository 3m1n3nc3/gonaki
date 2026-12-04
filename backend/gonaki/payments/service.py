import time
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from gonaki.core.pricing import Price
from gonaki.db.models import Payment
from gonaki.jobs import JobQueue
from gonaki.payments.rail import InvoiceState, PaymentOutcomeUnknown, PaymentRail, PaymentRailError, TransferState

INVOICE_TO_STATUS = {
    InvoiceState.OPEN: "pending",
    InvoiceState.RECEIVED: "pending",
    InvoiceState.PAID: "paid",
    InvoiceState.EXPIRED: "expired",
    InvoiceState.CANCELLED: "cancelled",
}
TRANSFER_TO_STATUS = {
    TransferState.PENDING: "pending",
    TransferState.SUCCEEDED: "paid",
    TransferState.FAILED: "failed",
}


class PaymentService:
    """Records every payment and keeps its status in step with the payment rail.

    Money coming in is an invoice the customer pays. Money going out is queued with the work that owes it and sent
    once by the worker's payout job, so a retried job can never pay twice.
    """

    def __init__(self, session: Session, rail: PaymentRail, invoice_expiry_seconds: int):
        self.session = session
        self.rail = rail
        self.invoice_expiry_seconds = invoice_expiry_seconds

    def request(self, *, user_id: int, field_id: int | None, purpose: str, price: Price, description: str) -> Payment:
        """Creates an invoice the customer's wallet pays."""
        invoice = self.rail.create_invoice(price.shannons, description, self.invoice_expiry_seconds)
        payment = Payment(
            user_id=user_id,
            field_id=field_id,
            purpose=purpose,
            direction="in",
            amount_ngn=price.naira,
            amount_shannons=price.shannons,
            rail=self.rail.name,
            rail_ref=invoice.ref,
            request=invoice.request,
            status="pending",
            expires_at=invoice.expires_at,
        )

        self.session.add(payment)
        self.session.flush()
        return payment

    def queue_send(self, *, user_id: int, field_id: int | None, purpose: str, price: Price, destination: str | None,
                   **links) -> Payment:
        """Records money owed to a customer's wallet and queues the job that sends it.

        Without a destination the payment is recorded as failed, and is sent again once the customer links a wallet.
        """
        payment = Payment(
            user_id=user_id,
            field_id=field_id,
            purpose=purpose,
            direction="out",
            amount_ngn=price.naira,
            amount_shannons=price.shannons,
            rail=self.rail.name,
            counterparty=destination,
            status="queued" if destination else "failed",
            error=None if destination else "No wallet linked",
            **links,
        )

        self.session.add(payment)
        self.session.flush()
        if destination:
            JobQueue(self.session).enqueue("payout", {"payment_id": payment.id}, dedupe_key=f"payout:{payment.id}")

        return payment

    def dispatch(self, payment: Payment) -> None:
        """Sends a payment the worker has already marked as sending and committed."""
        try:
            transfer = self.rail.send(payment.counterparty, payment.amount_shannons)
        except PaymentOutcomeUnknown as exc:
            payment.status = "unknown"
            payment.error = str(exc)[:500]
            return
        except PaymentRailError as exc:
            payment.status = "failed"
            payment.error = str(exc)[:500]
            return

        payment.rail_ref = transfer.ref
        self._apply(payment, TRANSFER_TO_STATUS[transfer.state], transfer.error)

    def refresh(self, payment: Payment, client_settle_ms: int | None = None, wait_seconds: float = 0) -> bool:
        """Re-reads a pending payment from the rail, polling for up to wait_seconds while it stays pending.

        Returns True when this call saw it become paid.
        """
        if payment.status != "pending" or not payment.rail_ref:
            return False

        deadline = time.monotonic() + wait_seconds
        payment.checked_at = datetime.now(timezone.utc)
        status, error = self._read(payment)
        while status == "pending" and time.monotonic() < deadline:
            time.sleep(0.15)
            status, error = self._read(payment)

        if status == "paid" and client_settle_ms is not None:
            payment.settle_ms = max(0, min(client_settle_ms, 600_000))
        return self._apply(payment, status, error)

    def pending_ids(self, limit: int = 100) -> list[int]:
        """Pending payments that have waited longest since their last check."""
        return list(
            self.session.scalars(
                select(Payment.id)
                .where(Payment.status == "pending", Payment.rail == self.rail.name)
                .order_by(Payment.checked_at.asc().nulls_first(), Payment.id)
                .limit(limit)
            )
        )

    def lock_pending(self, payment_id: int) -> Payment | None:
        """Locks one pending payment, skipping it when the API or another worker holds it."""
        return self.session.scalars(
            select(Payment)
            .where(Payment.id == payment_id, Payment.status == "pending")
            .with_for_update(skip_locked=True)
            .execution_options(populate_existing=True)
        ).first()

    def _read(self, payment: Payment) -> tuple[str, str | None]:
        if payment.direction == "in":
            return INVOICE_TO_STATUS[self.rail.invoice_state(payment.rail_ref)], None

        transfer = self.rail.transfer_state(payment.rail_ref)
        return TRANSFER_TO_STATUS[transfer.state], transfer.error

    @staticmethod
    def _apply(payment: Payment, status: str, error: str | None) -> bool:
        became_paid = status == "paid" and payment.status != "paid"

        payment.status = status
        if error:
            payment.error = error[:500]
        if status == "paid":
            payment.settled_at = datetime.now(timezone.utc)

        return became_paid
