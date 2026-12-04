from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel
from pydantic import Field as PydanticField
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from gonaki.api.deps import admin_user, db
from gonaki.api.routes.community import alert_out
from gonaki.api.schemas import MAX_PAGE, AlertPage, PaymentOut, PaymentPage, PestEntry, ScanOut, ScanPage
from gonaki.api.security import Tokens
from gonaki.config import get_settings
from gonaki.db.models import AppSetting, Field, OutbreakAlert, Payment, PestCalendarEntry, Scan, User
from gonaki.jobs import JobQueue
from gonaki.services.container import Services

router = APIRouter(prefix="/admin", tags=["admin"], dependencies=[Depends(admin_user)])

MAP_POINTS_LIMIT = 2000


class RateUpdate(BaseModel):
    naira_per_ckb: float = PydanticField(gt=0, le=100_000)


@router.get("/overview")
def overview(session: Session = Depends(db)):
    week_ago = datetime.now(timezone.utc) - timedelta(days=7)
    scan_counts = dict(session.execute(
        select(Scan.status, func.count()).where(Scan.created_at >= week_ago).group_by(Scan.status)).all())
    revenue = session.execute(
        select(func.coalesce(func.sum(Payment.amount_ngn), 0), func.count(), func.avg(Payment.settle_ms))
        .where(Payment.direction == "in", Payment.status == "paid", Payment.settled_at >= week_ago)
    ).one()
    paid_out = session.scalar(select(func.coalesce(func.sum(Payment.amount_ngn), 0))
                              .where(Payment.direction == "out", Payment.status == "paid", Payment.settled_at >= week_ago))
    points = session.execute(
        select(Field.id, Field.name, Field.crop, Field.hectares, func.ST_X(func.ST_Centroid(Field.boundary)),
               func.ST_Y(func.ST_Centroid(Field.boundary)))
        .order_by(Field.id.desc()).limit(MAP_POINTS_LIMIT)
    ).all()

    return {
        "farmers": session.scalar(select(func.count()).select_from(User)),
        "fields": session.scalar(select(func.count()).select_from(Field)),
        "hectares": round(session.scalar(select(func.coalesce(func.sum(Field.hectares), 0))), 1),
        "auto_scan_fields": session.scalar(select(func.count()).select_from(Field).where(Field.auto_scan)),
        "week": {
            "scans": scan_counts,
            "revenue_ngn": revenue[0],
            "payments": revenue[1],
            "avg_settle_ms": round(revenue[2]) if revenue[2] is not None else None,
            "paid_out_ngn": paid_out,
        },
        "field_points": [{"id": r[0], "name": r[1], "crop": r[2], "hectares": round(r[3], 2), "lon": r[4], "lat": r[5]}
                         for r in points],
        "queue": dict(session.execute(select(Scan.status, func.count()).where(
            Scan.status.in_(("queued", "processing", "awaiting_payment"))).group_by(Scan.status)).all()),
    }


@router.get("/scans", response_model=ScanPage)
def scans(before_id: int | None = None, status_filter: str | None = Query(None, alias="status"),
          limit: int = Query(30, ge=1, le=MAX_PAGE), session: Session = Depends(db)):
    query = select(Scan)
    if before_id:
        query = query.where(Scan.id < before_id)
    if status_filter:
        query = query.where(Scan.status == status_filter)
    rows = list(session.scalars(query.order_by(Scan.id.desc()).limit(limit)))
    tokens = Tokens(get_settings())

    return ScanPage(items=[ScanOut.of(s, tokens.image_token(s.id)) for s in rows],
                    next_before_id=rows[-1].id if len(rows) == limit else None)


@router.get("/payments", response_model=PaymentPage)
def payments(before_id: int | None = None, limit: int = Query(30, ge=1, le=MAX_PAGE), session: Session = Depends(db)):
    query = select(Payment)
    if before_id:
        query = query.where(Payment.id < before_id)
    rows = list(session.scalars(query.order_by(Payment.id.desc()).limit(limit)))

    return PaymentPage(items=[PaymentOut.of(p) for p in rows], next_before_id=rows[-1].id if len(rows) == limit else None)


@router.get("/outbreaks", response_model=AlertPage)
def outbreaks(before_id: int | None = None, limit: int = Query(30, ge=1, le=MAX_PAGE), session: Session = Depends(db)):
    query = select(OutbreakAlert)
    if before_id:
        query = query.where(OutbreakAlert.id < before_id)
    rows = list(session.scalars(query.order_by(OutbreakAlert.id.desc()).limit(limit)))

    return AlertPage(items=[alert_out(a, []) for a in rows], next_before_id=rows[-1].id if len(rows) == limit else None)


@router.post("/run-scheduled", status_code=status.HTTP_202_ACCEPTED)
def run_scheduled_now(session: Session = Depends(db)):
    """Makes every auto-scan field due today and queues the scheduler, reconciliation and outbreak check."""
    made_due = session.execute(
        update(Field).where(Field.auto_scan).values(next_auto_scan_on=date.today())
    ).rowcount
    queue = JobQueue(session)
    for kind in ("schedule_auto_scans", "reconcile", "outbreaks"):
        queue.enqueue(kind, dedupe_key=f"admin:{kind}", max_attempts=1)

    return {"fields_due": made_due}


@router.put("/settings/rate")
def set_rate(body: RateUpdate, session: Session = Depends(db)):
    setting = session.get(AppSetting, Services.NAIRA_PER_CKB_KEY) or AppSetting(key=Services.NAIRA_PER_CKB_KEY)
    setting.value = {"rate": body.naira_per_ckb}
    session.add(setting)

    return {"naira_per_ckb": body.naira_per_ckb}


@router.get("/pest-calendar", response_model=list[PestEntry])
def all_pests(crop: str | None = None, session: Session = Depends(db)):
    query = select(PestCalendarEntry)
    if crop:
        query = query.where(PestCalendarEntry.crop == crop)
    entries = session.scalars(query.order_by(PestCalendarEntry.crop, PestCalendarEntry.id).limit(500))

    return [PestEntry.model_validate(e, from_attributes=True) for e in entries]


@router.post("/pest-calendar", response_model=PestEntry, status_code=status.HTTP_201_CREATED)
def add_pest(body: PestEntry, session: Session = Depends(db)):
    entry = PestCalendarEntry(**body.model_dump(exclude={"id"}))
    session.add(entry)
    session.flush()

    return PestEntry.model_validate(entry, from_attributes=True)


@router.put("/pest-calendar/{entry_id}", response_model=PestEntry)
def edit_pest(entry_id: int, body: PestEntry, session: Session = Depends(db)):
    entry = session.get(PestCalendarEntry, entry_id)
    if entry is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Entry not found")

    for key, value in body.model_dump(exclude={"id"}).items():
        setattr(entry, key, value)

    return PestEntry.model_validate(entry, from_attributes=True)
