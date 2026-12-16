"""app.fold: folding custom exercises into the catalog exercise that covers them."""

from sqlalchemy.orm import Session

from app.db import get_engine
from app.fold import fold, matches


def catalog_id(client, headers, name):
    return next(
        e["id"] for e in client.get("/api/exercises", headers=headers).json() if e["name"] == name
    )


def custom(client, headers, name, **fields):
    body = {"name": name, "equipment": "Other", "muscle_group": "Full body", **fields}
    res = client.post("/api/exercises", json=body, headers=headers)
    assert res.status_code == 201
    return res.json()["id"]


def log(client, headers, exercise_id, weight=20, reps=15):
    body = {"weight": weight, "reps": reps, "sets": 3}
    assert (
        client.post(f"/api/exercises/{exercise_id}/logs", json=body, headers=headers).status_code
        == 201
    )


def run(ids, write=True, force=False):
    with Session(get_engine()) as db:
        return fold(db, ids, write, force)


def test_lists_customs_that_match(client, signed_in):
    alice = signed_in("alice@example.com")
    wall = custom(client, alice, "wall balls")  # plural, lowercase, other equipment
    squat = custom(client, alice, "Barbell Back Squat", equipment="Barbell", muscle_group="Legs")
    custom(client, alice, "My Odd Lift")
    with Session(get_engine()) as db:
        found = {c.id: e.name for c, e in matches(db)}
    assert found == {wall: "Wall Ball", squat: "Back Squat"}


def test_fold_moves_logs_and_routines(client, signed_in):
    alice = signed_in("alice@example.com")
    bob = signed_in("bob@example.com")
    target = catalog_id(client, alice, "Wall Ball")
    mine = custom(client, alice, "Wall Ball")
    bobs = custom(client, bob, "Wall Ball")
    log(client, alice, mine, weight=20, reps=15)
    log(client, alice, mine, weight=30, reps=10)  # her best
    log(client, alice, target, weight=14, reps=20)
    log(client, bob, bobs)
    routine = client.post(
        "/api/routines", json={"name": "Conditioning", "exercise_ids": [mine]}, headers=alice
    ).json()

    lines, ok = run([mine], write=False)
    assert ok and "2 logs, 1 in routines" in lines[0]
    assert len(client.get(f"/api/exercises/{target}/logs", headers=alice).json()) == 1  # dry run

    lines, ok = run([mine])
    assert ok
    assert client.get(f"/api/exercises/{mine}", headers=alice).status_code == 404
    logs = client.get(f"/api/exercises/{target}/logs", headers=alice).json()
    assert sorted(entry["weight"] for entry in logs) == [14, 20, 30]  # her PR came along
    opened = client.get(f"/api/routines/{routine['id']}", headers=alice).json()
    assert [e["id"] for e in opened["exercises"]] == [target]

    # Bob's own Wall Ball, with the same name, is untouched.
    assert client.get(f"/api/exercises/{bobs}", headers=bob).status_code == 200
    assert len(client.get(f"/api/exercises/{bobs}/logs", headers=bob).json()) == 1


def test_refuses_when_logged_numbers_would_change_meaning(client, signed_in):
    alice = signed_in("alice@example.com")
    target = catalog_id(client, alice, "Plank")
    reps_plank = custom(client, alice, "Planks", muscle_group="Core")  # reps, catalog is time
    bw_push_up = custom(
        client, alice, "Push-Ups", equipment="Bodyweight", muscle_group="Chest", body_weight_pct=70
    )
    log(client, alice, reps_plank, weight=0, reps=60)

    lines, ok = run([reps_plank, bw_push_up])
    assert not ok
    assert "measure reps vs time" in lines[0] and "body weight 70% vs 64%" in lines[1]
    # Nothing was written, even for the other id.
    assert client.get(f"/api/exercises/{reps_plank}", headers=alice).status_code == 200
    assert len(client.get(f"/api/exercises/{target}/logs", headers=alice).json()) == 0

    lines, ok = run([bw_push_up], force=True)
    assert ok and "forced" in lines[0]
    assert client.get(f"/api/exercises/{bw_push_up}", headers=alice).status_code == 404


def test_unknown_id_refused(client, signed_in):
    alice = signed_in()
    odd = custom(client, alice, "My Odd Lift")
    lines, ok = run([odd, 999999])
    assert not ok and len(lines) == 2
    assert client.get(f"/api/exercises/{odd}", headers=alice).status_code == 200
