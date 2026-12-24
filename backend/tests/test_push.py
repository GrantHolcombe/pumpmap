"""Rest alerts (app/push.py): subscribing, the delayed message, and the push itself.

Nothing leaves the machine: the queue and the push services are fakes.
"""

import base64
import time
import uuid
from datetime import UTC, datetime, timedelta

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app import push
from app.config import get_settings
from app.db import get_engine
from app.models import PushSubscription

PHONE = "https://web.push.apple.com/QPhone"
LAPTOP = "https://fcm.googleapis.com/fcm/send/laptop"


def new_key() -> str:
    number = ec.generate_private_key(ec.SECP256R1()).private_numbers().private_value
    return base64.urlsafe_b64encode(number.to_bytes(32)).rstrip(b"=").decode()


@pytest.fixture(autouse=True)
def key(monkeypatch):
    monkeypatch.setattr(get_settings(), "vapid_private_key", new_key())


@pytest.fixture
def queue(monkeypatch):
    """What would wait on SQS: (rest id, seconds)."""
    sent: list[tuple[uuid.UUID, float]] = []

    def wait(rest_id, ends_at):
        sent.append((rest_id, (ends_at - datetime.now(UTC)).total_seconds()))

    monkeypatch.setattr(push, "wait", wait)
    return sent


@pytest.fixture
def pushes(monkeypatch):
    """Requests to the push services; `pushes.statuses` are the answers, 201 once they run out."""

    class Pushes(list):
        statuses: list = []

    sent = Pushes()
    sent.statuses = []

    def post(url, headers, timeout):
        sent.append((url, headers))
        answer = sent.statuses.pop(0) if sent.statuses else 201
        if isinstance(answer, Exception):
            raise answer
        return httpx.Response(answer)

    monkeypatch.setattr(push.httpx, "post", post)
    return sent


def rows():
    with Session(get_engine()) as db:
        return db.scalars(select(PushSubscription).order_by(PushSubscription.id)).all()


def subscribe(client, headers, endpoint=PHONE):
    return client.post("/api/push/subscription", json={"endpoint": endpoint}, headers=headers)


def rest(client, headers, seconds, endpoint=PHONE):
    body = {"endpoint": endpoint, "seconds": seconds}
    return client.post("/api/push/rest", json=body, headers=headers)


def time_is_up(ago=0):
    """As if every running rest ended `ago` seconds ago."""
    with Session(get_engine()) as db:
        db.execute(
            update(PushSubscription)
            .where(PushSubscription.rest_id.is_not(None))
            .values(rest_ends_at=datetime.now(UTC) - timedelta(seconds=ago))
        )
        db.commit()


def arrive(client, *rest_ids):
    """The queue hands the messages back, as Lambda does for SQS."""
    records = [{"messageId": str(i), "body": push.token_for(r)} for i, r in enumerate(rest_ids)]
    res = client.post("/events", json={"Records": records})
    assert res.status_code == 200
    assert res.json() == {"batchItemFailures": []}


def test_alert_goes_to_the_device_that_is_resting(client, signed_in, queue, pushes):
    me = signed_in()
    assert subscribe(client, me).status_code == 204
    assert subscribe(client, me, LAPTOP).status_code == 204
    assert rest(client, me, 90).status_code == 204
    [(rest_id, seconds)] = queue
    assert 88 < seconds <= 90

    time_is_up()
    arrive(client, rest_id)
    [(url, headers)] = pushes
    assert url == PHONE
    assert headers["Urgency"] == "high"
    assert headers["TTL"] == "60"

    # SQS can deliver a message twice; the alert still goes once.
    arrive(client, rest_id)
    assert len(pushes) == 1


def test_push_is_signed_with_the_key_the_browser_was_given(client, signed_in, queue, pushes):
    me = signed_in()
    given = client.get("/api/me", headers=me).json()["push_key"]
    subscribe(client, me)
    rest(client, me, 60)
    time_is_up()
    arrive(client, queue[0][0])

    scheme, _, params = pushes[0][1]["Authorization"].partition(" ")
    token, key = (part.split("=", 1)[1] for part in params.split(", "))
    assert scheme == "vapid"
    assert key == given
    point = base64.urlsafe_b64decode(key + "=" * (-len(key) % 4))
    public = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), point)
    claims = jwt.decode(token, public, algorithms=["ES256"], audience="https://web.push.apple.com")
    assert claims["sub"].startswith("mailto:")
    # Push services refuse more than 24 hours.
    assert time.time() + 3600 < claims["exp"] < time.time() + 24 * 3600


@pytest.mark.parametrize("change", [None, 120])
def test_clearing_or_extending_drops_the_old_message(client, signed_in, queue, pushes, change):
    me = signed_in()
    subscribe(client, me)
    rest(client, me, 90)
    old = queue[0][0]
    rest(client, me, change)
    time_is_up()
    arrive(client, old)
    assert pushes == []
    assert len(queue) == (1 if change is None else 2)


def test_a_wait_longer_than_the_queue_allows_goes_round_again(client, signed_in, queue, pushes):
    me = signed_in()
    subscribe(client, me)
    rest(client, me, 930)
    rest_id = queue[0][0]
    with Session(get_engine()) as db:
        db.execute(
            update(PushSubscription).values(rest_ends_at=datetime.now(UTC) + timedelta(seconds=30))
        )
        db.commit()
    arrive(client, rest_id)
    assert pushes == []
    assert queue[1][0] == rest_id
    assert 28 < queue[1][1] <= 30

    time_is_up()
    arrive(client, rest_id)
    assert len(pushes) == 1


def test_a_late_message_is_dropped(client, signed_in, queue, pushes):
    me = signed_in()
    subscribe(client, me)
    rest(client, me, 90)
    time_is_up(ago=61)
    arrive(client, queue[0][0])
    assert pushes == []
    assert rows()[0].rest_id is None


@pytest.mark.parametrize("gone", [404, 410])
def test_a_dropped_subscription_is_forgotten(client, signed_in, queue, pushes, gone):
    me = signed_in()
    subscribe(client, me)
    rest(client, me, 90)
    time_is_up()
    pushes.statuses = [gone]
    arrive(client, queue[0][0])
    assert rows() == []
    # The app hears about it on the next rest, and subscribes again.
    assert rest(client, me, 90).status_code == 404


@pytest.mark.parametrize("first", [503, httpx.ConnectError("down")])
def test_one_retry_when_the_push_service_stumbles(client, signed_in, queue, pushes, first):
    me = signed_in()
    subscribe(client, me)
    rest(client, me, 90)
    time_is_up()
    pushes.statuses = [first, 201]
    arrive(client, queue[0][0])
    assert len(pushes) == 2
    assert len(rows()) == 1


def test_failure_log_leaves_out_the_device_address(client, signed_in, queue, pushes, caplog):
    me = signed_in()
    subscribe(client, me)
    rest(client, me, 90)
    time_is_up()
    pushes.statuses = [403]
    arrive(client, queue[0][0])
    assert "web.push.apple.com" in caplog.text
    assert "QPhone" not in caplog.text


def test_one_bad_message_does_not_stop_the_others(client, signed_in, queue, pushes, monkeypatch):
    me = signed_in()
    subscribe(client, me)
    subscribe(client, me, LAPTOP)
    rest(client, me, 90)
    rest(client, me, 90, LAPTOP)
    time_is_up()
    pushes.statuses = [RuntimeError("bug")]
    arrive(client, *(r for r, _ in queue))
    assert [url for url, _ in pushes] == [PHONE, LAPTOP]


def test_events_only_acts_on_messages_we_signed(client, signed_in, queue, pushes, monkeypatch):
    # The queue's messages reach the app without Cloudflare's header.
    me = signed_in()
    subscribe(client, me)
    rest(client, me, 90)
    time_is_up()
    monkeypatch.setattr(get_settings(), "origin_secret", "s3cret-from-cloudflare")
    rest_id = str(queue[0][0])
    session = me["Authorization"].removeprefix("Bearer ")
    forged = jwt.encode({"aud": "rest-alert", "rest": rest_id}, "x" * 40, algorithm="HS256")
    for body in (
        {},
        {"Records": "x"},
        {"Records": [None, {}, {"body": 5}]},
        {"Records": [{"body": rest_id}, {"body": session}, {"body": forged}]},
    ):
        assert client.post("/events", json=body).status_code == 200
    assert pushes == []
    arrive(client, queue[0][0])
    assert len(pushes) == 1


def test_a_queue_message_is_not_a_sign_in(client, signed_in):
    signed_in()
    token = push.token_for(uuid.uuid4())
    assert client.get("/api/me", headers={"Authorization": f"Bearer {token}"}).status_code == 401


@pytest.mark.parametrize(
    "endpoint",
    [
        "http://web.push.apple.com/x",
        "https://example.com/x",
        "https://web.push.apple.com.example.com/x",
        "https://evilpush.apple.com/x",
        "https://fcm.googleapis.com@example.com/x",
        "https://fcm.googleapis.com:8443/x",
        "https://169.254.169.254/latest/meta-data",
        "https://[bad/x",
        "not a url",
    ],
)
def test_only_the_browsers_push_services_are_called(client, signed_in, endpoint):
    assert subscribe(client, signed_in(), endpoint).status_code == 400


def test_real_push_services_are_accepted():
    for endpoint in (
        PHONE,
        LAPTOP,
        "https://updates.push.services.mozilla.com/wpush/v2/x",
        "https://wns2-by3p.notify.windows.com/w/?token=x",
    ):
        assert push.allowed_endpoint(endpoint), endpoint


def test_a_device_belongs_to_whoever_is_signed_in(client, signed_in, queue, pushes):
    first, second = signed_in("first@example.com"), signed_in("second@example.com")
    subscribe(client, first)
    rest(client, first, 90)
    # Subscribing again changes nothing for the same person...
    subscribe(client, first)
    assert rows()[0].rest_id == queue[0][0]
    # ...and moves the device, without the first person's rest, for someone else.
    subscribe(client, second)
    assert rest(client, first, 90).status_code == 404
    arrive(client, queue[0][0])
    assert pushes == []

    # Nobody can turn off someone else's.
    client.request("DELETE", "/api/push/subscription", json={"endpoint": PHONE}, headers=first)
    assert len(rows()) == 1
    client.request("DELETE", "/api/push/subscription", json={"endpoint": PHONE}, headers=second)
    assert rows() == []


def test_oldest_devices_make_way(client, signed_in):
    me = signed_in()
    for i in range(push.MAX_DEVICES + 2):
        subscribe(client, me, f"{PHONE}{i}")
    kept = [r.endpoint for r in rows()]
    assert kept == [f"{PHONE}{i}" for i in range(2, push.MAX_DEVICES + 2)]


@pytest.mark.parametrize("seconds", [0, -5, 7201, "soon"])
def test_silly_rests_are_refused(client, signed_in, queue, seconds):
    me = signed_in()
    subscribe(client, me)
    assert rest(client, me, seconds).status_code == 422


def test_signed_out_gets_nothing(client):
    assert subscribe(client, {}).status_code == 401
    assert rest(client, {}, 90).status_code == 401


def test_off_until_set_up(client, signed_in, monkeypatch):
    me = signed_in()
    # Production without a queue would accept rests and never send the alert.
    monkeypatch.setattr(get_settings(), "env", "production")
    assert client.get("/api/me", headers=me).json()["push_key"] is None
    monkeypatch.setattr(get_settings(), "rest_queue_url", "https://sqs.example/q")
    assert client.get("/api/me", headers=me).json()["push_key"]
    monkeypatch.setattr(get_settings(), "vapid_private_key", "")
    assert client.get("/api/me", headers=me).json()["push_key"] is None
    assert subscribe(client, me).status_code == 503
    assert rest(client, me, 90).status_code == 503


@pytest.fixture
def sqs(monkeypatch):
    """Messages put on the queue; `sqs.problems` are raised first, one per try."""

    class Sqs(list):
        problems: list

    sent = Sqs()
    sent.problems = []

    def send(queue_url, message, delay):
        assert queue_url == "https://sqs.example/q"
        if sent.problems:
            raise sent.problems.pop(0)
        sent.append((message, delay))

    monkeypatch.setattr(push.sqs, "send", send)
    monkeypatch.setattr(get_settings(), "rest_queue_url", "https://sqs.example/q")
    return sent


def test_sqs_message(sqs):
    rest_id = uuid.uuid4()
    now = datetime.now(UTC)
    push.wait(rest_id, now + timedelta(seconds=90.9))
    push.wait(rest_id, now + timedelta(seconds=930))  # SQS holds a message for 15 minutes at most
    assert [delay for _, delay in sqs] == [90, 900]
    assert push.read_token(sqs[0][0]) == rest_id


def test_a_slow_first_send_does_not_make_the_alert_late(sqs, monkeypatch):
    # Seen in production on 2026-12-23: loading boto3 took about 3 s, all added to the wait.
    monkeypatch.setattr(push.sqs, "client", lambda: time.sleep(1.5))
    push.wait(uuid.uuid4(), datetime.now(UTC) + timedelta(seconds=30))
    assert [delay for _, delay in sqs] == [28]


def test_a_failed_send_is_tried_once_more(sqs):
    sqs.problems = [httpx.ConnectError("down")]
    push.wait(uuid.uuid4(), datetime.now(UTC) + timedelta(seconds=30.5))
    assert [delay for _, delay in sqs] == [30]

    sqs.problems = [httpx.ConnectError("down")] * 2
    with pytest.raises(httpx.ConnectError):  # not lost quietly
        push.wait(uuid.uuid4(), datetime.now(UTC) + timedelta(seconds=30))


def test_dev_waits_in_a_thread(client, signed_in, pushes):
    me = signed_in()
    subscribe(client, me)
    rest(client, me, 0.2)
    for _ in range(50):
        if pushes:
            break
        time.sleep(0.1)
    assert [url for url, _ in pushes] == [PHONE]


def test_export_lists_devices_without_their_address(client, signed_in):
    me = signed_in()
    subscribe(client, me)
    data = client.get("/api/me/export", headers=me)
    assert len(data.json()["rest_alert_devices"]) == 1
    assert "QPhone" not in data.text
