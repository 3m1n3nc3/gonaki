from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from gonaki.api.deps import FieldAccess, current_user, db
from gonaki.api.schemas import MAX_PAGE, AlertOut, AlertPage, FieldOut
from gonaki.db.models import CaretakerInvite, Field, FieldCaretaker, OutbreakAlert, OutbreakAlertField, User

router = APIRouter(tags=["community"])


def alert_out(alert: OutbreakAlert, my_field_ids: list[int]) -> AlertOut:
    pest = alert.likely_pest
    point = alert.centre_point

    return AlertOut(
        id=alert.id,
        crop=alert.crop,
        lon=point[0],
        lat=point[1],
        radius_km=alert.radius_km,
        fields_weakened=alert.fields_weakened,
        fields_total=alert.fields_total,
        summary=alert.summary,
        likely_pest={"name": pest.name, "name_ha": pest.name_ha, "kind": pest.kind, "signs": pest.signs,
                     "checks": pest.checks} if pest else None,
        my_field_ids=my_field_ids,
        created_at=alert.created_at,
    )


@router.get("/alerts", response_model=AlertPage)
def my_alerts(before_id: int | None = None, limit: int = Query(20, ge=1, le=MAX_PAGE),
              user: User = Depends(current_user), session: Session = Depends(db)):
    mine = FieldAccess.visible_ids(user)
    query = (
        select(OutbreakAlert, func.array_agg(OutbreakAlertField.field_id))
        .join(OutbreakAlertField, OutbreakAlertField.alert_id == OutbreakAlert.id)
        .where(OutbreakAlertField.field_id.in_(mine))
        .group_by(OutbreakAlert.id)
    )
    if before_id:
        query = query.where(OutbreakAlert.id < before_id)
    rows = session.execute(query.order_by(OutbreakAlert.id.desc()).limit(limit)).all()

    return AlertPage(items=[alert_out(alert, ids) for alert, ids in rows],
                     next_before_id=rows[-1][0].id if len(rows) == limit else None)


@router.post("/invites/{token}/accept", response_model=FieldOut)
def accept_invite(token: str, user: User = Depends(current_user), session: Session = Depends(db)):
    invite = session.get(CaretakerInvite, token, with_for_update=True)

    if invite is None or invite.used_by or invite.expires_at < datetime.now(timezone.utc):
        raise HTTPException(status.HTTP_410_GONE, "This invite has expired or been used already")
    field = session.get(Field, invite.field_id)
    if field.owner_id == user.id:
        raise HTTPException(status.HTTP_409_CONFLICT, "This is your own field, so you can't join it as a caretaker")

    invite.used_by = user.id
    if session.get(FieldCaretaker, (field.id, user.id)) is None:
        session.add(FieldCaretaker(field_id=field.id, user_id=user.id))
    session.flush()

    return FieldOut.of(field, user)
