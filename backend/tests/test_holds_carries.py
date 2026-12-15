"""Timed holds (Plank: seconds per set) and carries (Farmer's Carry: distance per set)."""

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.db import get_engine


def exercise(client, headers, name):
    rows = client.get("/api/exercises", headers=headers).json()
    return next(e for e in rows if e["name"] == name)


def logs_url(client, headers, name):
    return f"/api/exercises/{exercise(client, headers, name)['id']}/logs"


def test_catalog_has_holds_and_carries(client, signed_in):
    headers = signed_in()
    rows = client.get("/api/exercises", headers=headers).json()
    measures = {e["name"]: e["measure"] for e in rows}
    assert measures["Plank"] == "time"
    assert measures["Dead Hang"] == "time"
    assert measures["Farmer's Carry"] == "distance"
    assert measures["Bench Press"] == "reps"
    assert measures["Treadmill"] == "time"  # cardio: one total time


def test_plank_logs_a_hold_time(client, signed_in):
    headers = signed_in()
    url = logs_url(client, headers, "Plank")
    res = client.post(url, json={"weight": 0, "seconds": 60, "sets": 3}, headers=headers)
    assert res.status_code == 201, res.text
    entry = res.json()
    assert (entry["weight"], entry["seconds"], entry["sets"]) == (0, 60, 3)
    assert entry["reps"] is None and entry["distance"] is None
    assert entry["duration_seconds"] is None

    # Fix the time later; it stays a hold.
    fixed = client.patch(f"/api/logs/{entry['id']}", json={"seconds": 75}, headers=headers)
    assert fixed.status_code == 200
    assert (fixed.json()["seconds"], fixed.json()["reps"]) == (75, None)


def test_weighted_hold_per_set(client, signed_in):
    headers = signed_in()
    url = logs_url(client, headers, "Plank")
    sets = [
        {"weight": 0, "seconds": 90},
        {"weight": 25, "seconds": 45},
        {"weight": 25, "seconds": 50, "kind": "failure"},
    ]
    entry = client.post(url, json={"set_details": sets}, headers=headers).json()
    # Summary: the heaviest set, and the longest of equally heavy ones.
    assert (entry["weight"], entry["seconds"], entry["sets"]) == (25, 50, 3)
    assert [s["seconds"] for s in entry["set_details"]] == [90, 45, 50]
    assert all(s["reps"] is None for s in entry["set_details"])


def test_farmers_carry_logs_weight_and_distance(client, signed_in):
    headers = signed_in()
    url = logs_url(client, headers, "Farmer's Carry")
    res = client.post(
        url, json={"weight": 70, "distance": 40, "sets": 4, "unit": "kg"}, headers=headers
    )
    assert res.status_code == 201, res.text
    entry = res.json()
    assert (entry["weight"], entry["distance"], entry["sets"], entry["unit"]) == (70, 40, 4, "kg")

    per_set = client.post(
        url,
        json={"set_details": [{"weight": 100, "distance": 30.5}, {"weight": 100, "distance": 40}]},
        headers=headers,
    ).json()
    assert (per_set["weight"], per_set["distance"]) == (100, 40)
    assert per_set["set_details"][0]["distance"] == 30.5

    export = client.get("/api/me/export", headers=headers).json()
    carry = next(e for e in export["entries"] if e["sets"] == 4)
    assert (carry["distance"], carry["distance_unit"]) == (40, "m")


def test_each_exercise_logs_its_own_amount(client, signed_in):
    headers = signed_in()
    plank = logs_url(client, headers, "Plank")
    carry = logs_url(client, headers, "Farmer's Carry")
    bench = logs_url(client, headers, "Bench Press")
    treadmill = logs_url(client, headers, "Treadmill")

    def post(url, body):
        return client.post(url, json=body, headers=headers).status_code

    assert post(plank, {"weight": 0, "reps": 10, "sets": 1}) == 422
    assert post(plank, {"duration_seconds": 60}) == 422
    assert post(carry, {"weight": 50, "seconds": 30, "sets": 1}) == 422
    assert post(bench, {"weight": 135, "seconds": 30, "sets": 1}) == 422
    assert post(treadmill, {"weight": 0, "seconds": 600, "sets": 1}) == 422
    # One amount per set, and the same one in every set.
    assert post(plank, {"weight": 0, "seconds": 30, "reps": 5, "sets": 1}) == 422
    assert post(plank, {"weight": 0, "sets": 1}) == 422
    mixed = [{"weight": 0, "seconds": 30}, {"weight": 0, "reps": 5}]
    assert post(plank, {"set_details": mixed}) == 422

    # An edit can't swap the amount either.
    hold = client.post(plank, json={"weight": 0, "seconds": 30, "sets": 2}, headers=headers).json()
    assert (
        client.patch(f"/api/logs/{hold['id']}", json={"reps": 8}, headers=headers).status_code
        == 422
    )


@pytest.mark.parametrize(
    "body",
    [
        {"weight": 0, "seconds": 0, "sets": 1},
        {"weight": 0, "seconds": 86_401, "sets": 1},
    ],
)
def test_hold_bounds(client, signed_in, body):
    headers = signed_in()
    assert (
        client.post(logs_url(client, headers, "Plank"), json=body, headers=headers).status_code
        == 422
    )


@pytest.mark.parametrize("distance", [0, -1, 10_000.01])
def test_distance_bounds(client, signed_in, distance):
    headers = signed_in()
    url = logs_url(client, headers, "Farmer's Carry")
    body = {"weight": 50, "distance": distance, "sets": 1}
    assert client.post(url, json=body, headers=headers).status_code == 422


def test_quick_edit_of_per_set_hold(client, signed_in):
    headers = signed_in()
    url = logs_url(client, headers, "Plank")
    sets = [{"weight": 0, "seconds": 60}, {"weight": 0, "seconds": 45}]
    entry = client.post(url, json={"set_details": sets}, headers=headers).json()
    quick = client.patch(
        f"/api/logs/{entry['id']}", json={"weight": 0, "seconds": 50, "sets": 3}, headers=headers
    ).json()
    assert quick["set_details"] == []
    assert (quick["seconds"], quick["sets"]) == (50, 3)


def test_the_database_enforces_one_amount(client, signed_in):
    headers = signed_in()
    client.post(
        logs_url(client, headers, "Plank"),
        json={"set_details": [{"weight": 0, "seconds": 60}]},
        headers=headers,
    )
    with get_engine().connect() as conn:
        for statement in (
            "UPDATE log_entry SET reps = 5",
            "UPDATE log_entry SET seconds = NULL",
            "UPDATE log_set SET distance = 10",
            "UPDATE log_set SET seconds = NULL",
            "UPDATE exercise SET measure = 'reps' WHERE muscle_group = 'Cardio'",
            "UPDATE exercise SET measure = 'laps'",
        ):
            with pytest.raises(IntegrityError):
                conn.execute(text(statement))
            conn.rollback()


def test_custom_hold_and_switching(client, signed_in):
    headers = signed_in()
    made = client.post(
        "/api/exercises",
        json={
            "name": "L-Sit",
            "equipment": "Bodyweight",
            "muscle_group": "Core",
            "measure": "time",
        },
        headers=headers,
    )
    assert made.status_code == 201
    assert made.json()["measure"] == "time"
    ex = made.json()["id"]

    # Without logs it can change; cardio forces time, and leaving cardio goes back to reps.
    res = client.patch(f"/api/exercises/{ex}", json={"measure": "distance"}, headers=headers)
    assert res.json()["measure"] == "distance"
    res = client.patch(f"/api/exercises/{ex}", json={"muscle_group": "Cardio"}, headers=headers)
    assert res.json()["measure"] == "time"
    res = client.patch(f"/api/exercises/{ex}", json={"muscle_group": "Core"}, headers=headers)
    assert res.json()["measure"] == "reps"
    res = client.patch(
        f"/api/exercises/{ex}", json={"muscle_group": "Core", "measure": "time"}, headers=headers
    )
    assert res.json()["measure"] == "time"

    url = f"/api/exercises/{ex}/logs"
    assert (
        client.post(url, json={"weight": 0, "seconds": 20, "sets": 3}, headers=headers).status_code
        == 201
    )
    # With logs, what it measures is fixed.
    res = client.patch(f"/api/exercises/{ex}", json={"measure": "reps"}, headers=headers)
    assert res.status_code == 409


def test_custom_exercise_rules(client, signed_in):
    headers = signed_in()

    def make(**fields):
        body = {"name": "Thing", "equipment": "Other", "muscle_group": "Core", **fields}
        return client.post("/api/exercises", json=body, headers=headers).status_code

    assert make(muscle_group="Cardio", measure="reps") == 422
    assert make(measure="time", body_weight_pct=100) == 422
    assert make(measure="laps") == 422
    assert make(muscle_group="Cardio") == 201  # measure defaults to time
