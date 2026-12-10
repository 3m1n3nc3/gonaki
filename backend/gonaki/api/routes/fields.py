import secrets
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from gonaki.api.deps import FieldAccess, current_user, db, owned_field, services, visible_field
from gonaki.api.schemas import (
    MAX_PAGE,
    BudgetOut,
    BudgetRequest,
    CaretakerOut,
    FieldCreate,
    FieldOut,
    FieldPage,
    FieldUpdate,
    HistoryOut,
    HistoryPoint,
    InviteOut,
    PaymentOut,
    QuoteOut,
    ScanOut,
    ScanPage,
)
from gonaki.api.security import Tokens
from gonaki.config import get_settings
from gonaki.core.crops import CropCalendar, Season
from gonaki.core.geo import FieldShape, FieldShapeError
from gonaki.db.models import Budget, CaretakerInvite, Field, FieldCaretaker, Payment, Scan, User
from gonaki.payments import PaymentRailError
from gonaki.services.container import Services

router = APIRouter(prefix="/fields", tags=["fields"])

INVITE_TTL = timedelta(days=7)
HISTORY_LIMIT = 60


def _latest_scans(session: Session, field_ids: list[int]) -> dict[int, Scan]:
    if not field_ids:
        return {}

    rows = session.scalars(
        select(Scan)
        .where(Scan.field_id.in_(field_ids), Scan.status == "done")
        .distinct(Scan.field_id)
        .order_by(Scan.field_id, Scan.acquired_at.desc(), Scan.id.desc())
    )
    return {scan.field_id: scan for scan in rows}


@router.get("", response_model=FieldPage)
def list_fields(before_id: int | None = None, limit: int = Query(20, ge=1, le=MAX_PAGE),
                user: User = Depends(current_user), session: Session = Depends(db)):
    query = select(Field).where(Field.id.in_(FieldAccess.visible_ids(user)))
    if before_id:
        query = query.where(Field.id < before_id)
    fields = list(session.scalars(query.order_by(Field.id.desc()).limit(limit)))
    latest = _latest_scans(session, [f.id for f in fields])

    return FieldPage(
        items=[FieldOut.of(f, user, latest.get(f.id)) for f in fields],
        next_before_id=fields[-1].id if len(fields) == limit else None,
    )


@router.post("", response_model=FieldOut, status_code=status.HTTP_201_CREATED)
def create_field(body: FieldCreate, user: User = Depends(current_user), session: Session = Depends(db)):
    try:
        if body.boundary:
            shape = FieldShape.from_geojson(body.boundary)
        else:
            shape = FieldShape.from_pin(body.pin.lon, body.pin.lat, body.pin.hectares)
    except FieldShapeError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc)) from exc

    field = Field(owner_id=user.id, name=body.name, crop=body.crop, season=body.season, planted_on=body.planted_on)
    field.reshape(shape)
    session.add(field)
    session.flush()

    return FieldOut.of(field, user)


@router.get("/{field_id}", response_model=FieldOut)
def get_field(field: Field = Depends(visible_field), user: User = Depends(current_user), session: Session = Depends(db)):
    return FieldOut.of(field, user, _latest_scans(session, [field.id]).get(field.id))


@router.patch("/{field_id}", response_model=FieldOut)
def update_field(body: FieldUpdate, field: Field = Depends(owned_field), user: User = Depends(current_user),
                 svc: Services = Depends(services)):
    if body.boundary is not None and svc.scans().unfinished(field.id):
        raise HTTPException(status.HTTP_409_CONFLICT, "A scan of this field isn't finished yet. Change the outline once it's done.")

    try:
        body.apply_to(field)
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc)) from exc

    if body.auto_scan_days and field.auto_scan:
        field.next_auto_scan_on = date.today() + timedelta(days=body.auto_scan_days)

    return FieldOut.of(field, user)


@router.delete("/{field_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_field(field: Field = Depends(owned_field), user: User = Depends(current_user),
                 session: Session = Depends(db), svc: Services = Depends(services)):
    checkout = svc.checkout()
    checkout.stop_auto_scans(field, user)

    if checkout.ledger.owed(field.id):
        raise HTTPException(status.HTTP_409_CONFLICT, "Link your wallet first so the rest of the season budget can be returned.")
    if checkout.in_flight(field.id):
        session.commit()
        raise HTTPException(status.HTTP_409_CONFLICT, "Your refund is on its way. Delete the field again in a minute.")

    session.delete(field)


@router.get("/{field_id}/quote", response_model=QuoteOut)
def quote(field: Field = Depends(visible_field), svc: Services = Depends(services)):
    result = svc.scans().quote(field)

    return QuoteOut(
        available=result.available,
        price_ngn=result.price.naira,
        price_ckb=result.price.ckb,
        scene_date=result.scene.acquired_at if result.scene else None,
        cloud_percent=round(result.cloud_fraction * 100, 1) if result.cloud_fraction is not None else None,
        skipped_scenes=len(result.skipped),
    )


@router.post("/{field_id}/scans", response_model=ScanOut, status_code=status.HTTP_201_CREATED)
def buy_scan(field: Field = Depends(visible_field), user: User = Depends(current_user), svc: Services = Depends(services),
             session: Session = Depends(db)):
    try:
        scan = svc.checkout().buy_scan(user, field)
    except PaymentRailError as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Payments are down right now. Try again soon.") from exc

    session.commit()
    return ScanOut.of(scan, None)


@router.get("/{field_id}/scans", response_model=ScanPage)
def list_scans(before_id: int | None = None, limit: int = Query(20, ge=1, le=MAX_PAGE),
               field: Field = Depends(visible_field), session: Session = Depends(db)):
    query = select(Scan).where(Scan.field_id == field.id)
    if before_id:
        query = query.where(Scan.id < before_id)
    scans = list(session.scalars(query.order_by(Scan.id.desc()).limit(limit)))
    tokens = Tokens(get_settings())

    return ScanPage(
        items=[ScanOut.of(s, tokens.image_token(s.id)) for s in scans],
        next_before_id=scans[-1].id if len(scans) == limit else None,
    )


@router.get("/{field_id}/history", response_model=HistoryOut)
def history(field: Field = Depends(visible_field), session: Session = Depends(db)):
    calendar = CropCalendar.for_key(field.crop)
    planted = field.planted_on or calendar.crop.default_planting(Season(field.season), date.today())
    scans = list(session.scalars(
        select(Scan)
        .where(Scan.field_id == field.id, Scan.status.in_(("done", "no_clear_image")), Scan.created_at >= planted)
        .order_by(Scan.id.desc())
        .limit(HISTORY_LIMIT)
    ))
    spent = session.scalar(select(func.coalesce(func.sum(Scan.price_ngn), 0)).where(
        Scan.field_id == field.id, Scan.status == "done", Scan.created_at >= planted))

    return HistoryOut(
        planted_on=planted,
        typical=calendar.typical_curve(planted),
        scans=[
            HistoryPoint(
                date=(s.acquired_at or s.created_at).date(),
                mean_ndvi=(s.summary or {}).get("mean_ndvi"),
                zones=(s.summary or {}).get("zones", {}),
                overall=(s.summary or {}).get("overall"),
                scan_id=s.id,
                trigger=s.trigger,
                status=s.status,
                price_ngn=s.price_ngn,
            )
            for s in reversed(scans)
        ],
        spent_ngn=spent,
    )


@router.get("/{field_id}/budget", response_model=BudgetOut | None)
def get_budget(field: Field = Depends(visible_field), svc: Services = Depends(services), session: Session = Depends(db)):
    budget = svc.checkout().ledger.open_for(field.id)
    return _budget_out(session, budget) if budget else None


@router.post("/{field_id}/budget", response_model=BudgetOut, status_code=status.HTTP_201_CREATED)
def start_budget(body: BudgetRequest, field: Field = Depends(owned_field), user: User = Depends(current_user),
                 svc: Services = Depends(services), session: Session = Depends(db)):
    field.auto_scan_days = body.auto_scan_days

    try:
        budget, _ = svc.checkout().fund_budget(user, field, body.cap_ngn)
    except ValueError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, str(exc)) from exc
    except PaymentRailError as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Payments are down right now. Try again soon.") from exc

    session.commit()
    return _budget_out(session, budget)


@router.delete("/{field_id}/budget", response_model=PaymentOut | None)
def stop_auto_scans(field: Field = Depends(owned_field), user: User = Depends(current_user), svc: Services = Depends(services),
                    session: Session = Depends(db)):
    refund = svc.checkout().stop_auto_scans(field, user)

    session.commit()
    return PaymentOut.of(refund) if refund else None


@router.get("/{field_id}/caretakers", response_model=list[CaretakerOut])
def caretakers(field: Field = Depends(owned_field), session: Session = Depends(db)):
    users = session.scalars(
        select(User).join(FieldCaretaker, FieldCaretaker.user_id == User.id)
        .where(FieldCaretaker.field_id == field.id).order_by(User.id).limit(MAX_PAGE)
    )
    return [CaretakerOut(id=u.id, name=u.name, phone=u.phone, has_wallet=bool(u.fiber_pubkey)) for u in users]


@router.post("/{field_id}/invites", response_model=InviteOut, status_code=status.HTTP_201_CREATED)
def invite_caretaker(field: Field = Depends(owned_field), session: Session = Depends(db)):
    invite = CaretakerInvite(token=secrets.token_urlsafe(16), field_id=field.id,
                             expires_at=datetime.now(timezone.utc) + INVITE_TTL)
    session.add(invite)

    return InviteOut(token=invite.token, expires_at=invite.expires_at)


@router.delete("/{field_id}/caretakers/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_caretaker(user_id: int, field: Field = Depends(owned_field), session: Session = Depends(db)):
    link = session.get(FieldCaretaker, (field.id, user_id))
    if link:
        session.delete(link)


def _budget_out(session: Session, budget: Budget) -> BudgetOut:
    payment = session.get(Payment, budget.funding_payment_id) if budget.funding_payment_id else None
    return BudgetOut(id=budget.id, cap_ngn=budget.cap_ngn, balance_ngn=budget.balance_ngn, status=budget.status,
                     funding_payment=PaymentOut.of(payment) if payment else None)
