"""catalog/steps.json (how to do each exercise) and GET /api/exercises/{id} sending it."""

import json

import pytest
from sqlalchemy.orm import Session

from app.catalog import CATALOG_DIR, CatalogError, Row, read_catalog, sync
from app.db import get_engine
from app.fedb import clean_steps, fill_steps
from app.steps import check_steps, read_steps


def row(name, imported=False):
    return Row(name, "Barbell", "Legs", None, False, "reps", ("quadriceps",), (), None, imported)


def test_real_steps_file_passes_and_covers_every_exercise():
    rows, _ = read_catalog()
    steps = read_steps()
    check_steps(steps, rows)
    # Our own all have steps (checked above); today every imported one does too.
    assert {r.name for r in rows} == set(steps)


@pytest.mark.parametrize(
    "steps, message",
    [
        ({"Back Squat": ["Squat."], "Old Name": ["x"]}, "isn't in exercises.csv"),
        ({"Back Squat": []}, "list of 1-30 steps"),
        ({"Back Squat": "Squat."}, "list of 1-30 steps"),
        ({"Back Squat": ["  Squat."]}, "without extra spaces"),
        ({"Back Squat": [""]}, "without extra spaces"),
        ({"Back Squat": ["x" * 1001]}, "over 1000 characters"),
        ({}, "our own exercises need steps: Back Squat"),
    ],
)
def test_check_steps_refuses(steps, message):
    with pytest.raises(CatalogError, match=message):
        check_steps(steps, [row("Back Squat"), row("Zercher Squat", imported=True)])


def test_imported_exercises_may_go_without_steps():
    check_steps({"Back Squat": ["Squat."]}, [row("Back Squat"), row("Zercher", imported=True)])


def test_sync_refuses_a_bad_steps_file(tmp_path):
    for name in ("exercises.csv", "renames.csv", "merges.csv"):
        (tmp_path / name).write_bytes((CATALOG_DIR / name).read_bytes())
    (tmp_path / "steps.json").write_text(json.dumps({"Not An Exercise": ["x"]}))
    with Session(get_engine()) as db, pytest.raises(CatalogError, match="Not An Exercise"):
        sync(db, write=False, directory=tmp_path)


def test_clean_steps_drops_only_the_empty_closing_line():
    assert clean_steps(
        [
            "Stand  tall. ",
            "Repeat for the recommended amount of repetitions.",
            "Repeat for the recommended amount of repetitions and then switch arms.",
            "",
        ]
    ) == ["Stand tall.", "Repeat for the recommended amount of repetitions and then switch arms."]


def test_fill_steps_keeps_hand_edits_and_drops_stale_keys():
    entries = [
        {"id": "Zercher_Squat", "instructions": ["Hold the bar in your elbows.", "Squat."]},
        {"id": "Edited", "instructions": ["Dataset text."]},
        {"id": "Empty", "instructions": []},
    ]
    rows = [
        {"name": "Back Squat", "source_id": "Barbell_Squat", "imported": ""},
        {"name": "Zercher Squat", "source_id": "Zercher_Squat", "imported": "yes"},
        {"name": "Edited Lift", "source_id": "Edited", "imported": "yes"},
        {"name": "Empty Lift", "source_id": "Empty", "imported": "yes"},
    ]
    existing = {"Back Squat": ["Ours."], "Edited Lift": ["Hand edit."], "Gone": ["x"]}
    steps, added = fill_steps(entries, rows, existing)
    assert steps == {
        "Back Squat": ["Ours."],  # our own never come from the dataset
        "Zercher Squat": ["Hold the bar in your elbows.", "Squat."],
        "Edited Lift": ["Hand edit."],
    }
    assert added == 1
    assert list(steps) == ["Back Squat", "Zercher Squat", "Edited Lift"]  # exercises.csv order


def catalog_id(client, headers, name):
    return next(
        e["id"] for e in client.get("/api/exercises", headers=headers).json() if e["name"] == name
    )


def test_exercise_route_sends_steps(client, signed_in):
    alice = signed_in("alice@example.com")
    squat = client.get(f"/api/exercises/{catalog_id(client, alice, 'Back Squat')}", headers=alice)
    assert squat.status_code == 200
    assert squat.json()["steps"] == read_steps()["Back Squat"]

    custom = client.post(
        "/api/exercises",
        json={"name": "Back Squat Pause", "equipment": "Barbell", "muscle_group": "Legs"},
        headers=alice,
    ).json()
    assert client.get(f"/api/exercises/{custom['id']}", headers=alice).json()["steps"] == []


def test_catalog_payload_has_no_steps(client, signed_in):
    alice = signed_in("alice@example.com")
    version = client.get("/api/exercises/mine", headers=alice).json()["catalog"]
    catalog = client.get(f"/api/catalog/{version}").json()
    assert "steps" not in catalog[0]
