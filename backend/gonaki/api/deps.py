from collections.abc import Iterator

from fastapi import Depends, Header, HTTPException, status
from sqlalchemy import Select, or_, select
from sqlalchemy.orm import Session

from gonaki.api.security import AuthError, Tokens
from gonaki.config import Settings, get_settings
from gonaki.db import session_scope
from gonaki.db.models import Field, FieldCaretaker, User
from gonaki.services.container import Services


def db() -> Iterator[Session]:
    """A request's session. Routes that hand out an invoice commit before returning so it is never unrecorded."""
    with session_scope() as session:
        yield session


def services(session: Session = Depends(db), settings: Settings = Depends(get_settings)) -> Services:
    return Services(session, settings)


def current_user(authorization: str = Header(default=""), session: Session = Depends(db),
                 settings: Settings = Depends(get_settings)) -> User:
    scheme, _, token = authorization.partition(" ")

    if scheme.lower() != "bearer" or not token:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Sign in first")
    try:
        user = session.get(User, Tokens(settings).read(token, "session"))
    except AuthError as exc:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, str(exc)) from exc
    if user is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Sign in again")

    return user


def admin_user(user: User = Depends(current_user)) -> User:
    if not user.is_admin:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only Gonaki admins can do this")
    return user


class FieldAccess:
    """Loads a field the current user owns, or, when allowed, looks after as a caretaker."""

    def __init__(self, allow_caretaker: bool):
        self.allow_caretaker = allow_caretaker

    def __call__(self, field_id: int, user: User = Depends(current_user), session: Session = Depends(db)) -> Field:
        field = session.get(Field, field_id)

        if field is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "We can't find that field")
        if field.owner_id == user.id:
            return field
        if self.allow_caretaker and session.get(FieldCaretaker, (field.id, user.id)):
            return field

        raise HTTPException(status.HTTP_404_NOT_FOUND, "We can't find that field")

    @staticmethod
    def visible_ids(user: User) -> Select:
        """Ids of the fields a user owns or looks after, as a subquery."""
        caretaking = select(FieldCaretaker.field_id).where(FieldCaretaker.user_id == user.id)
        return select(Field.id).where(or_(Field.owner_id == user.id, Field.id.in_(caretaking)))


owned_field = FieldAccess(allow_caretaker=False)
visible_field = FieldAccess(allow_caretaker=True)
