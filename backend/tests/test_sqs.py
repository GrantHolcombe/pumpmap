"""The signed SQS request (app/sqs.py). What it's used for is in test_jobs.py and test_push.py."""

import subprocess
import sys
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from botocore.auth import SigV4Auth
from botocore.awsrequest import AWSRequest
from botocore.credentials import Credentials

from app import sqs


@pytest.mark.parametrize("token", ["session//token==", None])
def test_requests_are_signed_like_the_aws_sdk(monkeypatch, token):
    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "AKIDEXAMPLE")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "secret/with+signs")
    monkeypatch.delenv("AWS_SESSION_TOKEN", raising=False)
    if token:
        monkeypatch.setenv("AWS_SESSION_TOKEN", token)
    body = b'{"QueueUrl": "x", "DelaySeconds": 5}'
    now = datetime(2026, 12, 24, 3, 4, 5, tzinfo=UTC)
    ours = sqs.signed_headers("sqs.us-west-2.amazonaws.com", body, now)

    monkeypatch.setattr("botocore.auth.get_current_datetime", lambda **_: now.replace(tzinfo=None))
    theirs = AWSRequest(
        "POST",
        "https://sqs.us-west-2.amazonaws.com/",
        headers={k: ours[k] for k in ("content-type", "x-amz-target")},
        data=body,
    )
    credentials = Credentials("AKIDEXAMPLE", "secret/with+signs", token)
    SigV4Auth(credentials, "sqs", "us-west-2").add_auth(theirs)
    assert ours["authorization"] == theirs.headers["Authorization"]
    assert ours.get("x-amz-security-token") == token


def test_credentials_from_a_container_service(monkeypatch):
    """Fargate puts them at an address instead of in the environment."""
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("AWS_CONTAINER_CREDENTIALS_RELATIVE_URI", "/v2/credentials/abc")
    monkeypatch.setattr(sqs, "_from_container", None)
    asked = []
    lasts = timedelta(hours=6)

    def answer(request):
        asked.append(str(request.url))
        expires = (datetime.now(UTC) + lasts).strftime("%Y-%m-%dT%H:%M:%SZ")
        return httpx.Response(
            200,
            json={
                "AccessKeyId": f"AKID{len(asked)}",
                "SecretAccessKey": "secret",
                "Token": "token",
                "Expiration": expires,
            },
        )

    fake = httpx.Client(transport=httpx.MockTransport(answer))
    monkeypatch.setattr(sqs, "client", lambda: fake)

    lasts = timedelta(minutes=2)
    headers = sqs.signed_headers("sqs.us-west-2.amazonaws.com", b"{}", datetime.now(UTC))
    assert asked == ["http://169.254.170.2/v2/credentials/abc"]
    assert "Credential=AKID1/" in headers["authorization"]
    assert headers["x-amz-security-token"] == "token"

    # About to expire, so asked for again; the new ones last, so they're kept.
    lasts = timedelta(hours=6)
    assert sqs.credentials().key_id == "AKID2"
    assert sqs.credentials().key_id == "AKID2"


def test_no_credentials_anywhere_is_an_error(monkeypatch):
    for name in ("AWS_ACCESS_KEY_ID", "AWS_CONTAINER_CREDENTIALS_RELATIVE_URI"):
        monkeypatch.delenv(name, raising=False)
    with pytest.raises(RuntimeError):
        sqs.credentials()


def test_the_app_does_without_the_aws_sdk():
    """It isn't in the image: only the dev extra installs it."""
    code = "import sys, app.main; sys.exit(any('boto' in name for name in sys.modules))"
    assert subprocess.run([sys.executable, "-c", code]).returncode == 0
