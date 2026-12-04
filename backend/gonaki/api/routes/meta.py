from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from gonaki.api.deps import db, services
from gonaki.api.schemas import PestEntry
from gonaki.config import Settings, get_settings
from gonaki.core.crops import CROPS
from gonaki.db.models import PestCalendarEntry
from gonaki.payments import PaymentRailError
from gonaki.services.container import Services, fiber_rail

router = APIRouter(tags=["meta"])


@router.get("/config")
def app_config(svc: Services = Depends(services), settings: Settings = Depends(get_settings)):
    """What the app needs at start: how to reach Gonaki's Fiber node, prices and crops."""
    try:
        payment = fiber_rail().client_config()
    except PaymentRailError:
        payment = {"rail": "fiber", "pubkey": None, "peer": settings.fiber_public_peer, "currency": settings.fiber_currency}

    return {
        "payment": payment,
        "naira_per_ckb": svc.naira_per_ckb(),
        "price_per_hectare_ngn": settings.price_per_hectare_ngn,
        "min_scan_price_ngn": settings.min_scan_price_ngn,
        "demo_mode": settings.demo_mode,
        "crops": [
            {"key": c.key, "name": c.name, "name_ha": c.name_ha, "seasons": [s.value for s in c.seasons],
             "days_to_harvest": c.days_to_harvest}
            for c in CROPS.values()
        ],
    }


@router.get("/pest-calendar", response_model=list[PestEntry])
def pest_calendar(crop: str | None = None, month: int | None = Query(None, ge=1, le=12), session: Session = Depends(db)):
    query = select(PestCalendarEntry).where(PestCalendarEntry.active)
    if crop:
        query = query.where(PestCalendarEntry.crop == crop)
    if month:
        query = query.where(PestCalendarEntry.months.any(month))
    entries = session.scalars(query.order_by(PestCalendarEntry.crop, PestCalendarEntry.id).limit(200))

    return [PestEntry.model_validate(e, from_attributes=True) for e in entries]
