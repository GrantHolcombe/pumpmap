"""The job queue (app/jobs.py): sign-in emails, Stripe events and the Pro welcome, done after the
reply, retried, and safe to repeat. SQS, Resend and Stripe are fakes."""

# ruff: noqa: F811 (pytest fixtures shared with test_billing.py)

import json
import re
import time
from pathlib import Path

import httpx
import pytest
from sqlalchemy import select, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session
from test_billing import checkout_completed, fake, send, user_row  # noqa: F401

from app import jobs
from app import sqs as queue
from app.config import get_settings
from app.db import get_engine
from app.models import StripeEvent

QUEUE = "https://sqs.us-west-2.amazonaws.com/123456789012/pumpmap-jobs"
ARN = "arn:aws:sqs:us-west-2:123456789012:pumpmap-jobs"
INFRA = Path(__file__).parent.parent.parent / "infra"
EMAIL = "lifter@example.com"


class Sqs:
    """What's on the queue: `waiting` holds (message, delay in seconds)."""

    def __init__(self):
        self.waiting: list[tuple[str, int]] = []
        self.requests: list[httpx.Request] = []
        self.down = False

    def answer(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if self.down:
            raise httpx.ConnectError("down")
        body = json.loads(request.content)
        assert body["QueueUrl"] == QUEUE
        self.waiting.append((body["MessageBody"], body["DelaySeconds"]))
        return httpx.Response(200, json={"MessageId": "m"})

    def kinds(self) -> list[str]:
        return [jobs.unseal(m)["kind"] for m, _ in self.waiting]


@pytest.fixture
def sqs(monkeypatch):
    fake_sqs = Sqs()
    client = httpx.Client(transport=httpx.MockTransport(fake_sqs.answer))
    monkeypatch.setattr(queue, "client", lambda: client)
    monkeypatch.setattr(get_settings(), "job_queue_url", QUEUE)
    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "AKIDEXAMPLE")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "secret/with+signs")
    monkeypatch.setenv("AWS_SESSION_TOKEN", "session//token==")
    return fake_sqs


def arrive(client, message, arn=ARN) -> bool:
    """Lambda hands over one message. True if it's finished with."""
    record = {"messageId": "m1", "body": message, "eventSourceARN": arn}
    res = client.post("/events", json={"Records": [record]})
    assert res.status_code == 200
    failures = res.json()["batchItemFailures"]
    assert failures in ([], [{"itemIdentifier": "m1"}])
    return not failures


def next_job(client, sqs) -> bool:
    return arrive(client, sqs.waiting.pop(0)[0])


def ask_for_code(client, email=EMAIL):
    return client.post("/api/auth/request-code", json={"email": email})


@pytest.fixture
def resend(monkeypatch):
    """Requests to Resend; `statuses` are its answers, 200 once they run out."""

    class Resend(list):
        statuses: list

    sent = Resend()
    sent.statuses = []

    def post(url, headers, json, timeout):
        sent.append((headers["Idempotency-Key"], json))
        status = sent.statuses.pop(0) if sent.statuses else 200
        if isinstance(status, Exception):
            raise status
        if isinstance(status, httpx.Response):
            return status
        return httpx.Response(status)

    monkeypatch.setattr("app.email.httpx.post", post)
    monkeypatch.setattr(get_settings(), "resend_api_key", "re_test")
    return sent


# --- Sign-in codes ---------------------------------------------------------------------------


def test_the_code_is_emailed_after_the_reply(client, sqs, resend):
    assert ask_for_code(client).json() == {"sent": True}
    assert resend == []
    assert [d for _, d in sqs.waiting] == [0]

    assert next_job(client, sqs)
    [(_, payload)] = resend
    code = payload["subject"][:6]
    res = client.post("/api/auth/verify", json={"email": EMAIL, "code": code})
    assert res.status_code == 200


def test_a_waiting_code_cannot_be_read(client, sqs, resend):
    ask_for_code(client)
    raw = sqs.requests[0].content.decode()
    message = sqs.waiting[0][0]
    next_job(client, sqs)
    code = resend[0][1]["subject"][:6]
    assert jobs.unseal(message)["data"]["code"] == code
    assert EMAIL not in raw
    assert f'"{code}"' not in raw


@pytest.mark.parametrize("problem", [500, 429, httpx.ReadTimeout("slow")])
def test_a_failed_email_is_tried_again_with_the_same_key(client, sqs, resend, problem, caplog):
    ask_for_code(client)
    resend.statuses = [problem]
    assert next_job(client, sqs)  # replaced by a delayed copy
    assert [d for _, d in sqs.waiting] == [jobs.DELAYS[0]]
    assert next_job(client, sqs)
    assert sqs.waiting == []
    # The same key and payload, so Resend sends one email even if the first try got through.
    assert resend[0] == resend[1]
    # Not worth an alert while it's being retried.
    assert "Traceback" not in caplog.text
    assert EMAIL not in caplog.text


def test_a_message_delivered_twice_uses_the_same_key(client, sqs, resend):
    ask_for_code(client)
    message = sqs.waiting[0][0]
    assert arrive(client, message) and arrive(client, message)
    assert resend[0] == resend[1]


def test_each_code_has_its_own_key(client, sqs, resend):
    ask_for_code(client)
    next_job(client, sqs)
    ask_for_code(client)
    next_job(client, sqs)
    assert resend[0][0] != resend[1][0]


def test_a_late_retry_does_not_send_a_replaced_code(client, sqs, resend):
    ask_for_code(client)
    old = sqs.waiting.pop(0)[0]
    ask_for_code(client)
    next_job(client, sqs)
    assert arrive(client, old)
    assert len(resend) == 1


def test_retries_stop_when_the_code_would_have_expired(client, sqs, resend, caplog):
    ask_for_code(client)
    job = jobs.unseal(sqs.waiting.pop()[0])
    job["expires_at"] = time.time() + 4
    resend.statuses = [500]
    assert arrive(client, jobs.seal(job))  # finished with: no use keeping it
    assert sqs.waiting == []
    assert "Traceback" in caplog.text


def test_sqs_down_means_sending_it_now(client, sqs, resend):
    sqs.down = True
    assert ask_for_code(client).json() == {"sent": True}
    assert len(resend) == 1


def test_no_credentials_means_sending_it_now(client, sqs, resend, monkeypatch):
    monkeypatch.delenv("AWS_SECRET_ACCESS_KEY")
    assert ask_for_code(client).json() == {"sent": True}
    assert len(resend) == 1


def test_sent_now_and_failed_tells_the_person(client, resend):
    resend.statuses = [httpx.ConnectError("down")]
    assert ask_for_code(client).status_code == 502


def resend_error(status, name, message="") -> httpx.Response:
    return httpx.Response(status, json={"statusCode": status, "name": name, "message": message})


def test_sqs_took_it_after_all_and_is_sending_it(client, resend):
    # SQS timed out, so we send it ourselves, but the queued job got to Resend first.
    resend.statuses = [resend_error(409, "concurrent_idempotent_requests")]
    assert ask_for_code(client).json() == {"sent": True}


def test_another_409_still_tells_the_person(client, resend):
    resend.statuses = [resend_error(409, "invalid_idempotent_request")]
    assert ask_for_code(client).status_code == 502


def test_a_job_told_its_email_is_in_progress_checks_again(client, sqs, resend):
    ask_for_code(client)
    resend.statuses = [resend_error(409, "concurrent_idempotent_requests")]
    assert next_job(client, sqs)
    assert len(sqs.waiting) == 1  # the other request may yet fail


def test_giving_up_logs_the_reason_but_not_the_address(client, sqs, resend, caplog):
    ask_for_code(client)
    job = jobs.unseal(sqs.waiting.pop()[0])
    job["expires_at"] = time.time() + 4
    resend.statuses = [resend_error(422, "validation_error", f"Invalid `to`: {EMAIL}")]
    assert arrive(client, jobs.seal(job))
    assert "Traceback" in caplog.text
    assert "validation_error" in caplog.text
    assert EMAIL not in caplog.text


def test_a_database_error_does_not_show_the_values():
    with get_engine().connect() as conn, pytest.raises(DBAPIError) as err:
        conn.execute(text("SELECT CAST(:n AS integer) / 0, :e"), {"n": 1, "e": EMAIL})
    assert EMAIL not in str(err.value)


# --- Stripe events ---------------------------------------------------------------------------


@pytest.fixture
def buyer(client, signed_in, fake, request):
    """Signed in before the queue is on, with a paid subscription waiting at Stripe."""
    signed_in()
    fake.add_subscription(interval="year")
    request.getfixturevalue("sqs")
    return user_row().id


def test_an_event_is_applied_from_the_queue(client, buyer, fake, sqs):
    assert send(client, checkout_completed(buyer)).json() == {"queued": "evt_1"}
    assert user_row().plan == "free"
    assert next_job(client, sqs)
    assert user_row().plan == "pro"

    # The welcome is its own job, so a failed email doesn't touch the plan.
    assert sqs.kinds() == ["pro_welcome"]
    assert next_job(client, sqs)
    [(email, interval, cents, currency, renews_at)] = fake.welcomes
    assert (email, interval, cents, currency) == (EMAIL, "year", 2400, "usd")
    assert renews_at.year == 2030


def test_an_event_delivered_twice_is_applied_once(client, buyer, fake, sqs):
    send(client, checkout_completed(buyer))
    message = sqs.waiting.pop()[0]
    assert arrive(client, message) and arrive(client, message)
    assert sqs.kinds() == ["pro_welcome"]


def test_a_failed_event_is_retried_from_the_queue(client, buyer, fake, sqs):
    send(client, checkout_completed(buyer))
    fake.fail = True
    assert next_job(client, sqs)
    with Session(get_engine()) as db:
        assert db.scalar(select(StripeEvent)) is None
    fake.fail = False
    assert next_job(client, sqs)
    assert user_row().plan == "pro"


def test_a_failed_welcome_is_retried_with_the_same_key(client, buyer, fake, sqs, monkeypatch):
    keys = []

    def flaky(*details, key):
        keys.append(key)
        if len(keys) == 1:
            raise RuntimeError("Resend is down")

    monkeypatch.setattr("app.routers.billing.send_pro_welcome", flaky)
    send(client, checkout_completed(buyer))
    for _ in range(3):
        assert next_job(client, sqs)
    assert keys == ["pro-welcome-evt_1"] * 2
    assert sqs.waiting == []


def test_only_ids_go_on_the_queue(client, buyer, fake, sqs):
    event = checkout_completed(buyer)
    event["data"]["object"] |= {"customer": "cus_1", "customer_details": {"name": "A Person"}}
    send(client, event)
    assert jobs.unseal(sqs.waiting[0][0])["data"] == {
        "id": "evt_1",
        "type": "checkout.session.completed",
        "subscription": "sub_1",
        "customer": "cus_1",
        "hint": str(buyer),
    }


def test_sqs_down_means_applying_it_now(client, buyer, fake, sqs):
    sqs.down = True
    assert send(client, checkout_completed(buyer)).json() == {"received": True}
    assert user_row().plan == "pro"
    assert len(fake.welcomes) == 1


# --- Giving up -------------------------------------------------------------------------------


def test_a_job_that_never_works_goes_to_the_dead_letter_queue(client, buyer, fake, sqs, caplog):
    send(client, checkout_completed(buyer))
    fake.fail = True
    waits = []
    while True:
        message = sqs.waiting.pop()[0]
        if not arrive(client, message):
            break
        waits.append(sqs.waiting[0][1])
        assert "Traceback" not in caplog.text
    assert waits == list(jobs.DELAYS)
    assert "Traceback" in caplog.text  # emails Grant

    # Sent again from there once Stripe is back, it still works.
    fake.fail = False
    assert arrive(client, message)
    assert user_row().plan == "pro"


def test_a_retry_that_cannot_be_queued_is_left_to_sqs(client, buyer, fake, sqs):
    send(client, checkout_completed(buyer))
    fake.fail = sqs.down = True
    assert not next_job(client, sqs)


@pytest.mark.parametrize("message", ["junk", None, 5, "unknown kind", "other key"])
def test_an_unreadable_job_is_kept(client, sqs, message, monkeypatch, caplog):
    ours = message == "unknown kind"
    if message == "unknown kind":
        message = jobs.seal({"kind": "from the future", "data": {}})
    if message == "other key":
        message = jobs.seal({"kind": "code_email", "data": {}})
        monkeypatch.setattr(get_settings(), "jwt_secret", "a new secret, long enough for hs256!")
    assert not arrive(client, message)
    # Anyone can post to /events, so only a message we made may send an alert email.
    assert ("Traceback" in caplog.text) is ours


def test_a_job_only_counts_from_its_own_queue(client, sqs, resend):
    ask_for_code(client)
    assert arrive(client, sqs.waiting[0][0], arn=ARN.replace("jobs", "rest-alerts"))
    assert resend == []


# --- Setup ----- ------------------------------------------------------------------------------


def test_delays_are_ones_sqs_accepts():
    assert max(jobs.DELAYS) <= queue.MAX_DELAY
    # Several tries while a sign-in code (10 minutes) still works.
    assert sum(jobs.DELAYS[:4]) < 600


def test_the_stack_has_what_the_code_expects():
    api = (INFRA / "api.yaml").read_text(encoding="utf-8")
    registry = (INFRA / "registry.yaml").read_text(encoding="utf-8")
    assert "JOB_QUEUE_URL: !Ref JobQueue" in api
    # The names the roles in the registry stack allow.
    names = re.findall(r"QueueName: (\S+)", api)
    assert names == ["pumpmap-rest-alerts", "pumpmap-jobs", "pumpmap-jobs-failed"]
    assert re.search(r"JobQueueName:\n    Type: String\n    Default: pumpmap-jobs\n", registry)
    assert "${JobQueueName}-failed" in registry
    alerts = (INFRA / "alerts.yaml").read_text(encoding="utf-8")
    assert "Default: pumpmap-jobs-failed" in alerts


def test_the_queues_leave_most_copies_for_people():
    api = (INFRA / "api.yaml").read_text(encoding="utf-8")
    reserved = int(re.search(r"ReservedConcurrency:\n    Type: Number\n    Default: (\d+)", api)[1])
    queues = sum(int(n) for n in re.findall(r"MaximumConcurrency: (\d+)", api))
    assert queues < reserved / 2
    assert int(re.search(r"maxReceiveCount: (\d+)", api)[1]) >= 5
