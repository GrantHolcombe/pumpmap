"""app.fedb, the free-exercise-db import, on made-up entries (the dataset isn't in the repo)."""

from app.catalog import CATALOG_DIR, read_catalog
from app.fedb import dropped, read_matches, run, tidy


def entry(name, equipment="barbell", category="strength", force="push", **more):
    return {
        "id": name.replace(" ", "_"),
        "name": name,
        "equipment": equipment,
        "category": category,
        "force": force,
        "primaryMuscles": ["quadriceps"],
        "secondaryMuscles": ["glutes", "quadriceps"],
        **more,
    }


OURS = {
    "name": "Back Squat",
    "equipment": "Barbell",
    "muscle_group": "Legs",
    "primary_muscles": "quadriceps",
    "source_id": "",
    "imported": "",
}


def test_dropped():
    assert dropped(entry("Hamstring Stretch", category="stretching")) == "stretching"
    assert dropped(entry("Yoke Walk", category="strongman")) == "strongman"
    assert dropped(entry("Calves-SMR", equipment="foam roll")) == "foam roll / SMR"
    assert dropped(entry("Quads-SMR", equipment="other")) == "foam roll / SMR"
    assert dropped(entry("Ball Crunch", equipment="exercise ball")) == "exercise ball / balance"
    assert dropped(entry("Crunch - Legs On Exercise Ball", equipment="body only"))
    assert dropped(entry("Balance Board", equipment="other"))
    assert dropped(entry("Zercher Squats")) is None


def test_tidy():
    assert tidy("Barbell Bench Press - Medium Grip", "Barbell") == "Barbell Bench Press"
    assert tidy("Hammer Curls", "Dumbbell") == "Hammer Curl"
    assert tidy("Pushups", "Bodyweight") == "Push-Up"
    assert tidy("Barbell Step Ups", "Barbell") == "Barbell Step-Up"
    assert tidy("Squats - With Bands", "Band") == "Band Squat"
    assert tidy("External Rotation with Band", "Band") == "Band External Rotation"
    assert tidy("Band Pull Apart", "Band") == "Band Pull Apart"
    assert tidy("Bent Over Two-Dumbbell Row", "Dumbbell") == "Bent-Over Two-Dumbbell Row"
    assert tidy("Barbell Squat To A Bench", "Barbell") == "Barbell Squat to a Bench"
    assert tidy("Hammer Grip Incline DB Bench Press", "Dumbbell").endswith("Dumbbell Bench Press")


def test_run_adds_matches_and_keeps():
    entries = [
        entry("Barbell Squat"),
        entry("Barbell Full Squat"),
        entry("Zercher Squats"),
        entry("Wall Sit", force="static", equipment="body only"),
        entry("Clean", category="olympic weightlifting"),
        entry("Running, Treadmill", category="cardio", equipment="machine"),
        entry("Slam", equipment="medicine ball"),
        entry("Duplicate Squat"),
        entry("Couch Stretch", category="stretching"),
    ]
    matches = {
        "Barbell_Full_Squat": "Back Squat",  # listed first: its id goes on the row
        "Barbell_Squat": "Back Squat",
        "Duplicate_Squat": None,
    }
    rows, report = run(entries, [OURS], matches)
    by_name = {r["name"]: r for r in rows}
    assert by_name["Back Squat"]["source_id"] == "Barbell_Full_Squat"
    assert by_name["Back Squat"]["imported"] == ""
    assert "Barbell Squat" not in by_name and "Duplicate Squat" not in by_name
    assert "Couch Stretch" not in by_name

    zercher = by_name["Zercher Squat"]
    assert (zercher["equipment"], zercher["muscle_group"], zercher["imported"]) == (
        "Barbell",
        "Legs",
        "yes",
    )
    assert zercher["primary_muscles"] == "quadriceps"
    assert zercher["secondary_muscles"] == "glutes"  # not also primary
    assert by_name["Wall Sit"]["measure"] == "time"
    assert by_name["Clean"]["muscle_group"] == "Full body"
    assert by_name["Running, Treadmill"]["muscle_group"] == "Cardio"
    assert by_name["Running, Treadmill"]["measure"] == ""
    assert by_name["Slam"]["equipment"] == "Medicine Ball"
    assert "  dropped    1 stretching" in report
    assert "  added      5 new" in report

    # Hand edits in the CSV win, and a second run changes nothing.
    by_name["Zercher Squat"]["name"] = "Zercher Squat (Hand Named)"
    again, report = run(entries, rows, matches)
    assert again == rows
    assert "  added      0 new" in report


def test_run_reports_near_duplicates_and_bad_matches():
    rows, report = run(
        [entry("Barbell Back Squats")],
        [OURS],
        {"Nope": "Back Squat", "Barbell_Squat": "Front Squat"},
    )
    text = "\n".join(report)
    assert "'Front Squat', which isn't in exercises.csv" in text
    assert "'Nope', which isn't in the dataset" in text
    assert "Back Squat [ours] = Barbell Back Squat [Barbell_Back_Squats]" in text


def test_real_matches_file():
    """Every match names an exercise in exercises.csv, and the first match for each of our
    exercises is the id on its row."""
    names = {r.name.lower(): r for r in read_catalog()[0]}
    first: dict[str, str] = {}
    for source, name in read_matches(CATALOG_DIR / "fedb-matches.csv").items():
        if name:
            assert name.lower() in names, name
            first.setdefault(name.lower(), source)
    for name, source in first.items():
        assert names[name].source_id == source, name
