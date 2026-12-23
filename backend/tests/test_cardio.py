"""Cardio machines log time (duration_seconds), not weight x reps x sets."""

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.db import get_engine


def exercise(client, headers, name):
    rows = client.get("/api/exercises", headers=headers).json()
    return next(e for e in rows if e["name"] == name)


def test_cardio_machines_are_in_the_catalog(client, signed_in):
    headers = signed_in()
    rows = client.get("/api/exercises", headers=headers).json()
    # Our own; the free-exercise-db import adds more (swimming, jump rope, ...).
    cardio = {e["name"] for e in rows if e["muscle_group"] == "Cardio" and not e["imported"]}
    assert cardio == {
        "Treadmill",
        "Stationary Bike",
        "Elliptical",
        "Rowing Machine",
        "Stair Climber",
        "Ski Erg",
    }


def test_log_time_on_a_cardio_machine(client, signed_in):
    headers = signed_in()
    url = f"/api/exercises/{exercise(client, headers, 'Treadmill')['id']}/logs"

    res = client.post(url, json={"duration_seconds": 1800}, headers=headers)
    assert res.status_code == 201
    entry = res.json()
    assert entry["duration_seconds"] == 1800
    assert (entry["weight"], entry["reps"], entry["sets"]) == (None, None, None)
    assert entry["set_details"] == []

    assert client.get(url, headers=headers).json()[0]["duration_seconds"] == 1800
    recent = client.get("/api/exercises/recent", headers=headers).json()
    assert recent[0]["last"]["duration_seconds"] == 1800

    # Fixing the time later.
    fixed = client.patch(
        f"/api/logs/{entry['id']}", json={"duration_seconds": 1500}, headers=headers
    )
    assert fixed.status_code == 200
    assert fixed.json()["duration_seconds"] == 1500


def test_cardio_and_lifts_dont_mix(client, signed_in):
    headers = signed_in()
    treadmill = f"/api/exercises/{exercise(client, headers, 'Treadmill')['id']}/logs"
    bench = f"/api/exercises/{exercise(client, headers, 'Bench Press')['id']}/logs"

    # A cardio machine needs a time, and only a time.
    assert (
        client.post(
            treadmill, json={"weight": 0, "reps": 1, "sets": 1}, headers=headers
        ).status_code
        == 422
    )
    assert (
        client.post(
            treadmill, json={"duration_seconds": 600, "reps": 10}, headers=headers
        ).status_code
        == 422
    )
    # A lift can't log a time.
    assert client.post(bench, json={"duration_seconds": 600}, headers=headers).status_code == 422

    # Nor can an edit turn one into the other.
    lift = client.post(bench, json={"weight": 135, "reps": 8, "sets": 3}, headers=headers).json()
    run = client.post(treadmill, json={"duration_seconds": 600}, headers=headers).json()
    assert (
        client.patch(
            f"/api/logs/{lift['id']}", json={"duration_seconds": 60}, headers=headers
        ).status_code
        == 422
    )
    assert (
        client.patch(f"/api/logs/{run['id']}", json={"reps": 5}, headers=headers).status_code == 422
    )


@pytest.mark.parametrize("seconds", [0, -5, 86_401])
def test_duration_bounds(client, signed_in, seconds):
    headers = signed_in()
    url = f"/api/exercises/{exercise(client, headers, 'Rowing Machine')['id']}/logs"
    assert client.post(url, json={"duration_seconds": seconds}, headers=headers).status_code == 422


def test_the_database_enforces_one_kind_per_entry(client, signed_in):
    """The check constraint backs up the API: a lift has no duration; cardio has no reps."""
    headers = signed_in()
    bench = exercise(client, headers, "Bench Press")["id"]
    client.post(
        f"/api/exercises/{bench}/logs", json={"weight": 100, "reps": 5, "sets": 5}, headers=headers
    )
    with get_engine().connect() as conn:
        with pytest.raises(IntegrityError):
            conn.execute(text("UPDATE log_entry SET duration_seconds = 60"))
        conn.rollback()
        with pytest.raises(IntegrityError):
            conn.execute(text("UPDATE log_entry SET weight = NULL"))
        conn.rollback()


def test_custom_cardio_exercise(client, signed_in):
    headers = signed_in()
    made = client.post(
        "/api/exercises",
        json={"name": "Assault Bike", "equipment": "Machine", "muscle_group": "Cardio"},
        headers=headers,
    ).json()
    url = f"/api/exercises/{made['id']}/logs"
    assert client.post(url, json={"duration_seconds": 300}, headers=headers).status_code == 201

    # With logs, it can't stop being cardio (its entries are all times).
    res = client.patch(
        f"/api/exercises/{made['id']}", json={"muscle_group": "Legs"}, headers=headers
    )
    assert res.status_code == 409
    # Other edits are fine.
    res = client.patch(f"/api/exercises/{made['id']}", json={"name": "Air Bike"}, headers=headers)
    assert res.status_code == 200


def test_custom_exercise_without_logs_can_switch(client, signed_in):
    headers = signed_in()
    made = client.post(
        "/api/exercises",
        json={"name": "Sled Push", "equipment": "Other", "muscle_group": "Legs"},
        headers=headers,
    ).json()
    res = client.patch(
        f"/api/exercises/{made['id']}", json={"muscle_group": "Cardio"}, headers=headers
    )
    assert res.status_code == 200


def test_distance_is_optional_and_editable(client, signed_in):
    headers = signed_in()
    url = f"/api/exercises/{exercise(client, headers, 'Treadmill')['id']}/logs"

    timed = client.post(url, json={"duration_seconds": 1500}, headers=headers).json()
    assert timed["cardio_distance"] is None

    res = client.post(
        url,
        json={"duration_seconds": 1500, "cardio_distance": 5, "unit": "kg"},
        headers=headers,
    )
    assert res.status_code == 201
    run = res.json()
    assert (run["cardio_distance"], run["duration_seconds"], run["unit"]) == (5, 1500, "kg")
    assert run["distance"] is None  # that one is a carry's

    log = f"/api/logs/{run['id']}"
    # A new time (all an app from before distances sends) leaves the distance alone.
    fixed = client.patch(log, json={"duration_seconds": 1440}, headers=headers).json()
    assert (fixed["duration_seconds"], fixed["cardio_distance"]) == (1440, 5)
    fixed = client.patch(log, json={"cardio_distance": 5.25}, headers=headers).json()
    assert (fixed["duration_seconds"], fixed["cardio_distance"]) == (1440, 5.25)
    # null takes it off; the time still can't be empty.
    fixed = client.patch(log, json={"cardio_distance": None}, headers=headers).json()
    assert (fixed["duration_seconds"], fixed["cardio_distance"]) == (1440, None)
    assert client.patch(log, json={"duration_seconds": None}, headers=headers).status_code == 422


@pytest.mark.parametrize("distance", [0, -1, 1000.01, 5.123])
def test_distance_bounds(client, signed_in, distance):
    headers = signed_in()
    url = f"/api/exercises/{exercise(client, headers, 'Treadmill')['id']}/logs"
    body = {"duration_seconds": 1500, "cardio_distance": distance}
    assert client.post(url, json=body, headers=headers).status_code == 422


def test_distance_needs_a_cardio_entry(client, signed_in):
    headers = signed_in()
    treadmill = f"/api/exercises/{exercise(client, headers, 'Treadmill')['id']}/logs"
    bench = f"/api/exercises/{exercise(client, headers, 'Bench Press')['id']}/logs"
    lift = {"weight": 135, "reps": 8, "sets": 3}

    # Not without a time, nor on a lift, new or edited.
    assert client.post(treadmill, json={"cardio_distance": 5}, headers=headers).status_code == 422
    assert (
        client.post(bench, json={**lift, "cardio_distance": 5}, headers=headers).status_code == 422
    )
    entry = client.post(bench, json=lift, headers=headers).json()
    res = client.patch(f"/api/logs/{entry['id']}", json={"cardio_distance": 5}, headers=headers)
    assert res.status_code == 422
    # The table's check backs that up.
    with get_engine().connect() as conn:
        with pytest.raises(IntegrityError):
            conn.execute(text("UPDATE log_entry SET cardio_distance = 5"))
        conn.rollback()


def test_distance_in_the_export(client, signed_in):
    headers = signed_in()
    url = f"/api/exercises/{exercise(client, headers, 'Treadmill')['id']}/logs"
    for unit in ("kg", "lb"):
        body = {"duration_seconds": 1500, "cardio_distance": 5, "unit": unit}
        client.post(url, json=body, headers=headers)
    client.post(url, json={"duration_seconds": 600}, headers=headers)

    entries = client.get("/api/me/export", headers=headers).json()["entries"]
    got = [(e["distance"], e["distance_unit"], e["duration_seconds"]) for e in entries]
    assert sorted(got, key=str) == sorted(
        [(5, "km", 1500), (5, "mi", 1500), (None, None, 600)], key=str
    )
