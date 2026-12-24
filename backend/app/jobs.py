"""Work done after the reply: sign-in emails, Stripe's webhook events and the Pro welcome.

`enqueue` puts a job on an SQS queue, and the queue hands it back to this same app (POST
/events), which is still warm from the request that asked for it. Without a queue (dev, tests) or
when SQS can't be reached, `enqueue` returns False and the caller does the work itself.

- **Retries:** a job that fails goes back on the queue with a longer wait each time (`DELAYS`).
  After the last one the message is refused instead, so SQS moves it to the dead-letter queue,
  where it stays 14 days and can be sent again. A crash or timeout ends there too.
- **At least once:** SQS can deliver a message twice, and a job can fail after doing its work, so
  every job must be safe to repeat: stripe_event for webhooks, Resend's idempotency key for emails.
- **Encrypted:** a sign-in code is a credential, stored nowhere else in readable form, so messages
  are encrypted with a key made from JWT_SECRET. That also proves we wrote them: /events is
  reachable without Cloudflare's header.
- **Alerts:** a failure that will be retried logs a warning; giving up logs a traceback, which
  emails Grant (infra/alerts.yaml).
"""

import base64
import hashlib
import hmac
import json
import logging
import os
import time
from collections.abc import Callable
from datetime import UTC, datetime
from functools import lru_cache
from urllib.parse import urlsplit

import httpx
from cryptography.fernet import Fernet
from sqlalchemy.orm import Session

from app.config import get_settings

log = logging.getLogger("pumpmap.jobs")

# Seconds before each retry: quick at first (someone may be waiting for a code), then up to SQS's
# longest delay. About an hour and a quarter in all.
DELAYS = (5, 30, 120, 300, 900, 900, 900, 900)

Handler = Callable[[Session, dict], None]
_handlers: dict[str, Handler] = {}


def handler(kind: str) -> Callable[[Handler], Handler]:
    """Registers what does a kind of job. It raises to be tried again."""

    def register(work: Handler) -> Handler:
        _handlers[kind] = work
        return work

    return register


# ---- Messages ----


@lru_cache
def _fernet(secret: str) -> Fernet:
    key = hmac.new(secret.encode(), b"pumpmap job queue", hashlib.sha256).digest()
    return Fernet(base64.urlsafe_b64encode(key))


def seal(job: dict) -> str:
    return _fernet(get_settings().jwt_secret).encrypt(json.dumps(job).encode()).decode()


def unseal(message: str) -> dict:
    return json.loads(_fernet(get_settings().jwt_secret).decrypt(message.encode()))


# ---- Sending ----


def enqueue(kind: str, data: dict, expires_at: float | None = None) -> bool:
    """True once the job is on the queue. False means it isn't, so do the work now.

    `expires_at` (a Unix time) is when the job stops being worth retrying."""
    if not get_settings().job_queue_url:
        return False
    try:
        _send({"kind": kind, "data": data, "retries": 0, "expires_at": expires_at}, 0)
    except Exception as err:
        log.warning("couldn't queue %s, doing it now: %s", kind, type(err).__name__)
        return False
    return True


def _send(job: dict, delay: int) -> None:
    """SQS SendMessage without boto3, which takes seconds to load on a new Lambda copy: longer than
    the email this saves waiting for."""
    queue = get_settings().job_queue_url or ""
    body = json.dumps({"QueueUrl": queue, "MessageBody": seal(job), "DelaySeconds": delay}).encode()
    url = urlsplit(queue)
    headers = signed_headers(url.netloc, body, datetime.now(UTC))
    _client().post(
        f"{url.scheme}://{url.netloc}/", content=body, headers=headers
    ).raise_for_status()


@lru_cache
def _client() -> httpx.Client:
    # Kept, because loading the certificates is most of a call's work. Its connections aren't: SQS
    # closes them while a Lambda copy is frozen. The timeout is short because someone is waiting
    # and the fallback still has to fit in the function's 15 s.
    return httpx.Client(timeout=2, limits=httpx.Limits(max_keepalive_connections=0))


def signed_headers(host: str, body: bytes, now: datetime) -> dict[str, str]:
    """AWS Signature Version 4 for this one kind of request (test_jobs.py compares it with
    botocore's). The credentials are the ones Lambda puts in the environment."""
    region = host.split(".")[1]  # sqs.us-west-2.amazonaws.com
    stamp = now.strftime("%Y%m%dT%H%M%SZ")
    headers = {
        "content-type": "application/x-amz-json-1.0",
        "host": host,
        "x-amz-date": stamp,
        "x-amz-target": "AmazonSQS.SendMessage",
    }
    if token := os.environ.get("AWS_SESSION_TOKEN"):
        headers["x-amz-security-token"] = token
    names = sorted(headers)
    signed = ";".join(names)
    canonical = "\n".join(
        ["POST", "/", "", *(f"{n}:{headers[n]}" for n in names), "", signed, _sha256(body)]
    )
    scope = f"{stamp[:8]}/{region}/sqs/aws4_request"
    to_sign = "\n".join(["AWS4-HMAC-SHA256", stamp, scope, _sha256(canonical.encode())])
    key = ("AWS4" + os.environ["AWS_SECRET_ACCESS_KEY"]).encode()
    for part in scope.split("/"):
        key = hmac.digest(key, part.encode(), "sha256")
    signature = hmac.digest(key, to_sign.encode(), "sha256").hex()
    headers["authorization"] = (
        f"AWS4-HMAC-SHA256 Credential={os.environ['AWS_ACCESS_KEY_ID']}/{scope}, "
        f"SignedHeaders={signed}, Signature={signature}"
    )
    return headers


def _sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


# ---- Receiving ----


def is_job(record: dict) -> bool:
    """Whether a queue record came from the job queue (rest alerts have their own)."""
    queue = get_settings().job_queue_url
    source = record.get("eventSourceARN")
    if not queue or not isinstance(source, str):
        return False
    return source.rsplit(":", 1)[-1] == queue.rsplit("/", 1)[-1]


def receive(db: Session, record: dict) -> bool:
    """Does the job in one queue record. True when the message is finished with (done, given up on,
    or replaced by a delayed one), False to leave it to the queue."""
    try:
        job = unseal(record["body"])
        work = _handlers[job["kind"]]
    except Exception:
        # JWT_SECRET changed, or the job is from a version with other kinds. Keep it for a person.
        log.exception("unreadable job")
        return False
    try:
        work(db, job["data"])
        return True
    except Exception as err:
        db.rollback()
        return _failed(job, err)


def _failed(job: dict, err: Exception) -> bool:
    kind, retries, expires_at = job["kind"], job["retries"], job["expires_at"]
    if retries >= len(DELAYS):
        log.exception("giving up on %s", kind)
        return False  # after maxReceiveCount of these, SQS moves it to the dead-letter queue
    delay = DELAYS[retries]
    if expires_at is not None and time.time() + delay >= expires_at:
        log.exception("giving up on %s: too late to be of use", kind)
        return True
    # The type only: a database error's text can hold an email address.
    log.warning("%s failed, trying again in %s s: %s", kind, delay, type(err).__name__)
    try:
        _send({**job, "retries": retries + 1}, delay)
    except Exception as sending:
        log.warning("couldn't queue the retry of %s: %s", kind, type(sending).__name__)
        return False
    return True
