"""Supersets: grouping a routine's exercises, and logging them a round at a time into one entry
per exercise (migration 0024)."""

from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import pytest


def ex_id(client, h, name):
    rows = client.get("/api/exercises", headers=h).json()
    return next(e["id"] for e in rows if e["name"] == name)


@pytest.fixture
def gym(client, signed_in):
    """A signed-in lifter with a routine: Back Squat, then Bench Press + Barbell Row x 3."""
    h = signed_in()
    ids = [ex_id(client, h, n) for n in ("Back Squat", "Bench Press", "Barbell Row")]
    body = {
        "name": "Full body",
        "exercise_ids": ids,
        "supersets": [{"first": 2, "size": 2, "rounds": 3}],
    }
    res = client.post("/api/routines", json=body, headers=h)
    assert res.status_code == 201, res.text
    return h, ids, res.json()


def start(client, h, routine):
    return client.post("/api/workouts", json={"routine_id": routine["id"]}, headers=h).json()


def log_round(client, h, exercise, run, *reps, weight=100, **extra):
    body = {
        "set_details": [{"weight": weight, "reps": r} for r in reps],
        "workout_id": run["id"],
        "superset": 1,
        "client_id": str(uuid4()),
        **extra,
    }
    return client.post(f"/api/exercises/{exercise}/logs", json=body, headers=h)


def logs(client, h, exercise):
    return client.get(f"/api/exercises/{exercise}/logs", headers=h).json()


def groups(exercises):
    return [(e["superset"], e["rounds"]) for e in exercises]


# Grouping -------------------------------------------------------------------------------------


def test_a_routine_and_its_run_carry_the_supersets(client, gym):
    h, _, routine = gym
    expected = [(None, None), (1, 3), (1, 3)]
    assert groups(routine["exercises"]) == expected
    assert groups(client.get(f"/api/routines/{routine['id']}", headers=h).json()["exercises"]) == (
        expected
    )
    assert groups(start(client, h, routine)["routine_exercises"]) == expected


def test_changing_and_removing_supersets(client, gym):
    h, ids, routine = gym
    url = f"/api/routines/{routine['id']}"
    body = {"exercise_ids": ids, "supersets": [{"first": 1, "size": 3, "rounds": 4}]}
    res = client.patch(url, json=body, headers=h).json()
    assert groups(res["exercises"]) == [(1, 4)] * 3
    res = client.patch(url, json={"exercise_ids": ids, "supersets": []}, headers=h).json()
    assert groups(res["exercises"]) == [(None, None)] * 3


def test_an_app_from_before_supersets_keeps_them_when_only_renaming(client, gym):
    """It sends the name and every exercise, and knows nothing about supersets."""
    h, ids, routine = gym
    url = f"/api/routines/{routine['id']}"
    res = client.patch(url, json={"name": "New name", "exercise_ids": ids}, headers=h).json()
    assert res["name"] == "New name"
    assert groups(res["exercises"]) == [(None, None), (1, 3), (1, 3)]
    # Reordered, the old groups no longer mean anything.
    res = client.patch(url, json={"exercise_ids": ids[::-1]}, headers=h).json()
    assert groups(res["exercises"]) == [(None, None)] * 3


@pytest.mark.parametrize(
    "supersets",
    [
        [{"first": 1, "size": 1, "rounds": 3}],  # one exercise
        [{"first": 3, "size": 2, "rounds": 3}],  # past the end
        [{"first": 1, "size": 2, "rounds": 3}, {"first": 2, "size": 2, "rounds": 3}],  # overlap
        [{"first": 1, "size": 2, "rounds": 0}],
        [{"first": 1, "size": 2, "rounds": 21}],
    ],
)
def test_supersets_that_make_no_sense_are_refused(client, gym, supersets):
    h, ids, _ = gym
    body = {"name": "X", "exercise_ids": ids, "supersets": supersets}
    assert client.post("/api/routines", json=body, headers=h).status_code == 422


def test_no_repeats_or_cardio_in_a_superset(client, gym):
    h, ids, _ = gym
    for pair in ([ids[0], ids[0]], [ids[0], ex_id(client, h, "Treadmill")]):
        body = {
            "name": "X",
            "exercise_ids": pair,
            "supersets": [{"first": 1, "size": 2, "rounds": 3}],
        }
        assert client.post("/api/routines", json=body, headers=h).status_code == 422


def test_a_shared_routine_keeps_its_supersets(client, gym, signed_in):
    h, _, routine = gym
    token = client.post(f"/api/routines/{routine['id']}/shares", headers=h).json()["token"]
    expected = [(None, None), (1, 3), (1, 3)]
    assert groups(client.get(f"/api/shared-routines/{token}").json()["exercises"]) == expected
    bob = signed_in("bob@example.com")
    added = client.post(f"/api/shared-routines/{token}/add", headers=bob).json()
    assert groups(added["routine"]["exercises"]) == expected


def test_the_export_lists_supersets(client, gym):
    h, _, _ = gym
    routine = client.get("/api/me/export", headers=h).json()["routines"][0]
    assert routine["supersets"] == [{"exercises": ["Bench Press", "Barbell Row"], "rounds": 3}]


# Logging rounds -------------------------------------------------------------------------------


def test_rounds_grow_one_entry_per_exercise(client, gym):
    h, (_, bench, row), routine = gym
    run = start(client, h, routine)
    for reps in (10, 9, 8):
        assert log_round(client, h, bench, run, reps).status_code == 201
        assert log_round(client, h, row, run, reps, weight=80).status_code == 201

    (entry,) = logs(client, h, bench)
    assert [s["reps"] for s in entry["set_details"]] == [10, 9, 8]
    assert (entry["weight"], entry["reps"], entry["sets"]) == (100, 10, 3)
    assert (entry["superset"], entry["workout_id"]) == (1, run["id"])
    assert len(client.get(f"/api/workouts/{run['id']}", headers=h).json()["entries"]) == 2


def test_the_summary_follows_a_heavier_round(client, gym):
    h, (_, bench, _), routine = gym
    run = start(client, h, routine)
    log_round(client, h, bench, run, 10, weight=100)
    entry = log_round(client, h, bench, run, 6, weight=120).json()
    assert (entry["weight"], entry["reps"], entry["sets"]) == (120, 6, 2)


def test_a_retried_round_is_added_once(client, gym):
    h, (_, bench, _), routine = gym
    run = start(client, h, routine)
    log_round(client, h, bench, run, 10)
    again = str(uuid4())
    first = log_round(client, h, bench, run, 9, client_id=again)
    retry = log_round(client, h, bench, run, 9, client_id=again)
    assert (first.status_code, retry.status_code) == (201, 200)
    assert retry.json() == first.json()
    assert logs(client, h, bench)[0]["sets"] == 2

    # The same once the run is gone, when a round is otherwise logged as an ordinary entry.
    client.delete(f"/api/workouts/{run['id']}", headers=h)
    assert log_round(client, h, bench, run, 9, client_id=again).status_code == 200
    assert len(logs(client, h, bench)) == 1


def test_rounds_sent_at_once_all_count(client, gym):
    h, (_, bench, _), routine = gym
    run = start(client, h, routine)
    with ThreadPoolExecutor(4) as pool:
        codes = list(pool.map(lambda r: log_round(client, h, bench, run, r).status_code, [5] * 4))
    assert codes == [201] * 4
    (entry,) = logs(client, h, bench)
    assert entry["sets"] == 4


def test_a_round_joins_an_entry_edited_into_a_quick_one(client, gym):
    h, (_, bench, _), routine = gym
    run = start(client, h, routine)
    entry = log_round(client, h, bench, run, 10).json()
    quick = {"weight": 90, "reps": 12, "sets": 2}
    assert client.patch(f"/api/logs/{entry['id']}", json=quick, headers=h).status_code == 200
    grown = log_round(client, h, bench, run, 8).json()
    assert grown["id"] == entry["id"]
    sets = [(s["weight"], s["reps"]) for s in grown["set_details"]]
    assert sets == [(90, 12), (90, 12), (100, 8)]


def test_only_the_same_run_superset_and_unit_share_an_entry(client, gym):
    h, (_, bench, _), routine = gym
    run, other = start(client, h, routine), start(client, h, routine)
    log_round(client, h, bench, run, 10)
    log_round(client, h, bench, other, 10)
    log_round(client, h, bench, run, 10, superset=2)
    log_round(client, h, bench, run, 10, unit="kg", weight=50)
    # An ordinary entry in the run is left alone.
    plain = {"weight": 100, "reps": 8, "sets": 3, "workout_id": run["id"]}
    client.post(f"/api/exercises/{bench}/logs", json=plain, headers=h)
    assert sorted(e["sets"] for e in logs(client, h, bench)) == [1, 1, 1, 1, 3]


def test_the_entrys_time_is_its_last_round(client, gym):
    h, (_, bench, _), routine = gym
    run = start(client, h, routine)
    log_round(client, h, bench, run, 10, performed_at="2026-01-05T17:00:00Z")
    log_round(client, h, bench, run, 9, performed_at="2026-01-05T17:06:00Z")
    # One that waited offline and arrives late doesn't move it back.
    log_round(client, h, bench, run, 8, performed_at="2026-01-05T17:03:00Z")
    assert logs(client, h, bench)[0]["performed_at"] == "2026-01-05T17:06:00Z"


def test_a_round_for_a_deleted_run_is_kept_as_an_ordinary_entry(client, gym):
    h, (_, bench, _), routine = gym
    run = start(client, h, routine)
    client.delete(f"/api/workouts/{run['id']}", headers=h)
    entry = log_round(client, h, bench, run, 10).json()
    assert (entry["workout_id"], entry["superset"], entry["sets"]) == (None, None, 1)


def test_rounds_are_private_and_complete(client, gym, signed_in):
    h, (_, bench, _), routine = gym
    run = start(client, h, routine)
    bob = signed_in("bob@example.com")
    assert log_round(client, bob, bench, run, 10).status_code == 404
    assert log_round(client, h, bench, run, 10, client_id=None).status_code == 422
    assert log_round(client, h, bench, run, 10, workout_id=None).status_code == 422
    quick = {"weight": 1, "reps": 1, "sets": 1, "superset": 1, "workout_id": run["id"]}
    url = f"/api/exercises/{bench}/logs"
    assert client.post(url, json=quick, headers=h).status_code == 422
    assert logs(client, h, bench) == []
