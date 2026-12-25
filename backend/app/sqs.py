"""Putting a message on an SQS queue, for rest alerts (app/push.py) and jobs (app/jobs.py).

One signed request instead of boto3, because someone is waiting for the reply and boto3 takes
seconds to load on a new Lambda copy: starting a rest took 1.9 s in production (p50, 2026-12-24).
"""

import hashlib
import hmac
import json
import os
from datetime import UTC, datetime, timedelta
from functools import lru_cache
from typing import NamedTuple
from urllib.parse import urlsplit

import httpx

MAX_DELAY = 900  # seconds; the longest SQS holds a message back


def send(queue_url: str, message: str, delay: int) -> None:
    """Raises if SQS didn't take it. After a timeout it may have, so messages must be safe to
    deliver twice (SQS can do that anyway)."""
    body = {"QueueUrl": queue_url, "MessageBody": message, "DelaySeconds": delay}
    content = json.dumps(body).encode()
    url = urlsplit(queue_url)
    headers = signed_headers(url.netloc, content, datetime.now(UTC))
    res = client().post(f"{url.scheme}://{url.netloc}/", content=content, headers=headers)
    res.raise_for_status()


@lru_cache
def client() -> httpx.Client:
    # Kept, because loading the certificates is most of a call's work. Its connections aren't: SQS
    # closes them while a Lambda copy is frozen. The timeout is short because someone is waiting
    # and a second try or a fallback has to fit in the function's 15 s.
    return httpx.Client(timeout=2, limits=httpx.Limits(max_keepalive_connections=0))


class Credentials(NamedTuple):
    key_id: str
    secret: str
    token: str | None
    expires: datetime | None = None


_from_container: Credentials | None = None


def credentials() -> Credentials:
    """From the environment (Lambda, or keys set by hand on any host), else from the address a
    container service gives its tasks (Fargate), kept until shortly before they expire."""
    global _from_container
    env = os.environ
    if "AWS_ACCESS_KEY_ID" in env and "AWS_SECRET_ACCESS_KEY" in env:
        return Credentials(
            env["AWS_ACCESS_KEY_ID"], env["AWS_SECRET_ACCESS_KEY"], env.get("AWS_SESSION_TOKEN")
        )
    path = env.get("AWS_CONTAINER_CREDENTIALS_RELATIVE_URI")
    if not path:
        raise RuntimeError("no AWS credentials")
    kept = _from_container
    if kept and kept.expires and kept.expires - timedelta(minutes=5) > datetime.now(UTC):
        return kept
    res = client().get(f"http://169.254.170.2{path}")
    res.raise_for_status()
    given = res.json()
    _from_container = Credentials(
        given["AccessKeyId"],
        given["SecretAccessKey"],
        given["Token"],
        datetime.fromisoformat(given["Expiration"]),
    )
    return _from_container


def signed_headers(host: str, body: bytes, now: datetime) -> dict[str, str]:
    """AWS Signature Version 4 for this one kind of request (test_sqs.py compares it with
    botocore's)."""
    creds = credentials()
    region = host.split(".")[1]  # sqs.us-west-2.amazonaws.com
    stamp = now.strftime("%Y%m%dT%H%M%SZ")
    headers = {
        "content-type": "application/x-amz-json-1.0",
        "host": host,
        "x-amz-date": stamp,
        "x-amz-target": "AmazonSQS.SendMessage",
    }
    if creds.token:
        headers["x-amz-security-token"] = creds.token
    names = sorted(headers)
    signed = ";".join(names)
    canonical = "\n".join(
        ["POST", "/", "", *(f"{n}:{headers[n]}" for n in names), "", signed, _sha256(body)]
    )
    scope = f"{stamp[:8]}/{region}/sqs/aws4_request"
    to_sign = "\n".join(["AWS4-HMAC-SHA256", stamp, scope, _sha256(canonical.encode())])
    key = ("AWS4" + creds.secret).encode()
    for part in scope.split("/"):
        key = hmac.digest(key, part.encode(), "sha256")
    signature = hmac.digest(key, to_sign.encode(), "sha256").hex()
    headers["authorization"] = (
        f"AWS4-HMAC-SHA256 Credential={creds.key_id}/{scope}, "
        f"SignedHeaders={signed}, Signature={signature}"
    )
    return headers


def _sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()
