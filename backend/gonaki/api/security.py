import hashlib
import hmac
import re
import secrets
from datetime import datetime, timedelta, timezone

import jwt
from sqlalchemy.orm import Session

from gonaki.config import Settings
from gonaki.db.models import LoginCode, User

CODE_TTL = timedelta(minutes=10)
RESEND_AFTER = timedelta(minutes=1)
MAX_CODE_ATTEMPTS = 5


class AuthError(Exception):
    pass


def normalise_phone(raw: str) -> str:
    """Nigerian numbers in E.164, accepting 0803..., 803... and +234803... forms."""
    digits = re.sub(r"\D", "", raw)

    if digits.startswith("234"):
        digits = digits[3:]
    digits = digits.lstrip("0")
    if not re.fullmatch(r"[789]\d{9}", digits):
        raise AuthError("Enter a Nigerian mobile number")

    return f"+234{digits}"


class LoginCodes:
    """One-time sign-in codes. In demo mode the code is returned to the app instead of sent by SMS."""

    def __init__(self, session: Session, settings: Settings):
        self.session = session
        self.settings = settings

    def issue(self, phone: str) -> str:
        """A new code, at most once a minute. Wrong guesses carry over until the previous code would have expired."""
        now = datetime.now(timezone.utc)
        code = f"{secrets.randbelow(1_000_000):06d}"
        record = self.session.get(LoginCode, phone, with_for_update=True) or LoginCode(phone=phone, attempts=0)

        if record.expires_at and record.expires_at - CODE_TTL + RESEND_AFTER > now:
            raise AuthError("Wait a minute before asking for another code")
        if record.expires_at and record.expires_at > now and record.attempts >= MAX_CODE_ATTEMPTS:
            raise AuthError("Too many wrong codes. Try again in a few minutes.")
        if record.expires_at is None or record.expires_at < now:
            record.attempts = 0

        record.code_hash = self._hash(phone, code)
        record.expires_at = now + CODE_TTL
        self.session.add(record)

        return code

    def verify(self, phone: str, code: str) -> None:
        record = self.session.get(LoginCode, phone, with_for_update=True)

        if record is None or record.expires_at < datetime.now(timezone.utc):
            raise AuthError("That code has expired. Ask for a new one.")
        if record.attempts >= MAX_CODE_ATTEMPTS:
            raise AuthError("Too many wrong codes. Try again in a few minutes.")
        if not hmac.compare_digest(record.code_hash, self._hash(phone, code.strip())):
            record.attempts += 1
            raise AuthError("That code isn't right. Try again.")

        self.session.delete(record)

    def _hash(self, phone: str, code: str) -> str:
        return hmac.new(self.settings.jwt_secret.encode(), f"{phone}:{code}".encode(), hashlib.sha256).hexdigest()


class Tokens:
    """Signed tokens for app sessions and for map images the browser loads without headers."""

    ALGORITHM = "HS256"

    def __init__(self, settings: Settings):
        self.settings = settings

    def session_token(self, user: User) -> str:
        return self._sign({"sub": str(user.id), "kind": "session"}, timedelta(days=self.settings.jwt_ttl_days))

    def image_token(self, scan_id: int) -> str:
        return self._sign({"sub": str(scan_id), "kind": "image"}, timedelta(days=2))

    def read(self, token: str, kind: str) -> int:
        try:
            claims = jwt.decode(token, self.settings.jwt_secret, algorithms=[self.ALGORITHM])
        except jwt.PyJWTError as exc:
            raise AuthError("Sign in again") from exc

        if claims.get("kind") != kind:
            raise AuthError("Wrong token")
        return int(claims["sub"])

    def _sign(self, claims: dict, ttl: timedelta) -> str:
        return jwt.encode({**claims, "exp": datetime.now(timezone.utc) + ttl}, self.settings.jwt_secret, algorithm=self.ALGORITHM)
