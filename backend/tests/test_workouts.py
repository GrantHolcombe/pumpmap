"""Routine runs (workouts) and routines (saved exercise lists)."""

from datetime import UTC, datetime, timedelta
from urllib.parse import urlencode


def ex_id(client, headers, name):
    rows = client.get("/api/exercises", headers=headers).json()
    return next(e["id"] for e in rows if e["name"] == name)


def log(client, headers, exercise, **extra):
    body = {"weight": 100, "reps": 8, "sets": 3, **extra}
    return client.post(f"/api/exercises/{exercise}/logs", json=body, headers=headers).json()


def start(client, headers, routine_id):
    return client.post("/api/workouts", json={"routine_id": routine_id}, headers=headers)


def routine(client, headers, name, exercise_ids):
    body = {"name": name, "exercise_ids": exercise_ids}
    return client.post("/api/routines", json=body, headers=headers).json()


def test_no_manual_grouping(client, signed_in):
    """Daily summaries replaced grouping (2026-12-10): a workout needs a routine, and can't be
    renamed or regrouped (deleting a run is below)."""
    h = signed_in()
    bench = ex_id(client, h, "Bench Press")
    a = log(client, h, bench)
    res = client.post("/api/workouts", json={"name": "Push", "entry_ids": [a["id"]]}, headers=h)
    assert res.status_code == 422
    w = start(client, h, routine(client, h, "Push", [bench])["id"]).json()
    assert (
        client.patch(f"/api/workouts/{w['id']}", json={"name": "x"}, headers=h).status_code == 405
    )


def test_workouts_are_private(client, signed_in):
    alice, bob = signed_in("alice@example.com"), signed_in("bob@example.com")
    bench = ex_id(client, alice, "Bench Press")
    mine = routine(client, alice, "A", [bench])
    theirs = log(client, bob, bench)

    # Bob can't start Alice's routine, see her run, or log into it.
    assert start(client, bob, mine["id"]).status_code == 404
    w = start(client, alice, mine["id"]).json()
    assert client.get(f"/api/workouts/{w['id']}", headers=bob).status_code == 404
    r = client.post(
        f"/api/exercises/{bench}/logs",
        json={"weight": 1, "reps": 1, "sets": 1, "workout_id": w["id"]},
        headers=bob,
    )
    assert r.status_code == 404
    assert theirs["workout_id"] is None
    assert runs(client, bob, "2000-01-01T00:00:00Z", "2000-02-01T00:00:00Z").json() == []


def day_logs(client, headers):
    """Everything logged in the last few days (the tests log now)."""
    now = datetime.now(UTC)
    window = {
        "start": (now - timedelta(days=3)).isoformat(),
        "end": (now + timedelta(days=1)).isoformat(),
    }
    return client.get("/api/logs?" + urlencode(window), headers=headers).json()


def test_delete_a_run_keeping_its_entries(client, signed_in):
    """An accidental duplicate run (Grant, 2026-12-15): deleting it keeps what was logged."""
    h = signed_in()
    bench = ex_id(client, h, "Bench Press")
    r = routine(client, h, "Push", [bench])
    empty = start(client, h, r["id"]).json()
    used = start(client, h, r["id"]).json()
    entry = log(client, h, bench, workout_id=used["id"])

    assert client.delete(f"/api/workouts/{empty['id']}", headers=h).status_code == 204
    assert client.get(f"/api/workouts/{empty['id']}", headers=h).status_code == 404

    assert client.delete(f"/api/workouts/{used['id']}", headers=h).status_code == 204
    assert [(e["id"], e["workout_id"]) for e in day_logs(client, h)] == [(entry["id"], None)]
    # The routine itself is untouched.
    assert client.get(f"/api/routines/{r['id']}", headers=h).status_code == 200


def test_delete_a_run_and_its_entries(client, signed_in):
    h = signed_in()
    bench, squat = ex_id(client, h, "Bench Press"), ex_id(client, h, "Back Squat")
    w = start(client, h, routine(client, h, "Push", [bench, squat])["id"]).json()
    log(client, h, bench, workout_id=w["id"])
    per_set = {"set_details": [{"weight": 200, "reps": 5}], "workout_id": w["id"]}
    assert client.post(f"/api/exercises/{squat}/logs", json=per_set, headers=h).status_code == 201
    other = log(client, h, bench)  # logged the same day, outside the run

    res = client.delete(f"/api/workouts/{w['id']}?delete_entries=true", headers=h)
    assert res.status_code == 204
    assert [e["id"] for e in day_logs(client, h)] == [other["id"]]


def test_only_the_owner_can_delete_a_run(client, signed_in):
    alice, bob = signed_in("alice@example.com"), signed_in("bob@example.com")
    bench = ex_id(client, alice, "Bench Press")
    w = start(client, alice, routine(client, alice, "A", [bench])["id"]).json()
    log(client, alice, bench, workout_id=w["id"])
    res = client.delete(f"/api/workouts/{w['id']}?delete_entries=true", headers=bob)
    assert res.status_code == 404
    assert len(client.get(f"/api/workouts/{w['id']}", headers=alice).json()["entries"]) == 1


def test_logging_into_a_deleted_run_keeps_the_entry(client, signed_in):
    """An exercise screen left open, or a log waiting offline, after its run was deleted."""
    h = signed_in()
    bench = ex_id(client, h, "Bench Press")
    w = start(client, h, routine(client, h, "Push", [bench])["id"]).json()
    client.delete(f"/api/workouts/{w['id']}", headers=h)
    entry = log(client, h, bench, workout_id=w["id"])
    assert (entry["workout_id"], entry["weight"]) == (None, 100)


def runs(client, headers, start, end):
    return client.get("/api/workouts?" + urlencode({"start": start, "end": end}), headers=headers)


def test_runs_for_a_day(client, signed_in):
    """A day's runs: started that day, or with an entry logged that day (a backfill)."""
    from datetime import UTC, datetime, timedelta

    h = signed_in()
    squat, bench = ex_id(client, h, "Back Squat"), ex_id(client, h, "Bench Press")
    legs, push = routine(client, h, "Legs", [squat]), routine(client, h, "Push", [bench])
    started = start(client, h, legs["id"]).json()
    assert started["name"] == "Legs" and started["created_at"]
    # Push started now, but its one entry is backdated to ten days ago.
    old = start(client, h, push["id"]).json()
    when = (datetime.now(UTC) - timedelta(days=10)).replace(microsecond=0)
    log(client, h, bench, workout_id=old["id"], performed_at=when.isoformat())

    now = datetime.now(UTC)
    today = runs(
        client, h, (now - timedelta(hours=1)).isoformat(), (now + timedelta(hours=1)).isoformat()
    )
    assert [w["name"] for w in today.json()] == ["Legs", "Push"]
    then = runs(
        client, h, (when - timedelta(hours=1)).isoformat(), (when + timedelta(hours=1)).isoformat()
    )
    assert [w["name"] for w in then.json()] == ["Push"]
    assert [e["exercise"]["name"] for e in then.json()[0]["entries"]] == ["Bench Press"]

    # A deleted routine's runs drop out.
    client.delete(f"/api/routines/{legs['id']}", headers=h)
    today = runs(
        client, h, (now - timedelta(hours=1)).isoformat(), (now + timedelta(hours=1)).isoformat()
    )
    assert [w["name"] for w in today.json()] == ["Push"]

    bad = runs(client, h, "2026-01-02T00:00:00Z", "2026-01-01T00:00:00Z")
    assert bad.status_code == 422
    assert runs(client, h, "2026-01-01T00:00:00Z", "2026-06-01T00:00:00Z").status_code == 422


def test_routine_crud_and_order(client, signed_in):
    h = signed_in()
    ids = [ex_id(client, h, n) for n in ("Back Squat", "Bench Press", "Barbell Row")]
    r = client.post("/api/routines", json={"name": "Full body A", "exercise_ids": ids}, headers=h)
    assert r.status_code == 201
    routine = r.json()
    assert [e["name"] for e in routine["exercises"]] == ["Back Squat", "Bench Press", "Barbell Row"]

    # Reorder and drop one; the same exercise twice is allowed (e.g. a finisher).
    new_order = [ids[2], ids[0], ids[2]]
    routine = client.patch(
        f"/api/routines/{routine['id']}", json={"exercise_ids": new_order}, headers=h
    ).json()
    assert [e["id"] for e in routine["exercises"]] == new_order
    assert [x["name"] for x in client.get("/api/routines", headers=h).json()] == ["Full body A"]

    assert (
        client.post(
            "/api/routines", json={"name": "Empty", "exercise_ids": []}, headers=h
        ).status_code
        == 422
    )
    assert client.delete(f"/api/routines/{routine['id']}", headers=h).status_code == 204
    assert client.get("/api/routines", headers=h).json() == []


def test_start_a_routine_and_log_into_it(client, signed_in):
    h = signed_in()
    squat, bench = ex_id(client, h, "Back Squat"), ex_id(client, h, "Bench Press")
    routine = client.post(
        "/api/routines", json={"name": "Day 1", "exercise_ids": [squat, bench]}, headers=h
    ).json()

    w = start(client, h, routine["id"]).json()
    assert (w["name"], w["entries"]) == ("Day 1", [])
    assert [e["name"] for e in w["routine_exercises"]] == ["Back Squat", "Bench Press"]

    entry = log(client, h, squat, workout_id=w["id"])
    assert entry["workout_id"] == w["id"]
    w = client.get(f"/api/workouts/{w['id']}", headers=h).json()
    assert [e["exercise"]["name"] for e in w["entries"]] == ["Back Squat"]

    # Deleting the routine keeps the workout and its entries.
    client.delete(f"/api/routines/{routine['id']}", headers=h)
    w = client.get(f"/api/workouts/{w['id']}", headers=h).json()
    assert (w["routine_id"], len(w["entries"])) == (None, 1)


def test_routines_are_private_and_custom_exercises_count(client, signed_in):
    alice, bob = signed_in("alice@example.com"), signed_in("bob@example.com")
    custom = client.post(
        "/api/exercises",
        json={"name": "Sled Push", "equipment": "Other", "muscle_group": "Legs"},
        headers=alice,
    ).json()
    r = client.post(
        "/api/routines", json={"name": "Mine", "exercise_ids": [custom["id"]]}, headers=alice
    ).json()
    assert client.get(f"/api/routines/{r['id']}", headers=bob).status_code == 404
    # Bob can't put Alice's custom exercise in his routine.
    assert (
        client.post(
            "/api/routines", json={"name": "B", "exercise_ids": [custom["id"]]}, headers=bob
        ).status_code
        == 404
    )
    # Deleting the custom exercise removes it from the routine.
    client.delete(f"/api/exercises/{custom['id']}", headers=alice)
    assert client.get(f"/api/routines/{r['id']}", headers=alice).json()["exercises"] == []
