from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from gonaki.api.deps import current_user, db, services
from gonaki.api.schemas import MAX_PAGE, ConfirmRequest, PaymentOut, PaymentPage
from gonaki.db.models import Payment, User
from gonaki.payments import PaymentRailError
from gonaki.services.container import Services

router = APIRouter(prefix="/payments", tags=["payments"])

VISIBLE_STATUSES = ("queued", "sending", "pending", "paid", "failed", "unknown")
CONFIRM_WAIT_SECONDS = 3.0


@router.get("", response_model=PaymentPage)
def list_payments(before_id: int | None = None, limit: int = Query(20, ge=1, le=MAX_PAGE),
                  user: User = Depends(current_user), session: Session = Depends(db)):
    query = select(Payment).where(Payment.user_id == user.id, Payment.status.in_(VISIBLE_STATUSES))
    if before_id:
        query = query.where(Payment.id < before_id)
    payments = list(session.scalars(query.order_by(Payment.id.desc()).limit(limit)))

    return PaymentPage(items=[PaymentOut.of(p) for p in payments],
                       next_before_id=payments[-1].id if len(payments) == limit else None)


@router.post("/{payment_id}/confirm", response_model=PaymentOut)
def confirm(payment_id: int, body: ConfirmRequest, user: User = Depends(current_user), session: Session = Depends(db),
            svc: Services = Depends(services)):
    payment = session.scalars(
        select(Payment).where(Payment.id == payment_id, Payment.user_id == user.id).with_for_update()
    ).first()
    if payment is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Payment not found")

    try:
        svc.checkout().confirm(payment, body.settle_ms, wait_seconds=CONFIRM_WAIT_SECONDS)
    except PaymentRailError as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "We couldn't reach the payment service. Try again shortly.") from exc

    session.commit()
    return PaymentOut.of(payment)
