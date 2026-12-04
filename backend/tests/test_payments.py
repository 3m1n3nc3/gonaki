import itertools
from datetime import date, datetime, timedelta, timezone

import pytest
from geoalchemy2.shape import from_shape
from sqlalchemy import select

from gonaki.core.geo import FieldShape
from gonaki.core.pricing import ScanPricer
from gonaki.core.sentinel import Scene
from gonaki.db.models import Budget, BudgetEntry, Field, FieldCaretaker, Job, Payment, Scan, User
from gonaki.payments import PaymentService
from gonaki.payments.rail import (
    Invoice,
    InvoiceState,
    PaymentOutcomeUnknown,
    PaymentRail,
    PaymentRailError,
    Transfer,
    TransferState,
)
from gonaki.services.bonuses import CaretakerBonuses
from gonaki.services.checkout import CheckoutService
from gonaki.services.outbreaks import OutbreakDetector
from gonaki.services.scans import ScanQuote

PUBKEY = "02" + "ab" * 32


class FakeRail(PaymentRail):
    """An in-memory rail whose invoices and transfers the test settles by hand."""

    name = "fiber"

    def __init__(self):
        self.refs = itertools.count(1)
        self.invoices: dict[str, InvoiceState] = {}
        self.transfers: dict[str, Transfer] = {}
        self.sent: list[tuple[str, int]] = []
        self.fail_sends = False

    def create_invoice(self, amount, description, expiry_seconds):
        ref = f"inv{next(self.refs)}"
        self.invoices[ref] = InvoiceState.OPEN
        return Invoice(ref, f"request-{ref}", amount, datetime.now(timezone.utc) + timedelta(seconds=expiry_seconds))

    def invoice_state(self, ref):
        return self.invoices[ref]

    def send(self, destination, amount):
        if self.fail_sends:
            raise PaymentRailError("no route")
        self.sent.append((destination, amount))
        transfer = Transfer(f"tx{next(self.refs)}", TransferState.SUCCEEDED)
        self.transfers[transfer.ref] = transfer
        return transfer

    def transfer_state(self, ref):
        return self.transfers[ref]

    def client_config(self):
        return {}


class FakeScans:
    """Quotes a fixed price, with or without a clear image."""

    def __init__(self, pricer: ScanPricer, available: bool = True):
        self.pricer = pricer
        self.available = available

    def quote(self, field):
        scene = Scene("S2A_32PMU_20261202_0_L2A", "32PMU", datetime(2026, 12, 2, tzinfo=timezone.utc), 1.0, 5.0, "") \
            if self.available else None
        return ScanQuote(field.id, self.pricer.scan(field.hectares), scene, 0.01 if scene else None, [])


@pytest.fixture
def pricer():
    return ScanPricer(60, 100, 9.0)


@pytest.fixture
def rail():
    return FakeRail()


@pytest.fixture
def owner(session):
    user = User(phone="+2348030000101", fiber_pubkey=PUBKEY)
    session.add(user)
    session.flush()
    return user


def make_field(session, owner, lon=8.43, lat=11.77, crop="maize", **extra):
    shape = FieldShape.from_pin(lon, lat, 5)
    field = Field(owner_id=owner.id, name="Test", crop=crop, season="rainy", boundary=from_shape(shape.polygon, srid=4326),
                  hectares=shape.hectares, mgrs_tile=shape.mgrs_tile, **extra)
    session.add(field)
    session.flush()
    return field


def checkout(session, rail, pricer, available=True):
    return CheckoutService(session, FakeScans(pricer, available), PaymentService(session, rail, 900))


def pay_out(service, payment):
    """Does what the worker's payout job does once the payment is committed as sending."""
    payment.status = "sending"
    service.send(payment)


def jobs_for(session, scan):
    return list(session.scalars(select(Job).where(Job.dedupe_key == f"scan:{scan.id}")))


def test_paid_scan_is_queued_once(session, rail, pricer, owner):
    service = checkout(session, rail, pricer)
    field = make_field(session, owner)

    scan = service.buy_scan(owner, field)
    rail.invoices[scan.payment.rail_ref] = InvoiceState.PAID
    service.confirm(scan.payment, client_settle_ms=80)
    service.confirm(scan.payment)

    assert scan.status == "queued"
    assert scan.payment.status == "paid" and scan.payment.settle_ms == 80
    assert len(jobs_for(session, scan)) == 1


def test_no_clear_image_is_not_charged(session, rail, pricer, owner):
    scan = checkout(session, rail, pricer, available=False).buy_scan(owner, make_field(session, owner))

    assert scan.status == "no_clear_image"
    assert scan.payment_id is None and not rail.invoices


def test_expired_invoice_cancels_scan(session, rail, pricer, owner):
    service = checkout(session, rail, pricer)
    scan = service.buy_scan(owner, make_field(session, owner))

    rail.invoices[scan.payment.rail_ref] = InvoiceState.EXPIRED
    service.confirm(scan.payment)

    assert scan.status == "cancelled" and scan.payment.status == "expired"


def test_budget_funds_auto_scans_until_used_up(session, rail, pricer, owner):
    service = checkout(session, rail, pricer)
    field = make_field(session, owner)

    budget, payment = service.fund_budget(owner, field, 500)
    rail.invoices[payment.rail_ref] = InvoiceState.PAID
    service.confirm(payment)

    assert budget.status == "active" and budget.balance_ngn == 500
    assert field.auto_scan and field.next_auto_scan_on == date.today()

    first = service.auto_scan(field)
    second = service.auto_scan(field)

    assert first.status == "queued" and budget.balance_ngn == 200
    assert second.status == "cancelled" and not field.auto_scan
    assert budget.balance_ngn == 200


def test_stopping_auto_scans_refunds_the_rest(session, rail, pricer, owner):
    service = checkout(session, rail, pricer)
    field = make_field(session, owner)
    budget, payment = service.fund_budget(owner, field, 900)
    rail.invoices[payment.rail_ref] = InvoiceState.PAID
    service.confirm(payment)
    service.auto_scan(field)

    refund = service.stop_auto_scans(field, owner)
    queued = refund.status
    pay_out(service, refund)

    assert queued == "queued"
    assert refund.status == "paid" and refund.amount_ngn == 600
    assert rail.sent == [(PUBKEY, pricer.to_shannons(600))]
    assert budget.status == "closed" and budget.balance_ngn == 0
    assert not field.auto_scan


def test_second_active_budget_is_refused(session, rail, pricer, owner):
    service = checkout(session, rail, pricer)
    field = make_field(session, owner)
    _, payment = service.fund_budget(owner, field, 500)
    rail.invoices[payment.rail_ref] = InvoiceState.PAID
    service.confirm(payment)

    with pytest.raises(ValueError):
        service.fund_budget(owner, field, 500)


def bonus_setup(session, rail, pricer, owner, caretakers=2, bonus=300):
    service = checkout(session, rail, pricer)
    field = make_field(session, owner, caretaker_bonus_ngn=bonus)
    _, payment = service.fund_budget(owner, field, 1000)
    rail.invoices[payment.rail_ref] = InvoiceState.PAID
    service.confirm(payment)

    for n in range(caretakers):
        user = User(phone=f"+234803000020{n}", fiber_pubkey="03" + f"{n:02x}" * 32)
        session.add(user)
        session.flush()
        session.add(FieldCaretaker(field_id=field.id, user_id=user.id))

    before = Scan(field_id=field.id, trigger="auto", status="done", summary={"stressed_ha": 0.8, "weakening_ha": 0.4})
    session.add(before)
    session.flush()
    after = Scan(field_id=field.id, trigger="auto", status="done", previous_scan_id=before.id,
                 summary={"stressed_ha": 0.1, "weakening_ha": 0.2})
    session.add(after)
    session.flush()

    bonuses = CaretakerBonuses(session, service.payments, pricer)
    budget = session.scalars(select(Budget).where(Budget.field_id == field.id)).one()
    return service, bonuses, budget, after


def test_recovery_pays_caretakers_once(session, rail, pricer, owner):
    service, bonuses, budget, scan = bonus_setup(session, rail, pricer, owner)

    queued = bonuses.pay_for(scan)
    again = bonuses.pay_for(scan)
    for payment in queued:
        pay_out(service, payment)

    assert [p.status for p in queued] == ["paid", "paid"]
    assert [p.amount_ngn for p in queued] == [150, 150]
    assert again == [] and len(rail.sent) == 2
    assert budget.balance_ngn == 700


def test_failed_bonus_goes_back_to_budget(session, rail, pricer, owner):
    service, bonuses, budget, scan = bonus_setup(session, rail, pricer, owner, caretakers=1)
    rail.fail_sends = True

    payment = bonuses.pay_for(scan)[0]
    pay_out(service, payment)
    entries = session.scalars(select(BudgetEntry.amount_ngn).where(BudgetEntry.budget_id == budget.id, BudgetEntry.kind == "bonus"))

    assert payment.status == "failed"
    assert budget.balance_ngn == 1000
    assert sorted(entries) == [-300, 300]


def test_lost_answer_is_not_treated_as_failed(session, rail, pricer, owner):
    service, bonuses, budget, scan = bonus_setup(session, rail, pricer, owner, caretakers=1)
    rail.send = lambda destination, amount: (_ for _ in ()).throw(PaymentOutcomeUnknown("read timeout"))

    payment = bonuses.pay_for(scan)[0]
    pay_out(service, payment)

    assert payment.status == "unknown"
    assert budget.balance_ngn == 700


def test_no_bonus_without_recovery(session, rail, pricer, owner):
    _, bonuses, _, scan = bonus_setup(session, rail, pricer, owner)
    scan.summary = {"stressed_ha": 0.8, "weakening_ha": 0.4}

    assert bonuses.pay_for(scan) == []


def test_unusable_auto_scan_goes_back_to_budget_once(session, rail, pricer, owner):
    service = checkout(session, rail, pricer)
    field = make_field(session, owner)
    budget, payment = service.fund_budget(owner, field, 500)
    rail.invoices[payment.rail_ref] = InvoiceState.PAID
    service.confirm(payment)
    scan = service.auto_scan(field)

    scan.status = "no_clear_image"
    service.refund_scan(scan)
    service.refund_scan(scan)

    assert budget.balance_ngn == 500


def test_unusable_paid_scan_refunds_the_payer_once(session, rail, pricer, owner):
    service = checkout(session, rail, pricer)
    scan = service.buy_scan(owner, make_field(session, owner))
    rail.invoices[scan.payment.rail_ref] = InvoiceState.PAID
    service.confirm(scan.payment)

    scan.status = "failed"
    service.refund_scan(scan)
    service.refund_scan(scan)
    refunds = list(session.scalars(select(Payment).where(Payment.refund_of == scan.payment_id)))

    assert len(refunds) == 1
    assert refunds[0].amount_shannons == scan.payment.amount_shannons and refunds[0].status == "queued"


def test_invoice_paid_after_its_budget_was_replaced_is_refunded(session, rail, pricer, owner):
    service = checkout(session, rail, pricer)
    field = make_field(session, owner)
    _, first = service.fund_budget(owner, field, 500)
    service.fund_budget(owner, field, 700)

    rail.invoices[first.rail_ref] = InvoiceState.PAID
    service.confirm(first)
    refund = session.scalars(select(Payment).where(Payment.refund_of == first.id)).one()

    assert refund.amount_ngn == 500 and refund.direction == "out"


def test_balance_stays_owed_without_a_wallet(session, rail, pricer, owner):
    service = checkout(session, rail, pricer)
    field = make_field(session, owner)
    _, payment = service.fund_budget(owner, field, 500)
    rail.invoices[payment.rail_ref] = InvoiceState.PAID
    service.confirm(payment)
    owner.fiber_pubkey = None

    assert service.stop_auto_scans(field, owner) is None
    assert service.ledger.owed(field.id) == 500


def test_outbreak_raised_once_for_nearby_weakened_fields(session, owner):
    weakened = {"weakened_ha": 2.0, "field_ha": 5.0}
    healthy = {"weakened_ha": 0.0, "field_ha": 5.0}
    now = datetime.now(timezone.utc)

    for n, summary in enumerate([weakened, weakened, weakened, healthy, healthy]):
        field = make_field(session, owner, lon=6.5 + n * 0.02, lat=10.2)
        session.add(Scan(field_id=field.id, trigger="manual", status="done", acquired_at=now, completed_at=now,
                         summary=summary, growth={"expected_decline": False}))
    far = make_field(session, owner, lon=7.5, lat=10.9)
    session.add(Scan(field_id=far.id, trigger="manual", status="done", acquired_at=now, completed_at=now,
                     summary=weakened, growth={"expected_decline": False}))
    session.flush()

    found = OutbreakDetector(session).run()
    again = OutbreakDetector(session).run()

    assert len(found) == 1
    assert found[0].fields_weakened == 3 and found[0].fields_total == 5
    assert again == []


def test_linking_a_wallet_pays_what_is_owed(session, rail, pricer, owner):
    service = checkout(session, rail, pricer)
    field = make_field(session, owner)
    _, payment = service.fund_budget(owner, field, 500)
    rail.invoices[payment.rail_ref] = InvoiceState.PAID
    service.confirm(payment)
    scan = service.buy_scan(owner, field)
    rail.invoices[scan.payment.rail_ref] = InvoiceState.PAID
    service.confirm(scan.payment)
    owner.fiber_pubkey = None
    service.stop_auto_scans(field, owner)
    scan.status = "failed"
    service.refund_scan(scan)

    owner.fiber_pubkey = PUBKEY
    queued = service.pay_owed(owner)

    assert sorted(p.amount_ngn for p in queued) == sorted([500, scan.payment.amount_ngn])
    assert service.ledger.owed(field.id) == 0
    assert service.pay_owed(owner) == []
