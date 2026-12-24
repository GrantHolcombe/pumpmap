"""Email sign-in with a 6-digit one-time code, then a signed JWT. No passwords.

Codes are stored as an HMAC (never the code itself), last 10 minutes, work once, allow 5
guesses, and a new code expires the older ones. Sending is rate limited per address and per IP;
a sign-in with a code starts the address's count over.
"""

import hashlib
import hmac
import secrets
from datetime import UTC, datetime, timedelta
from typing import Annotated

import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import get_db
from app.models import EmailLoginCode, PushSubscription, User

CODE_MINUTES = 10
MAX_GUESSES = 5
LIMIT_EMAIL_15_MIN = 3
LIMIT_EMAIL_DAY = 10
LIMIT_IP_HOUR = 10


def normalize(email: str) -> str:
    return email.strip().lower()


def client_ip(request: Request) -> str | None:
    """The user's address for rate limiting: the configured header (Cloudflare's
    cf-connecting-ip in production) when present, otherwise the connection's address."""
    header = get_settings().client_ip_header
    if header:
        value = request.headers.get(header, "").strip()
        if value:
            return value[:45]  # longest IPv6 text form; the column is 45 characters
    return request.client.host if request.client else None


def _hash(email: str, code: str) -> str:
    key = get_settings().jwt_secret.encode()
    return hmac.new(key, f"{email}:{code}".encode(), hashlib.sha256).hexdigest()


def rate_limited(db: Session, email: str, ip: str | None) -> str | None:
    """Why another code can't be sent now (a message for the user), or None.

    The per-address limits only count codes asked for since the address last signed in with a
    code: that sign-in proved the inbox belongs to whoever is asking, so a busy day of real
    sign-ins never locks its owner out. The per-IP limit counts every request."""
    now = datetime.now(UTC)
    c = EmailLoginCode
    day_ago = now - timedelta(days=1)
    last_sign_in = select(func.max(c.consumed_at)).where(c.email == email).scalar_subquery()
    counted = c.created_at > func.coalesce(last_sign_in, day_ago)
    email_15m, email_day, ip_hour = db.execute(
        select(
            func.count().filter(
                c.email == email, counted, c.created_at > now - timedelta(minutes=15)
            ),
            func.count().filter(c.email == email, counted),
            func.count().filter(c.request_ip == ip, c.created_at > now - timedelta(hours=1)),
        ).where(c.created_at > day_ago, or_(c.email == email, c.request_ip == ip))
    ).one()
    if email_day >= LIMIT_EMAIL_DAY:
        return "Too many codes requested for this address today. Try again tomorrow."
    if email_15m >= LIMIT_EMAIL_15_MIN:
        return "Too many codes requested. Wait 15 minutes and try again."
    if ip is not None and ip_hour >= LIMIT_IP_HOUR:
        return "Too many codes requested from this network. Wait an hour and try again."
    return None


def create_code(db: Session, email: str, ip: str | None) -> str:
    now = datetime.now(UTC)
    code = f"{secrets.randbelow(1_000_000):06d}"
    c = EmailLoginCode
    db.execute(delete(c).where(c.created_at < now - timedelta(days=1)))
    db.execute(
        update(c)
        .where(c.email == email, c.consumed_at.is_(None), c.expires_at > now)
        .values(expires_at=now)
    )
    db.add(
        c(
            email=email,
            code_hash=_hash(email, code),
            request_ip=ip,
            expires_at=now + timedelta(minutes=CODE_MINUTES),
        )
    )
    db.commit()
    return code


def code_is_live(db: Session, email: str, code: str) -> bool:
    """Whether this code would still sign someone in: not used, expired, or replaced by a newer."""
    c = EmailLoginCode
    live = select(c.id).where(
        c.email == email,
        c.code_hash == _hash(email, code),
        c.consumed_at.is_(None),
        c.expires_at > datetime.now(UTC),
    )
    return db.scalar(live.limit(1)) is not None


def check_code(db: Session, email: str, code: str) -> bool:
    """Counts the guess first (atomically), then compares in constant time."""
    code = "".join(code.split())
    if not (len(code) == 6 and code.isdigit()):
        return False
    now = datetime.now(UTC)
    c = EmailLoginCode
    latest = (
        select(c.id)
        .where(c.email == email, c.consumed_at.is_(None), c.expires_at > now)
        .order_by(c.created_at.desc(), c.id.desc())
        .limit(1)
        .scalar_subquery()
    )
    row = db.execute(
        update(c)
        .where(c.id == latest, c.attempts < MAX_GUESSES)
        .values(attempts=c.attempts + 1)
        .returning(c.id, c.code_hash)
    ).one_or_none()
    db.commit()
    if row is None or not hmac.compare_digest(row.code_hash, _hash(email, code)):
        return False
    # Use it up; a second request with the same code gets nothing.
    used = db.execute(
        update(c)
        .where(c.id == row.id, c.consumed_at.is_(None))
        # The database's clock, like created_at: rate_limited compares the two.
        .values(consumed_at=func.now())
        .returning(c.id)
    ).one_or_none()
    db.commit()
    return used is not None


def issue_token(user: User) -> str:
    settings = get_settings()
    now = datetime.now(UTC)
    payload = {"sub": str(user.id), "iat": now, "exp": now + timedelta(days=settings.token_days)}
    return jwt.encode(payload, settings.jwt_secret, algorithm="HS256")


def sign_out_everywhere(db: Session, user: User) -> None:
    """Ends every sign-in this account has; signing in again works straight away.

    A token's `iat` is whole seconds, so the time is rounded down to match: otherwise a sign-in
    later in this same second would be refused. It's the database's clock because this can run
    from a laptop, whose clock may be off. Rest alerts go too, as when signing out on a device."""
    user.tokens_valid_after = func.date_trunc("second", func.now())
    db.execute(delete(PushSubscription).where(PushSubscription.user_id == user.id))
    db.commit()


bearer = HTTPBearer(auto_error=False)
# scope="function": close the session before the response goes out, not after (FastAPI's default).
# Lambda freezes the copy once the response is sent, so a later ROLLBACK would only run when the
# copy wakes, often on a connection Neon has dropped by then.
DB = Annotated[Session, Depends(get_db, scope="function")]


def current_user(
    creds: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)], db: DB
) -> User:
    unauthorized = HTTPException(status.HTTP_401_UNAUTHORIZED, "Sign in again")
    if creds is None:
        raise unauthorized
    try:
        payload = jwt.decode(creds.credentials, get_settings().jwt_secret, algorithms=["HS256"])
        user = db.get(User, int(payload["sub"]))
        issued_at = int(payload["iat"])
    except (jwt.PyJWTError, KeyError, ValueError):
        raise unauthorized from None
    if user is None:
        raise unauthorized
    if user.tokens_valid_after and issued_at < user.tokens_valid_after.timestamp():
        raise unauthorized  # signed out on every device since
    return user


CurrentUser = Annotated[User, Depends(current_user)]
