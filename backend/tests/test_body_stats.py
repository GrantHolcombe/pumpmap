"""Body stats (migration 0014): opt-in health data, so nothing is stored without consent and
turning them off deletes everything."""

import logging

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db import get_engine
from app.models import BodyStat, User
from app.schemas import BODY_STATS_CONSENT_VERSION


def count_stats() -> int:
    with Session(get_engine()) as db:
        return db.scalar(select(func.count()).select_from(BodyStat))


def turn_on(client, headers):
    res = client.post(
        "/api/body-stats/consent", json={"version": BODY_STATS_CONSENT_VERSION}, headers=headers
    )
    assert res.status_code == 200, res.text
    return res.json()


def add(client, headers, **body):
    return client.post("/api/body-stats", json=body, headers=headers)


@pytest.fixture
def on(client, signed_in):
    h = signed_in()
    turn_on(client, h)
    return h


def test_off_by_default(client, signed_in):
    h = signed_in()
    me = client.get("/api/me", headers=h).json()
    assert (me["body_stats_consent_at"], me["body_stats_consent_version"]) == (None, None)


def test_nothing_without_consent(client, signed_in):
    h = signed_in()
    assert add(client, h, kind="weight", value=180, unit="lb").status_code == 403
    assert client.get("/api/body-stats", headers=h).status_code == 403
    assert count_stats() == 0


def test_consent_records_when_and_which_wording(client, signed_in):
    h = signed_in()
    user = turn_on(client, h)
    assert user["body_stats_consent_version"] == BODY_STATS_CONSENT_VERSION
    assert user["body_stats_consent_at"] is not None
    assert client.get("/api/me", headers=h).json()["body_stats_consent_at"] is not None


def test_consent_must_name_the_current_wording(client, signed_in):
    h = signed_in()
    for version in (0, BODY_STATS_CONSENT_VERSION + 1, None):
        res = client.post("/api/body-stats/consent", json={"version": version}, headers=h)
        assert res.status_code == 422
    assert client.get("/api/me", headers=h).json()["body_stats_consent_at"] is None


def test_add_list_edit_delete(client, on):
    weight = add(
        client, on, kind="weight", value=181.4, unit="lb", measured_at="2026-12-01T07:00:00Z"
    )
    assert weight.status_code == 201, weight.text
    fat = add(client, on, kind="body_fat", value=18.5, unit="%")
    height = add(client, on, kind="height", value=70, unit="in")
    assert fat.status_code == height.status_code == 201

    rows = client.get("/api/body-stats", headers=on).json()
    # Oldest first.
    assert [(r["kind"], r["value"], r["unit"]) for r in rows] == [
        ("weight", 181.4, "lb"),
        ("body_fat", 18.5, "%"),
        ("height", 70, "in"),
    ]

    stat_id = weight.json()["id"]
    res = client.patch(f"/api/body-stats/{stat_id}", json={"value": 82, "unit": "kg"}, headers=on)
    assert (res.status_code, res.json()["value"], res.json()["unit"]) == (200, 82, "kg")
    assert res.json()["kind"] == "weight"

    assert client.delete(f"/api/body-stats/{stat_id}", headers=on).status_code == 204
    assert len(client.get("/api/body-stats", headers=on).json()) == 2


@pytest.mark.parametrize(
    "kind,value,unit",
    [
        ("weight", 18, "%"),  # wrong unit for the kind
        ("height", 180, "lb"),
        ("body_fat", 20, "kg"),
        ("weight", 2000, "lb"),  # out of range
        ("weight", 5, "kg"),
        ("body_fat", 90, "%"),
        ("height", 300, "cm"),
        ("waist", 32, "in"),  # not a kind
    ],
)
def test_rejects_wrong_units_and_impossible_values(client, on, kind, value, unit):
    assert add(client, on, kind=kind, value=value, unit=unit).status_code == 422
    assert count_stats() == 0


def test_edit_keeps_units_valid_for_the_kind(client, on):
    stat_id = add(client, on, kind="height", value=178, unit="cm").json()["id"]
    res = client.patch(f"/api/body-stats/{stat_id}", json={"value": 180, "unit": "lb"}, headers=on)
    assert res.status_code == 422
    res = client.patch(f"/api/body-stats/{stat_id}", json={"value": 180}, headers=on)
    assert res.status_code == 422  # value without its unit


def test_no_future_dates(client, on):
    res = add(client, on, kind="weight", value=180, unit="lb", measured_at="2999-01-01T00:00:00Z")
    assert res.status_code == 422


def test_only_your_own(client, on, signed_in):
    stat_id = add(client, on, kind="weight", value=180, unit="lb").json()["id"]
    other = signed_in("other@example.com")
    turn_on(client, other)
    assert client.get("/api/body-stats", headers=other).json() == []
    assert client.delete(f"/api/body-stats/{stat_id}", headers=other).status_code == 404
    res = client.patch(f"/api/body-stats/{stat_id}", json={"value": 1, "unit": "%"}, headers=other)
    assert res.status_code == 404
    assert count_stats() == 1


def test_turning_off_deletes_everything_and_the_consent(client, on, signed_in):
    add(client, on, kind="weight", value=180, unit="lb")
    add(client, on, kind="body_fat", value=20, unit="%")
    other = signed_in("other@example.com")
    turn_on(client, other)
    add(client, other, kind="weight", value=60, unit="kg")

    res = client.delete("/api/body-stats", headers=on)
    assert res.status_code == 200
    assert res.json()["body_stats_consent_at"] is None
    with Session(get_engine()) as db:
        user = db.scalar(select(User).where(User.email == "lifter@example.com"))
        assert (user.body_stats_consent_at, user.body_stats_consent_version) == (None, None)
        assert db.scalar(select(func.count()).where(BodyStat.user_id == user.id)) == 0
    # Someone else's are untouched, and it's off again until they agree again.
    assert count_stats() == 1
    assert add(client, on, kind="weight", value=180, unit="lb").status_code == 403


def test_in_the_export_only_while_on(client, on):
    add(client, on, kind="height", value=178, unit="cm", measured_at="2026-11-01T12:00:00Z")
    data = client.get("/api/me/export", headers=on).json()["body_stats"]
    assert data["consent_version"] == BODY_STATS_CONSENT_VERSION
    assert data["measurements"] == [
        {"measured_at": "2026-11-01T12:00:00+00:00", "kind": "height", "value": 178, "unit": "cm"}
    ]
    client.delete("/api/body-stats", headers=on)
    assert client.get("/api/me/export", headers=on).json()["body_stats"] is None


def test_deleted_with_the_account(client, on):
    add(client, on, kind="weight", value=180, unit="lb")
    res = client.request("DELETE", "/api/me", json={"email": "lifter@example.com"}, headers=on)
    assert res.status_code == 204
    assert count_stats() == 0


def test_values_never_reach_the_logs(client, on, caplog):
    caplog.set_level(logging.DEBUG)
    add(client, on, kind="weight", value=187.3, unit="lb")
    add(client, on, kind="body_fat", value=23.7, unit="%")
    client.get("/api/body-stats", headers=on)
    client.delete("/api/body-stats", headers=on)
    text = caplog.text
    assert "187.3" not in text and "23.7" not in text
