from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from gonaki.api.deps import current_user, db, services
from gonaki.api.schemas import CodeRequest, CodeSent, UserOut, UserUpdate, VerifyRequest
from gonaki.api.schemas import Session as SessionOut
from gonaki.api.security import AuthError, LoginCodes, Tokens, normalise_phone
from gonaki.config import Settings, get_settings
from gonaki.db.models import User
from gonaki.services.container import Services

router = APIRouter(tags=["auth"])


@router.post("/auth/code", response_model=CodeSent)
def send_code(body: CodeRequest, session: Session = Depends(db), settings: Settings = Depends(get_settings)):
    try:
        phone = normalise_phone(body.phone)
    except AuthError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc)) from exc

    try:
        code = LoginCodes(session, settings).issue(phone)
    except AuthError as exc:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, str(exc)) from exc

    return CodeSent(phone=phone, demo_code=code if settings.demo_mode else None)


@router.post("/auth/verify", response_model=SessionOut)
def verify_code(body: VerifyRequest, session: Session = Depends(db), settings: Settings = Depends(get_settings)):
    try:
        phone = normalise_phone(body.phone)
        LoginCodes(session, settings).verify(phone, body.code)
    except AuthError as exc:
        session.commit()
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, str(exc)) from exc

    user = session.scalars(select(User).where(User.phone == phone)).first()
    if user is None:
        user = User(phone=phone, lang=body.lang or "ha")
        session.add(user)
    user.is_admin = user.is_admin or phone in settings.admin_phone_list
    session.flush()

    return SessionOut(token=Tokens(settings).session_token(user), user=UserOut.of(user))


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(current_user)):
    return UserOut.of(user)


@router.patch("/me", response_model=UserOut)
def update_me(body: UserUpdate, user: User = Depends(current_user), session: Session = Depends(db),
              svc: Services = Depends(services)):
    for key, value in body.changes().items():
        setattr(user, key, value)
    session.flush()

    if body.fiber_pubkey:
        svc.checkout().pay_owed(user)

    return UserOut.of(user)
