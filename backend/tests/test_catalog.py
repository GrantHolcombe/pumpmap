"""The catalog sync, run against copies of the CSVs in a temp folder."""

import csv

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.catalog import CatalogError, Row, name_key, read_catalog, sync
from app.db import get_engine
from app.models import Exercise
from app.schemas import MUSCLE_GROUPS, MUSCLES


def write_catalog(folder, rows, renames=(), merges=()):
    with open(folder / "exercises.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(
            ["name", "equipment", "muscle_group", "body_weight_pct", "assisted", "measure"]
            + ["primary_muscles", "secondary_muscles", "source_id", "imported"]
        )
        for r in rows:
            r = Row(*r)
            if not r.primary_muscles and r.muscle_group != "Cardio":
                r = r._replace(primary_muscles=("abdominals",))
            pct = "" if r.body_weight_pct is None else r.body_weight_pct
            measure = "" if r.measure == "reps" or r.muscle_group == "Cardio" else r.measure
            assisted = "yes" if r.assisted else ""
            muscles = ["; ".join(r.primary_muscles), "; ".join(r.secondary_muscles)]
            source = [r.source_id or "", "yes" if r.imported else ""]
            w.writerow(
                [r.name, r.equipment, r.muscle_group, pct, assisted, measure, *muscles, *source]
            )
    with open(folder / "renames.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["old_name", "new_name"])
        w.writerows(renames)
    with open(folder / "merges.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["old_name", "into_name"])
        w.writerows(merges)


@pytest.fixture
def real_rows():
    return read_catalog()[0]


def catalog_state():
    with Session(get_engine()) as db:
        rows = db.scalars(select(Exercise).where(Exercise.user_id.is_(None)))
        return {
            e.name: (e.equipment, e.muscle_group, e.retired_at is not None, e.body_weight_pct)
            for e in rows
        }


def run(folder, write=True):
    with Session(get_engine()) as db:
        return sync(db, write=write, directory=folder)


def test_real_csv_matches_database():
    with Session(get_engine()) as db:
        assert sync(db, write=False).empty()


def test_dry_run_writes_nothing(tmp_path, real_rows):
    write_catalog(tmp_path, [*real_rows, ("Tempo Squat", "Barbell", "Legs")])
    before = catalog_state()
    changes = run(tmp_path, write=False)
    assert [r.name for r in changes.add] == ["Tempo Squat"]
    assert catalog_state() == before


def test_add_update_retire_and_restore(tmp_path, real_rows):
    rows = [r for r in real_rows if r.name != "Good Morning"]
    rows = [r._replace(equipment="Barbell") if r.name == "T-Bar Row" else r for r in rows]
    write_catalog(tmp_path, [*rows, ("Tempo Squat", "Barbell", "Legs")])
    changes = run(tmp_path)
    assert [r.name for r in changes.add] == ["Tempo Squat"]
    assert [(r.name, r.equipment) for r in changes.update] == [("T-Bar Row", "Barbell")]
    assert changes.retire == ["Good Morning"]
    state = catalog_state()
    assert state["Tempo Squat"] == ("Barbell", "Legs", False, None)
    assert state["T-Bar Row"] == ("Barbell", "Back", False, None)
    assert state["Good Morning"][2] is True  # retired, not deleted

    # Putting it back restores it; running again changes nothing.
    write_catalog(tmp_path, [*real_rows, ("Tempo Squat", "Barbell", "Legs")])
    changes = run(tmp_path)
    assert changes.restore == ["Good Morning"]
    # Retiring gave up Good Morning's dataset id; restoring puts it back.
    assert [(r.name, r.equipment) for r in changes.update] == [
        ("Good Morning", "Barbell"),
        ("T-Bar Row", "Machine"),
    ]
    assert run(tmp_path).empty()


def test_retired_exercise_keeps_history(tmp_path, real_rows, client, signed_in):
    headers = signed_in()
    good_morning = next(
        e
        for e in client.get("/api/exercises", headers=headers).json()
        if e["name"] == "Good Morning"
    )
    log = {"weight": 95, "reps": 10, "sets": 3}
    client.post(f"/api/exercises/{good_morning['id']}/logs", json=log, headers=headers)

    write_catalog(tmp_path, [r for r in real_rows if r.name != "Good Morning"])
    run(tmp_path)

    listed = [e["name"] for e in client.get("/api/exercises", headers=headers).json()]
    assert "Good Morning" not in listed
    opened = client.get(f"/api/exercises/{good_morning['id']}", headers=headers).json()
    assert opened["retired"] is True
    assert len(client.get(f"/api/exercises/{good_morning['id']}/logs", headers=headers).json()) == 1
    recent = client.get("/api/exercises/recent", headers=headers).json()
    assert recent[0]["exercise"]["name"] == "Good Morning"


def test_rename_keeps_history(tmp_path, real_rows, client, signed_in):
    headers = signed_in()
    dip = next(
        e for e in client.get("/api/exercises", headers=headers).json() if e["name"] == "Dip"
    )
    client.post(
        f"/api/exercises/{dip['id']}/logs",
        json={"weight": 0, "reps": 12, "sets": 3},
        headers=headers,
    )

    rows = [r._replace(name="Parallel Bar Dip") if r.name == "Dip" else r for r in real_rows]
    write_catalog(tmp_path, rows, renames=[("Dip", "Parallel Bar Dip")])
    changes = run(tmp_path)
    assert changes.rename == [("Dip", "Parallel Bar Dip")]
    assert changes.add == [] and changes.retire == []

    renamed = client.get(f"/api/exercises/{dip['id']}", headers=headers).json()
    assert renamed["name"] == "Parallel Bar Dip"
    assert len(client.get(f"/api/exercises/{dip['id']}/logs", headers=headers).json()) == 1
    assert run(tmp_path).empty()  # the rename line is harmless once applied


def exercise_id(client, headers, name):
    return next(
        e["id"] for e in client.get("/api/exercises", headers=headers).json() if e["name"] == name
    )


def log(client, headers, exercise_id, weight=10, reps=10):
    body = {"weight": weight, "reps": reps, "sets": 3}
    res = client.post(f"/api/exercises/{exercise_id}/logs", json=body, headers=headers)
    assert res.status_code == 201


def test_merge_moves_everyones_history(tmp_path, real_rows, client, signed_in):
    alice = signed_in("alice@example.com")
    bob = signed_in("bob@example.com")
    extra = exercise_id(client, alice, "One-Arm Medicine Ball Slam")
    kept = exercise_id(client, alice, "Medicine Ball Slam")
    log(client, alice, extra, weight=8)
    log(client, alice, kept, weight=10)
    log(client, bob, extra, weight=12)
    routine = client.post(
        "/api/routines", json={"name": "Slams", "exercise_ids": [extra]}, headers=bob
    ).json()

    rows = [r for r in real_rows if r.name != "One-Arm Medicine Ball Slam"]
    write_catalog(tmp_path, rows, merges=[("One-Arm Medicine Ball Slam", "Medicine Ball Slam")])
    changes = run(tmp_path, write=False)
    assert changes.lines()[0] == (
        "> merge    One-Arm Medicine Ball Slam -> Medicine Ball Slam (2 logs, 1 in routines)"
    )
    assert changes.retire == ["One-Arm Medicine Ball Slam"]
    assert len(client.get(f"/api/exercises/{extra}/logs", headers=alice).json()) == 1  # dry run

    run(tmp_path)
    mine = client.get(f"/api/exercises/{kept}/logs", headers=alice).json()
    assert sorted(e["weight"] for e in mine) == [8, 10]
    assert [e["weight"] for e in client.get(f"/api/exercises/{kept}/logs", headers=bob).json()] == [
        12
    ]
    opened = client.get(f"/api/routines/{routine['id']}", headers=bob).json()
    assert [e["id"] for e in opened["exercises"]] == [kept]
    assert catalog_state()["One-Arm Medicine Ball Slam"][2]  # retired, not deleted
    assert client.get(f"/api/exercises/{extra}/logs", headers=alice).json() == []

    assert run(tmp_path).empty()  # harmless once applied
    log(client, alice, extra, weight=9)  # an old screen logs against the retired one
    assert [m.logs for m in run(tmp_path).merge] == [1]
    assert client.get(f"/api/exercises/{extra}/logs", headers=alice).json() == []


def test_merge_ungroups_a_superset_that_had_both(tmp_path, real_rows, client, signed_in):
    alice = signed_in()
    extra = exercise_id(client, alice, "One-Arm Medicine Ball Slam")
    kept = exercise_id(client, alice, "Medicine Ball Slam")
    body = {
        "name": "Slams",
        "exercise_ids": [extra, kept],
        "supersets": [{"first": 1, "size": 2, "rounds": 3}],
    }
    routine = client.post("/api/routines", json=body, headers=alice).json()["id"]
    rows = [r for r in real_rows if r.name != "One-Arm Medicine Ball Slam"]
    write_catalog(tmp_path, rows, merges=[("One-Arm Medicine Ball Slam", "Medicine Ball Slam")])
    run(tmp_path)
    opened = client.get(f"/api/routines/{routine}", headers=alice).json()["exercises"]
    assert [(e["id"], e["superset"], e["rounds"]) for e in opened] == [(kept, None, None)] * 2


@pytest.mark.parametrize(
    "old, into, message",
    [
        ("Bench Dip", "Dip", "body weight"),
        ("Plank", "Bench Dip", "measure time vs reps"),
        ("Wall Ball", "Back Squat", "equipment Medicine Ball vs Barbell"),
    ],
)
def test_merge_refused_when_numbers_would_change_meaning(tmp_path, real_rows, old, into, message):
    write_catalog(tmp_path, [r for r in real_rows if r.name != old], merges=[(old, into)])
    before = catalog_state()
    with pytest.raises(CatalogError, match=message):
        run(tmp_path)
    assert catalog_state() == before  # not even retired


@pytest.mark.parametrize(
    "keep_old, merges, message",
    [
        (False, [("Plank", "Plonk")], "isn't in exercises.csv"),
        (True, [("Plank", "Side Plank")], "still in exercises.csv"),
        (False, [("Plank", "plank")], "into itself"),
        (False, [("Plank", "Side Plank"), ("Plank", "Dip")], "merged twice"),
    ],
)
def test_bad_merges_csv(tmp_path, real_rows, keep_old, merges, message):
    rows = [r for r in real_rows if keep_old or r.name != "Plank"]
    write_catalog(tmp_path, rows, merges=merges)
    with pytest.raises(CatalogError, match=message):
        run(tmp_path, write=False)


def test_merge_of_an_unknown_exercise_is_skipped(tmp_path, real_rows):
    write_catalog(tmp_path, real_rows, merges=[("Never Existed", "Plank")])
    changes = run(tmp_path, write=False)
    assert changes.skipped == ["merge Never Existed -> Plank: Never Existed isn't in the catalog"]
    assert changes.empty()


def test_custom_exercises_untouched(tmp_path, real_rows, client, signed_in):
    headers = signed_in()
    client.post(
        "/api/exercises",
        json={"name": "My Lift", "equipment": "Other", "muscle_group": "Other"},
        headers=headers,
    )
    write_catalog(tmp_path, real_rows)
    assert run(tmp_path).empty()
    assert "My Lift" in [e["name"] for e in client.get("/api/exercises", headers=headers).json()]


@pytest.mark.parametrize(
    "rows, message",
    [
        ([("Squat", "Spaceship", "Legs")], "equipment"),
        ([("Squat", "Barbell", "Elbows")], "muscle_group"),
        ([("Squat", "Barbell", "Legs"), ("squat", "Barbell", "Legs")], "listed twice"),
        ([("", "Barbell", "Legs")], "name"),
        ([("Pull-Up", "Bodyweight", "Back", 0)], "body_weight_pct"),
        ([("Pull-Up", "Bodyweight", "Back", 101)], "body_weight_pct"),
        ([("Assisted Dip", "Machine", "Chest", None, True)], "needs body_weight_pct"),
        (
            [("Bench Press", "Barbell", "Chest"), ("Barbell Bench Press", "Barbell", "Chest")],
            "near-duplicate of 'Bench Press'",
        ),
        (
            [("Hammer Curl", "Dumbbell", "Arms"), ("Hammer Curls", "Dumbbell", "Arms")],
            "near-duplicate",
        ),
        ([("Squat", "Barbell", "Legs", None, False, "reps", (), (), "a b")], "isn't a dataset id"),
        (
            [
                ("Squat", "Barbell", "Legs", None, False, "reps", (), (), "Squat"),
                ("Lunge", "Barbell", "Legs", None, False, "reps", (), (), "Squat"),
            ],
            "used twice",
        ),
        ([("Squat", "Barbell", "Legs", None, False, "reps", (), (), None, True)], "source_id"),
    ],
)
def test_bad_csv_rejected(tmp_path, rows, message):
    write_catalog(tmp_path, rows)
    with pytest.raises(CatalogError, match=message):
        read_catalog(tmp_path)


def test_real_csv_body_weight_rows(real_rows):
    by_name = {r.name: r for r in real_rows}
    assert by_name["Pull-Up"].body_weight_pct == 100
    assert by_name["Push-Up"].body_weight_pct == 64
    assert by_name["Assisted Pull-Up"].assisted is True
    assert by_name["Back Squat"].body_weight_pct is None
    assert by_name["Sit-Up"].body_weight_pct is None


def test_body_weight_columns_sync_and_reach_the_api(tmp_path, real_rows, client, signed_in):
    rows = [r._replace(body_weight_pct=70) if r.name == "Push-Up" else r for r in real_rows]
    write_catalog(tmp_path, rows)
    changes = run(tmp_path)
    assert [(r.name, r.body_weight_pct) for r in changes.update] == [("Push-Up", 70)]
    assert "70% body weight" in changes.lines()[0]
    assert catalog_state()["Push-Up"][3] == 70

    listed = {e["name"]: e for e in client.get("/api/exercises", headers=signed_in()).json()}
    assert listed["Push-Up"]["body_weight_pct"] == 70
    assert listed["Assisted Pull-Up"]["assisted"] is True
    assert listed["Back Squat"]["body_weight_pct"] is None
    assert listed["Back Squat"]["assisted"] is False


def test_measure_column(tmp_path):
    def read(line):
        (tmp_path / "exercises.csv").write_text(
            "name,equipment,muscle_group,body_weight_pct,assisted,measure,primary_muscles\n"
            + line
            + "\n",
            encoding="utf-8",
        )
        return read_catalog(tmp_path)[0][0]

    assert read("Plank,Bodyweight,Core,,,time,abdominals").measure == "time"
    assert read("Farmer's Carry,Dumbbell,Full body,,,distance,forearms").measure == "distance"
    assert read("Bench Press,Barbell,Chest,,,,chest").measure == "reps"
    assert read("Treadmill,Machine,Cardio,,,").measure == "time"
    for bad in (
        "Plank,Bodyweight,Core,,,laps",
        "Plank,Bodyweight,Core,,,reps",
        "Treadmill,Machine,Cardio,,,distance",
        "Dead Hang,Bodyweight,Back,100,,time",
    ):
        with pytest.raises(CatalogError):
            read(bad)


# Which muscles count as inside each muscle group, for the check below. Full body, Cardio and
# Other take any; neck belongs to none of the others.
GROUP_MUSCLES = {
    "Chest": {"chest"},
    "Back": {"lats", "middle back", "lower back", "traps"},
    "Legs": {"quadriceps", "hamstrings", "glutes", "calves", "abductors", "adductors"},
    "Shoulders": {"shoulders"},
    "Arms": {"biceps", "triceps", "forearms"},
    "Core": {"abdominals"},
}


def test_group_muscles_cover_the_lists():
    assert set(GROUP_MUSCLES) < set(MUSCLE_GROUPS)
    assert set().union(*GROUP_MUSCLES.values()) == set(MUSCLES) - {"neck"}


def test_real_csv_muscles(real_rows):
    """Every catalog exercise has its muscles, and a primary inside its muscle group, so the body
    map (still drawn from muscle_group) and the muscles agree."""
    for r in real_rows:
        assert r.primary_muscles, r.name
        group = GROUP_MUSCLES.get(r.muscle_group)
        if group is not None:
            assert group & set(r.primary_muscles), f"{r.name}: no primary in {r.muscle_group}"
    by_name = {r.name: r for r in real_rows}
    assert by_name["Bench Press"].primary_muscles == ("chest",)
    assert by_name["Bench Press"].secondary_muscles == ("shoulders", "triceps")
    assert by_name["Lateral Raise"].secondary_muscles == ()


def test_muscle_columns_checked(tmp_path):
    def read(muscles):
        (tmp_path / "exercises.csv").write_text(
            "name,equipment,muscle_group,body_weight_pct,assisted,measure,"
            "primary_muscles,secondary_muscles\n" + muscles + "\n",
            encoding="utf-8",
        )
        return read_catalog(tmp_path)[0][0]

    row = read("Bench Press,Barbell,Chest,,,,Chest,shoulders;  triceps ")
    assert (row.primary_muscles, row.secondary_muscles) == (("chest",), ("shoulders", "triceps"))
    assert read("Treadmill,Machine,Cardio,,,,,").primary_muscles == ()  # cardio may have none
    for bad, message in [
        ("Bench Press,Barbell,Chest,,,,,triceps", "at least one primary"),
        ("Bench Press,Barbell,Chest,,,,pecs,", "isn't one of"),
        ("Bench Press,Barbell,Chest,,,,front delts,", "isn't one of"),
        ("Bench Press,Barbell,Chest,,,,chest;chest,", "twice"),
        ("Bench Press,Barbell,Chest,,,,chest,chest", "primary and secondary"),
    ]:
        with pytest.raises(CatalogError, match=message):
            read(bad)


def test_muscles_sync_and_reach_the_api(tmp_path, real_rows, client, signed_in):
    rows = [
        r._replace(secondary_muscles=("shoulders",)) if r.name == "Bench Press" else r
        for r in real_rows
    ]
    write_catalog(tmp_path, rows)
    changes = run(tmp_path)
    assert [r.name for r in changes.update] == ["Bench Press"]
    assert "chest (+ shoulders)" in changes.lines()[0]
    assert run(tmp_path).empty()

    listed = {e["name"]: e for e in client.get("/api/exercises", headers=signed_in()).json()}
    assert listed["Bench Press"]["primary_muscles"] == ["chest"]
    assert listed["Bench Press"]["secondary_muscles"] == ["shoulders"]
    assert listed["Back Squat"]["primary_muscles"] == ["quadriceps"]


def test_database_refuses_bad_muscles():
    from sqlalchemy.exc import IntegrityError

    with Session(get_engine()) as db:
        for primary, secondary in [(["pecs"], []), (["chest"], ["chest"])]:
            db.add(
                Exercise(
                    name="Bad",
                    equipment="Other",
                    muscle_group="Other",
                    primary_muscles=primary,
                    secondary_muscles=secondary,
                )
            )
            with pytest.raises(IntegrityError):
                db.flush()
            db.rollback()


def test_name_key():
    assert name_key("Barbell Bench Press - Medium Grip", "Barbell") == name_key(
        "Bench Press", "Barbell"
    )
    assert name_key("Pushups", "Bodyweight") == name_key("Push-Up", "Bodyweight")
    assert name_key("Dumbbell Flyes", "Dumbbell") == name_key("Dumbbell Fly", "Dumbbell")
    assert name_key("Front Squat (Clean Grip)", "Barbell") == name_key("Front Squat", "Barbell")
    # A leading grip or a hyphenated word is a different lift, not a suffix to drop.
    assert name_key("Close-Grip Bench Press", "Barbell") != name_key("Bench Press", "Barbell")
    assert name_key("Incline Push-Up Close-Grip") != name_key("Incline Push-Up Reverse Grip")
    # The equipment word only goes when it is the row's equipment.
    assert name_key("Dumbbell Row", "Barbell") != name_key("Row", "Barbell")
    assert name_key("Press") == "press" and name_key("Triceps Pushdown") == "tricepspushdown"


def test_same_name_key_on_other_equipment_is_fine(tmp_path):
    write_catalog(
        tmp_path,
        [("Goblet Squat", "Dumbbell", "Legs"), ("Kettlebell Goblet Squat", "Kettlebell", "Legs")],
    )
    assert len(read_catalog(tmp_path)[0]) == 2


def test_source_and_imported_sync(tmp_path, real_rows, client, signed_in):
    tempo = ("Tempo Squat", "Barbell", "Legs", None, False, "reps", ("quadriceps",), ())
    write_catalog(tmp_path, [*real_rows, (*tempo, "Tempo_Squat", True)])
    changes = run(tmp_path)
    assert [r.name for r in changes.add] == ["Tempo Squat"] and not changes.update
    with Session(get_engine()) as db:
        row = db.scalar(select(Exercise).where(Exercise.name == "Tempo Squat"))
        assert (row.source_id, row.imported) == ("Tempo_Squat", True)
    listed = {e["name"]: e for e in client.get("/api/exercises", headers=signed_in()).json()}
    assert listed["Tempo Squat"]["imported"] is True
    assert listed["Bench Press"]["imported"] is False

    # Retiring it frees its dataset id for another row in the same sync.
    write_catalog(tmp_path, [*real_rows, ("Tempo Box Squat", *tempo[1:], "Tempo_Squat", True)])
    changes = run(tmp_path)
    assert changes.retire == ["Tempo Squat"] and [r.name for r in changes.add] == [
        "Tempo Box Squat"
    ]
    assert run(tmp_path).empty()


def test_real_csv_import(real_rows):
    """The free-exercise-db import: our 98 plus Wall Ball first, dataset ids where they match,
    and the imported rows marked."""
    by_name = {r.name: r for r in real_rows}
    ours = [r for r in real_rows if not r.imported]
    assert len(ours) == 99 and len(real_rows) > 700
    assert all(r.source_id for r in real_rows if r.imported)
    assert by_name["Bench Press"].source_id == "Barbell_Bench_Press_-_Medium_Grip"
    assert by_name["Back Squat"].source_id == "Barbell_Squat"
    assert by_name["Wall Ball"].equipment == "Medicine Ball" and not by_name["Wall Ball"].imported
    assert by_name["Zottman Curl"].imported
    # Holds the hand review set.
    assert by_name["Isometric Chest Squeeze"].measure == "time"
    assert by_name["Wide Push-Up"].body_weight_pct == 64
