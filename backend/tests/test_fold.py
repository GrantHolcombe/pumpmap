"""app.fold: folding custom exercises into the catalog exercise that covers them."""

import pytest
from sqlalchemy.orm import Session

from app.db import get_engine
from app.fold import catalog_match, fold, matches
from app.fold import main as fold_cli
from app.models import Exercise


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


def names(client, headers, routine_id):
    """A routine's exercises, with the superset each is in."""
    routine = client.get(f"/api/routines/{routine_id}", headers=headers).json()
    return [(e["name"], e["superset"], e["rounds"]) for e in routine["exercises"]]


def test_refuses_different_equipment(client, signed_in):
    # On 2026-12-16 two folds across equipment had to be undone by hand.
    alice = signed_in()
    mine = custom(client, alice, "Back Squat", equipment="Dumbbell", muscle_group="Legs")
    log(client, alice, mine)
    lines, ok = run([mine])
    assert not ok
    assert "'Back Squat' (Dumbbell) -> " in lines[0] and "'Back Squat' (Barbell)" in lines[0]
    assert "refused (equipment Dumbbell vs Barbell)" in lines[0]
    assert client.get(f"/api/exercises/{mine}", headers=alice).status_code == 200

    lines, ok = run([mine], force=True)
    assert ok and "forced: equipment Dumbbell vs Barbell" in lines[0]
    assert client.get(f"/api/exercises/{mine}", headers=alice).status_code == 404


def test_other_folds_into_any_equipment_but_nothing_folds_into_other(client, signed_in):
    alice = signed_in()
    squat = custom(client, alice, "Back Squat", muscle_group="Legs")  # saved as Other
    lines, ok = run([squat], write=False)
    assert ok and "(Other) -> " in lines[0] and "(Barbell)" in lines[0]

    with Session(get_engine()) as db:
        other = db.query(Exercise).filter_by(user_id=None, retired_at=None, equipment="Other")
        name = other.filter_by(measure="reps", body_weight_pct=None).first().name
    band = custom(client, alice, name, equipment="Band")
    lines, ok = run([band], write=False)
    assert not ok and "equipment Band vs Other" in lines[0]


def test_prefers_the_match_with_the_same_equipment():
    def exercise(id, name, equipment):
        return Exercise(id=id, name=name, equipment=equipment)

    catalog = [
        exercise(1, "Bench Press", "Barbell"),
        exercise(2, "Dumbbell Bench Press", "Dumbbell"),
    ]
    assert catalog_match(catalog, exercise(9, "Bench Press", "Dumbbell")).id == 2
    assert catalog_match(catalog, exercise(9, "Bench Press", "Barbell")).id == 1
    assert catalog_match(catalog, exercise(9, "Bench Press", "Cable")).id == 1  # then refused
    assert catalog_match(catalog, exercise(9, "Curl", "Cable")) is None


def test_a_superset_that_would_repeat_an_exercise_is_ungrouped(client, signed_in):
    alice = signed_in()
    target = catalog_id(client, alice, "Wall Ball")
    dip, plank = catalog_id(client, alice, "Dip"), catalog_id(client, alice, "Plank")
    mine = custom(client, alice, "Wall Balls")
    groups = [{"first": 1, "size": 3, "rounds": 3}, {"first": 4, "size": 2, "rounds": 4}]
    both = client.post(
        "/api/routines",
        json={
            "name": "Both",
            "exercise_ids": [target, dip, mine, mine, plank],
            "supersets": groups,
        },
        headers=alice,
    ).json()["id"]

    lines, ok = run([mine], write=False)
    assert ok and lines[1] == "  supersets ungrouped, or they'd have 'Wall Ball' twice: 1"
    assert [g for _, g, _ in names(client, alice, both)] == [1, 1, 1, 2, 2]  # dry run

    assert run([mine])[1]
    # The first is ungrouped, in order; the second has it once, so it stays.
    assert names(client, alice, both) == [
        ("Wall Ball", None, None),
        ("Dip", None, None),
        ("Wall Ball", None, None),
        ("Wall Ball", 2, 4),
        ("Plank", 2, 4),
    ]


def test_two_customs_folded_together_into_one_superset(client, signed_in):
    alice = signed_in()
    one, two = custom(client, alice, "Wall Ball"), custom(client, alice, "Wall Balls")
    routine = client.post(
        "/api/routines",
        json={
            "name": "Two",
            "exercise_ids": [one, two],
            "supersets": [{"first": 1, "size": 2, "rounds": 3}],
        },
        headers=alice,
    ).json()["id"]
    lines, ok = run([one, two, one])  # an id given twice is folded once
    assert ok and len(lines) == 3 and lines[2].endswith("twice: 1")
    assert names(client, alice, routine) == [("Wall Ball", None, None)] * 2


# ---- The command ----


def test_cli_lists_previews_applies_and_refuses(client, signed_in, capsys):
    alice = signed_in("alice@example.com")
    assert fold_cli([]) == 0
    assert capsys.readouterr().out == "No custom exercise matches a catalog one.\n"

    wall = custom(client, alice, "Wall Balls")
    squat = custom(client, alice, "Back Squat", equipment="Cable", muscle_group="Legs")
    log(client, alice, wall)

    assert fold_cli([]) == 0
    out = capsys.readouterr().out
    assert f"{wall} 'Wall Balls' (Other) -> " in out and "1 logs, 0 in routines\n" in out
    assert "differs: equipment Cable vs Barbell" in out
    assert "alice" not in out  # never whose they are

    assert fold_cli([str(wall)]) == 0
    assert "Run again with --apply" in capsys.readouterr().out
    assert client.get(f"/api/exercises/{wall}", headers=alice).status_code == 200

    # One refusal stops them all.
    assert fold_cli([str(wall), str(squat), "--apply"]) == 1
    out = capsys.readouterr().out
    assert "refused (equipment Cable vs Barbell)" in out and "Nothing changed." in out
    assert client.get(f"/api/exercises/{wall}", headers=alice).status_code == 200

    assert fold_cli([str(wall), str(squat), "--apply", "--force"]) == 0
    assert "Folded." in capsys.readouterr().out
    for gone in (wall, squat):
        assert client.get(f"/api/exercises/{gone}", headers=alice).status_code == 404


@pytest.mark.parametrize("argv", [["Wall Ball"], ["12", "--aply"], ["--apply"], ["-1"], ["--help"]])
def test_cli_bad_arguments_print_the_help(argv, capsys):
    assert fold_cli(argv) == 2
    assert "python -m app.fold" in capsys.readouterr().out
