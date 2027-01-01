"""List routes load in a fixed number of queries, however much data they return.

An N+1 (one lazy load per row, inside the response loop) showed up in the 2026-12-16 baseline as
21 queries for a week of /api/workouts and 11 for /api/exercises/recent (docs/PERFORMANCE.md).
Each route here is called with a little data and then with a lot more, and must run the same
number of queries both times, and no more than its pinned count. The count comes from the timing
logger's db_queries (app/timing.py), the same number CloudWatch shows.
"""

import json
import logging
from datetime import UTC, datetime, timedelta
from urllib.parse import urlencode

import pytest

# Ceilings per route, sign-in lookup included. Raise one only for a deliberate new query.
PINNED = {
    "/api/workouts": 8,
    "/api/exercises/recent": 4,
    "/api/logs": 4,
    "/api/routines": 4,
    "/api/exercises": 3,
    "/api/exercises/mine": 4,
    "/api/recap": 4,
}

EXERCISES = ["Back Squat", "Bench Press", "Deadlift", "Overhead Press", "Barbell Row"]


@pytest.fixture
def queries(client, caplog):
    caplog.set_level(logging.INFO, logger="pumpmap.timing")

    def count(url, headers):
        caplog.clear()
        res = client.get(url, headers=headers)
        assert res.status_code == 200, res.text
        lines = [json.loads(r.getMessage()) for r in caplog.records if r.name == "pumpmap.timing"]
        return lines[-1]["db_queries"], res.json()

    return count


def _ids(client, h):
    rows = client.get("/api/exercises", headers=h).json()
    return [next(e["id"] for e in rows if e["name"] == name) for name in EXERCISES]


def _log(client, h, exercise, body):
    res = client.post(f"/api/exercises/{exercise}/logs", json=body, headers=h)
    assert res.status_code == 201, res.text


def _run(client, h, name, exercise_ids):
    """A routine and one run of it, with an entry (per set) for each of its exercises."""
    r = client.post("/api/routines", json={"name": name, "exercise_ids": exercise_ids}, headers=h)
    w = client.post("/api/workouts", json={"routine_id": r.json()["id"]}, headers=h)
    assert w.status_code == 201, w.text
    sets = [{"weight": 60, "reps": 5}, {"weight": 80, "reps": 5}]
    for e in exercise_ids:
        _log(client, h, e, {"workout_id": w.json()["id"], "set_details": sets})


def _recap(today):
    """A week either side of today (tests can run near midnight), and the month before that."""
    days = {"before_start": -37, "before_end": -8, "start": -7, "end": 7}
    dates = {k: (today + timedelta(days=n)).isoformat() for k, n in days.items()}
    return urlencode({**dates, "tz": "UTC"})


def _urls():
    now = datetime.now(UTC)
    day = urlencode(
        {
            "start": (now - timedelta(hours=1)).isoformat(),
            "end": (now + timedelta(hours=1)).isoformat(),
        }
    )
    return {
        "/api/workouts": f"/api/workouts?{day}",
        "/api/exercises/recent": "/api/exercises/recent",
        "/api/logs": f"/api/logs?{day}",
        "/api/routines": "/api/routines",
        "/api/exercises": "/api/exercises",
        "/api/exercises/mine": "/api/exercises/mine",
        "/api/recap": f"/api/recap?{_recap(now.date())}",
    }


def test_list_routes_do_not_grow_with_the_data(client, signed_in, queries):
    h = signed_in()
    ids = _ids(client, h)

    _run(client, h, "Small", ids[:1])
    small = {route: queries(url, h) for route, url in _urls().items()}

    for n in range(4):
        _run(client, h, f"Big {n}", ids)
    big = {route: queries(url, h) for route, url in _urls().items()}

    # The data really did grow, or the comparison proves nothing.
    assert len(big["/api/workouts"][1]) == 5 > len(small["/api/workouts"][1])
    assert len(big["/api/exercises/recent"][1]) == 5 > len(small["/api/exercises/recent"][1])
    assert len(big["/api/logs"][1]) > len(small["/api/logs"][1])
    assert len(big["/api/recap"][1]["exercises"]) == 5 > len(small["/api/recap"][1]["exercises"])
    assert (
        len(big["/api/exercises/mine"][1]["logged"])
        == 5
        > len(small["/api/exercises/mine"][1]["logged"])
    )

    for route, ceiling in PINNED.items():
        assert big[route][0] == small[route][0], f"{route}: {small[route][0]} -> {big[route][0]}"
        assert big[route][0] <= ceiling, f"{route} runs {big[route][0]} queries"
