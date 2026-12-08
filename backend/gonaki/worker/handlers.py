import logging
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from gonaki.config import Settings
from gonaki.db.models import Field, Payment, Report, Scan
from gonaki.jobs import JobQueue
from gonaki.payments import PaymentRailError
from gonaki.reports.generator import ReportGenerator
from gonaki.reports.providers import ReportProvider
from gonaki.services.container import Services
from gonaki.services.outbreaks import OutbreakDetector

log = logging.getLogger("gonaki.worker")

DUE_FIELDS_BATCH = 200
RECONCILE_BATCH = 100


class JobHandlers:
    """What the worker does for each kind of job."""

    def __init__(self, settings: Settings):
        self.settings = settings
        self._report_provider = ReportProvider.from_settings(settings)

    def handle(self, session: Session, kind: str, payload: dict) -> None:
        handler = getattr(self, f"_{kind}", None)
        if handler is None:
            raise ValueError(f"Unknown job kind {kind}")

        handler(session, payload)

    def gave_up(self, session: Session, kind: str, payload: dict, error: str) -> None:
        """Records a job's final failure where the app and admin can see it, and gives back money for a scan that never ran."""
        if kind == "scan":
            scan = session.get(Scan, payload["scan_id"])
            if scan is None or scan.status in ("done", "failed"):
                return

            scan.status = "failed"
            scan.error = error[:500]
            Services(session, self.settings).checkout().refund_scan(scan)
        elif kind == "report":
            self._failed_report(session, payload["scan_id"], error)
        elif kind == "payout":
            payment = session.get(Payment, payload["payment_id"])
            if payment is not None and payment.status == "sending":
                self._interrupted_payout(payment)

    def _scan(self, session: Session, payload: dict) -> None:
        scan = session.get(Scan, payload["scan_id"])
        if scan is None or scan.status not in ("queued", "processing"):
            return

        scan.status = "processing"
        session.flush()
        services = Services(session, self.settings)
        services.scans().process(scan)

        if scan.status == "done":
            JobQueue(session).enqueue("bonus", {"scan_id": scan.id}, dedupe_key=f"bonus:{scan.id}")
        elif scan.status == "no_clear_image":
            services.checkout().refund_scan(scan)

    def _report(self, session: Session, payload: dict) -> None:
        if self._report_provider is None:
            self._failed_report(session, payload["scan_id"], f"Reports are not configured for provider {self.settings.report_provider}")
            return

        scan = session.get(Scan, payload["scan_id"])
        if scan is not None:
            ReportGenerator(session, self._report_provider).generate(scan)

    def _bonus(self, session: Session, payload: dict) -> None:
        scan = session.get(Scan, payload["scan_id"])
        if scan is not None:
            for payment in Services(session, self.settings).bonuses().pay_for(scan):
                log.info("caretaker bonus %s queued", payment.id)

    def _payout(self, session: Session, payload: dict) -> None:
        """Sends one queued payout. It is committed as sending first, so a crash or retry can never send it twice."""
        payment = session.get(Payment, payload["payment_id"], with_for_update=True)
        if payment is not None and payment.status == "sending":
            self._interrupted_payout(payment)
        if payment is None or payment.status != "queued":
            return

        payment.status = "sending"
        session.commit()

        Services(session, self.settings).checkout().send(payment)
        log.info("payout %s %s: %s", payment.id, payment.purpose, payment.status)

    def _auto_scan(self, session: Session, payload: dict) -> None:
        field = session.get(Field, payload["field_id"], with_for_update=True)
        if field is None or not field.auto_scan or (field.next_auto_scan_on and field.next_auto_scan_on > date.today()):
            return

        Services(session, self.settings).checkout().auto_scan(field)

    def _schedule_auto_scans(self, session: Session, payload: dict) -> None:
        queue = JobQueue(session)
        due = session.scalars(
            select(Field.id)
            .where(Field.auto_scan, Field.next_auto_scan_on <= date.today())
            .order_by(Field.next_auto_scan_on, Field.id)
            .limit(DUE_FIELDS_BATCH)
        )

        for field_id in due:
            queue.enqueue("auto_scan", {"field_id": field_id}, dedupe_key=f"auto_scan:{field_id}")

    def _reconcile(self, session: Session, payload: dict) -> None:
        """Checks pending payments one at a time, each in its own transaction, so one bad payment can't stall the rest."""
        services = Services(session, self.settings)
        payments = services.payments()
        checkout = services.checkout()

        for payment_id in payments.pending_ids(RECONCILE_BATCH):
            payment = payments.lock_pending(payment_id)
            if payment is None:
                continue

            try:
                checkout.confirm(payment)
            except PaymentRailError as exc:
                log.warning("could not check payment %s: %s", payment.id, exc)
                payment.error = str(exc)[:500]
            session.commit()

    def _outbreaks(self, session: Session, payload: dict) -> None:
        for found in OutbreakDetector(session).run():
            log.info("outbreak alert %s: %s %d/%d", found.alert_id, found.crop, found.fields_weakened, found.fields_total)

    @staticmethod
    def _interrupted_payout(payment: Payment) -> None:
        payment.status = "unknown"
        payment.error = "The send was interrupted before its result was saved"

    @staticmethod
    def _failed_report(session: Session, scan_id: int, error: str) -> None:
        scan = session.get(Scan, scan_id)
        if scan is None:
            return

        report = scan.report or Report(scan_id=scan.id)
        report.status = "failed"
        report.error = error[:500]
        session.add(report)
