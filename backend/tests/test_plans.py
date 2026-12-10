"""Free vs Pro limits (app/plans.py) for free, Pro, comped and lapsed accounts, and the rule
that nothing is limited until billing is switched on for the account."""

import pytest
from sqlalchemy import text

from app.config import get_settings
from app.db import get_engine
from app.plans import FREE_CUSTOM_EXERCISES

EMAIL = "lifter@example.com"


@pytest.fixture
def billing_on(monkeypatch):
    settings = get_settings()
    monkeypatch.setattr(settings, "stripe_secret_key", "sk_test_fake")
    monkeypatch.setattr(settings, "billing_enabled_for", "all")


def set_plan(plan, source=None, status=None):
    with get_engine().begin() as conn:
        conn.execute(
            text(
                "UPDATE app_user SET plan = :p, plan_source = :s, plan_status = :st"
                " WHERE email = :e"
            ),
            {"p": plan, "s": source, "st": status, "e": EMAIL},
        )


PLANS = {
    "pro": ("pro", "stripe", "active"),
    "comp": ("pro", "comp", "active"),
    "lapsed": ("free", "stripe", "canceled"),
    "free": ("free", None, None),
}


def add_exercise(client, h, name):
    body = {"name": name, "equipment": "Machine", "muscle_group": "Back"}
    return client.post("/api/exercises", json=body, headers=h)


def catalog_id(client, h, name="Back Squat"):
    return next(
        e["id"] for e in client.get("/api/exercises", headers=h).json() if e["name"] == name
    )


def add_routine(client, h, name="Day 1"):
    body = {"name": name, "exercise_ids": [catalog_id(client, h)]}
    return client.post("/api/routines", json=body, headers=h)


def test_everything_is_open_until_billing_is_switched_on(client, signed_in):
    h = signed_in(EMAIL)
    for i in range(FREE_CUSTOM_EXERCISES + 2):
        assert add_exercise(client, h, f"Lift {i}").status_code == 201
    assert add_routine(client, h).status_code == 201
    me = client.get("/api/me", headers=h).json()
    assert (me["plan"], me["pro"], me["custom_exercise_limit"]) == ("free", True, None)


def test_billing_on_for_someone_else_leaves_this_account_open(client, signed_in, monkeypatch):
    monkeypatch.setattr(get_settings(), "stripe_secret_key", "sk_test_fake")
    monkeypatch.setattr(get_settings(), "billing_enabled_for", "grant@example.com")
    h = signed_in(EMAIL)
    assert add_routine(client, h).status_code == 201
    assert client.get("/api/me", headers=h).json()["pro"] is True


@pytest.mark.parametrize("plan", ["free", "lapsed"])
def test_free_custom_exercise_limit(client, signed_in, billing_on, plan):
    h = signed_in(EMAIL)
    set_plan(*PLANS[plan])
    for i in range(FREE_CUSTOM_EXERCISES):
        assert add_exercise(client, h, f"Lift {i}").status_code == 201
    res = add_exercise(client, h, "One more")
    assert res.status_code == 402
    assert f"{FREE_CUSTOM_EXERCISES} custom exercises" in res.json()["detail"]
    me = client.get("/api/me", headers=h).json()
    assert (me["pro"], me["custom_exercise_limit"]) == (False, FREE_CUSTOM_EXERCISES)


@pytest.mark.parametrize("plan", ["pro", "comp"])
def test_pro_has_no_custom_exercise_limit(client, signed_in, billing_on, plan):
    h = signed_in(EMAIL)
    set_plan(*PLANS[plan])
    for i in range(FREE_CUSTOM_EXERCISES + 2):
        assert add_exercise(client, h, f"Lift {i}").status_code == 201
    me = client.get("/api/me", headers=h).json()
    assert (me["pro"], me["custom_exercise_limit"]) == (True, None)


def test_lapsed_pro_keeps_extra_custom_exercises_read_only(client, signed_in, billing_on):
    h = signed_in(EMAIL)
    set_plan(*PLANS["pro"])
    ids = [add_exercise(client, h, f"Lift {i}").json()["id"] for i in range(7)]
    set_plan(*PLANS["lapsed"])

    # Nothing is deleted.
    names = {e["name"] for e in client.get("/api/exercises", headers=h).json()}
    assert {f"Lift {i}" for i in range(7)} <= names
    # The five oldest can still be edited, the rest can't.
    rename = {"name": "Renamed"}
    assert client.patch(f"/api/exercises/{ids[0]}", json=rename, headers=h).status_code == 200
    res = client.patch(f"/api/exercises/{ids[5]}", json={"name": "Nope"}, headers=h)
    assert res.status_code == 402
    # Logging stays free, even against a read-only one.
    log = {"weight": 50, "reps": 5, "sets": 3}
    assert client.post(f"/api/exercises/{ids[6]}/logs", json=log, headers=h).status_code == 201
    # Deleting is always allowed, and frees a slot once under the limit.
    assert client.delete(f"/api/exercises/{ids[6]}", headers=h).status_code == 204
    assert client.delete(f"/api/exercises/{ids[5]}", headers=h).status_code == 204
    assert add_exercise(client, h, "New").status_code == 402  # still 5
    assert client.delete(f"/api/exercises/{ids[4]}", headers=h).status_code == 204
    assert add_exercise(client, h, "New").status_code == 201


@pytest.mark.parametrize("plan", ["free", "lapsed"])
def test_routines_need_pro(client, signed_in, billing_on, plan):
    h = signed_in(EMAIL)
    set_plan(*PLANS[plan])
    res = add_routine(client, h)
    assert res.status_code == 402
    assert "Pro" in res.json()["detail"]
    assert client.get("/api/routines", headers=h).json() == []


@pytest.mark.parametrize("plan", ["pro", "comp"])
def test_pro_routines(client, signed_in, billing_on, plan):
    h = signed_in(EMAIL)
    set_plan(*PLANS[plan])
    routine = add_routine(client, h).json()
    res = client.patch(f"/api/routines/{routine['id']}", json={"name": "Day A"}, headers=h)
    assert res.status_code == 200
    start = {"routine_id": routine["id"]}
    assert client.post("/api/workouts", json=start, headers=h).status_code == 201


def test_lapsed_pro_routines_are_read_only(client, signed_in, billing_on):
    h = signed_in(EMAIL)
    set_plan(*PLANS["pro"])
    routine = add_routine(client, h).json()
    set_plan(*PLANS["lapsed"])

    assert [r["name"] for r in client.get("/api/routines", headers=h).json()] == ["Day 1"]
    assert client.get(f"/api/routines/{routine['id']}", headers=h).status_code == 200
    res = client.patch(f"/api/routines/{routine['id']}", json={"name": "Day A"}, headers=h)
    assert res.status_code == 402
    start = {"routine_id": routine["id"]}
    assert client.post("/api/workouts", json=start, headers=h).status_code == 402
    assert client.delete(f"/api/routines/{routine['id']}", headers=h).status_code == 204
