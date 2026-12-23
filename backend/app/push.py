"""Rest alerts on a locked phone: a Web Push when the rest between sets is over.

A locked phone can't run the countdown, so the server waits for it:

1. Starting a rest (or adding time) saves when it ends on the device's push_subscription row
   under a new random rest_id, and puts that id on a delay queue (`wait`).
2. When the time is up the message comes back (POST /events) and `deliver` sends the push, if
   the id is still the device's current rest. Clearing or extending a rest changes the id, so
   the old message finds nothing. Claiming the row makes a message delivered twice send once.

In production the queue is SQS, whose delay is accurate to about a second and goes up to 15
minutes; a longer wait goes round again. In dev and tests a thread waits instead.

The push has no content, only "wake up": the service worker (frontend/public/push-sw.js) holds
the words. So nothing about the person or their training passes through the push services, there
are no encryption keys to store, and the only cryptography here is signing who we are (VAPID,
RFC 8292).
"""

import base64
import logging
import math
import threading
import time
import uuid
from datetime import UTC, datetime, timedelta
from functools import lru_cache
from urllib.parse import urlsplit

import httpx
import jwt
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from sqlalchemy import delete, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import get_engine
from app.models import PushSubscription

log = logging.getLogger("pumpmap.push")

# The browsers' push services. The address to call comes from the browser, so anything else is
# refused: otherwise the API could be made to send requests wherever someone liked.
PUSH_HOSTS = (
    "fcm.googleapis.com",  # Chrome, Edge on Android, Samsung Internet
    ".push.apple.com",  # Safari and iPhone home-screen apps
    ".push.services.mozilla.com",  # Firefox
    ".notify.windows.com",  # Edge on Windows
)
MAX_DEVICES = 10
SQS_MAX_DELAY = 900
# An alert this late is noise: the next set has started.
TOO_LATE = timedelta(seconds=60)
TOKEN_AUDIENCE = "rest-alert"
VAPID_HOURS = 12


# ---- Keys ----


@lru_cache
def _private_key(encoded: str) -> ec.EllipticCurvePrivateKey:
    raw = base64.urlsafe_b64decode(encoded + "=" * (-len(encoded) % 4))
    return ec.derive_private_key(int.from_bytes(raw), ec.SECP256R1())


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


@lru_cache
def _public_key(encoded: str) -> str:
    point = _private_key(encoded).public_key()
    return _b64(point.public_bytes(Encoding.X962, PublicFormat.UncompressedPoint))


def public_key() -> str | None:
    """What the browser subscribes with, or None while rest alerts aren't set up: they need the
    VAPID key and something to do the waiting."""
    settings = get_settings()
    if not settings.vapid_private_key:
        return None
    if not settings.rest_queue_url and settings.env not in ("dev", "test"):
        return None
    return _public_key(settings.vapid_private_key)


@lru_cache(maxsize=16)
def _vapid_token(key: str, audience: str, period: int) -> str:
    # `period` changes every hour, so a token is reused for an hour (Apple asks for no more
    # than one new one an hour) and always has most of its 12 hours left.
    claims = {
        "aud": audience,
        "exp": period * 3600 + VAPID_HOURS * 3600,
        "sub": f"mailto:{get_settings().support_email}",
    }
    return jwt.encode(claims, _private_key(key), algorithm="ES256")


def allowed_endpoint(endpoint: str) -> bool:
    try:
        url = urlsplit(endpoint)
        port = url.port
    except ValueError:
        return False
    host = url.hostname or ""
    return (
        url.scheme == "https"
        and port in (None, 443)
        and url.username is None
        and any(host == h or (h.startswith(".") and host.endswith(h)) for h in PUSH_HOSTS)
    )


# ---- Devices ----


def subscribe(db: Session, user_id: int, endpoint: str) -> None:
    """Adds this device, or moves it to whoever is signed in on it now."""
    s = PushSubscription
    db.execute(
        insert(s)
        .values(user_id=user_id, endpoint=endpoint)
        .on_conflict_do_update(
            index_elements=[s.endpoint],
            set_={"user_id": user_id, "rest_id": None, "rest_ends_at": None},
            where=s.user_id != user_id,
        )
    )
    newest = select(s.id).where(s.user_id == user_id).order_by(s.id.desc()).limit(MAX_DEVICES)
    db.execute(delete(s).where(s.user_id == user_id, s.id.not_in(newest)))
    db.commit()


def unsubscribe(db: Session, user_id: int, endpoint: str) -> None:
    s = PushSubscription
    db.execute(delete(s).where(s.user_id == user_id, s.endpoint == endpoint))
    db.commit()


def set_rest(db: Session, user_id: int, endpoint: str, seconds: float | None) -> bool:
    """The rest this device is counting down now: `seconds` left, or None for no rest. False
    if the device isn't subscribed."""
    s = PushSubscription
    rest_id = None if seconds is None else uuid.uuid4()
    ends_at = None if seconds is None else datetime.now(UTC) + timedelta(seconds=seconds)
    found = db.execute(
        update(s)
        .where(s.user_id == user_id, s.endpoint == endpoint)
        .values(rest_id=rest_id, rest_ends_at=ends_at)
        .returning(s.id)
    ).one_or_none()
    db.commit()
    if found is None:
        return False
    if rest_id is not None:
        wait(rest_id, ends_at)
    return True


# ---- Waiting ----


def token_for(rest_id: uuid.UUID) -> str:
    """The queue message: the rest's id, signed, so /events only acts on messages we sent."""
    claims = {"aud": TOKEN_AUDIENCE, "rest": str(rest_id)}
    return jwt.encode(claims, get_settings().jwt_secret, algorithm="HS256")


def read_token(token: str) -> uuid.UUID | None:
    try:
        claims = jwt.decode(
            token, get_settings().jwt_secret, algorithms=["HS256"], audience=TOKEN_AUDIENCE
        )
        return uuid.UUID(claims["rest"])
    except (jwt.PyJWTError, KeyError, ValueError):
        return None


@lru_cache
def _sqs():
    # Imported on first use: it's slow to load, and only starting a rest needs it.
    import boto3
    from botocore.config import Config

    # Give up well inside the function's 15 s; the app tries again itself.
    limits = Config(connect_timeout=2, read_timeout=3, retries={"total_max_attempts": 2})
    return boto3.client("sqs", config=limits)


def _left(ends_at: datetime) -> float:
    return max(0.0, (ends_at - datetime.now(UTC)).total_seconds())


def wait(rest_id: uuid.UUID, ends_at: datetime) -> None:
    """Calls `deliver(rest_id)` at about `ends_at`, through the queue."""
    queue = get_settings().rest_queue_url
    if queue:
        # The first call on a new copy takes seconds to load, so work out the delay after it, or
        # the alert is late by that much. Whole seconds, rounded down: delivery adds some.
        sqs = _sqs()
        delay = min(SQS_MAX_DELAY, math.floor(_left(ends_at)))
        sqs.send_message(QueueUrl=queue, MessageBody=token_for(rest_id), DelaySeconds=delay)
        return
    timer = threading.Timer(_left(ends_at), _deliver_locally, [rest_id])
    timer.daemon = True
    timer.start()


def _deliver_locally(rest_id: uuid.UUID) -> None:
    with Session(get_engine()) as db:
        deliver(db, rest_id)


# ---- Sending ----


def deliver(db: Session, rest_id: uuid.UUID) -> None:
    s = PushSubscription
    now = datetime.now(UTC)
    ends_at = db.scalar(select(s.rest_ends_at).where(s.rest_id == rest_id))
    if ends_at is None:
        return  # cleared, extended, or already sent
    left = (ends_at - now).total_seconds()
    if left > 1:
        # Longer than the queue can hold a message (15:00 plus 30 s): wait for the rest of it.
        db.rollback()
        wait(rest_id, ends_at)
        return
    claimed = db.execute(
        update(s)
        .where(s.rest_id == rest_id)
        .values(rest_id=None, rest_ends_at=None)
        .returning(s.id, s.endpoint)
    ).one_or_none()
    db.commit()
    if claimed is None or now - ends_at > TOO_LATE:
        return
    status = send(claimed.endpoint)
    if status in (404, 410):
        # The browser dropped the subscription (app removed, permission taken back).
        db.execute(delete(s).where(s.id == claimed.id))
        db.commit()


def send(endpoint: str) -> int:
    """One empty push. Returns the push service's status, 0 if it couldn't be reached. Tried
    twice, since there's no point in a retry later."""
    url = urlsplit(endpoint)
    key = get_settings().vapid_private_key or ""
    token = _vapid_token(key, f"https://{url.hostname}", int(time.time() // 3600))
    headers = {
        "Authorization": f"vapid t={token}, k={_public_key(key)}",
        "TTL": str(int(TOO_LATE.total_seconds())),
        "Urgency": "high",
        "Topic": "rest",  # a newer alert replaces one still waiting
    }
    status = 0
    for _ in range(2):
        try:
            status = httpx.post(endpoint, headers=headers, timeout=5).status_code
        except httpx.HTTPError:
            status = 0
        if status and status < 500:
            break
    if status not in (200, 201, 202, 204, 404, 410):
        # The host only: the rest of the address identifies the device.
        log.warning("push to %s failed: %s", url.hostname, status or "unreachable")
    return status
