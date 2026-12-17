"""app.suggestions: custom exercise names several people made, as catalog candidates."""

from sqlalchemy.orm import Session

from app.db import get_engine
from app.suggestions import main as suggestions_cli
from app.suggestions import suggestions


def custom(client, headers, name, **fields):
    body = {"name": name, "equipment": "Other", "muscle_group": "Full body", **fields}
    res = client.post("/api/exercises", json=body, headers=headers)
    assert res.status_code == 201
    return res.json()["id"]


def log(client, headers, exercise_id):
    body = {"weight": 20, "reps": 15, "sets": 3}
    res = client.post(f"/api/exercises/{exercise_id}/logs", json=body, headers=headers)
    assert res.status_code == 201


def run(min_people=2):
    with Session(get_engine()) as db:
        return suggestions(db, min_people)


def test_groups_spellings_across_people(client, signed_in):
    alice, bob, cara = (signed_in(f"{n}@example.com") for n in ("alice", "bob", "cara"))
    a = custom(client, alice, "Sissy Squat", equipment="Bodyweight", muscle_group="Legs")
    custom(client, bob, "sissy squats", equipment="Bodyweight", muscle_group="Legs")
    custom(client, cara, "Sissy-Squat", equipment="Other", muscle_group="Legs")
    log(client, alice, a)
    log(client, alice, a)
    custom(client, alice, "Tibialis Raise", muscle_group="Legs")
    custom(client, bob, "Tibialis Raises", muscle_group="Legs")

    found, covered = run()
    assert [(g.name, len(g.people), g.logs) for g in found] == [
        ("Sissy Squat", 3, 2),
        ("Tibialis Raise", 2, 0),
    ]
    assert found[0].equipment == {"Bodyweight": 2, "Other": 1}
    assert covered == 0
    assert [g.name for g in run(min_people=3)[0]] == ["Sissy Squat"]


def test_one_persons_names_never_show(client, signed_in):
    alice = signed_in("alice@example.com")
    custom(client, alice, "Grandma's Garden Carry")
    custom(client, alice, "grandmas garden carry ")  # same person can't vouch twice
    assert run() == ([], 0)
    # A bar below 2 isn't allowed from the command line either.
    assert suggestions_cli(["--min-people", "1"]) == 0


def test_catalog_matches_are_left_to_fold(client, signed_in, capsys):
    alice, bob = signed_in("alice@example.com"), signed_in("bob@example.com")
    custom(client, alice, "wall balls")
    custom(client, bob, "Wall Ball")
    assert run() == ([], 2)
    assert suggestions_cli([]) == 0
    out = capsys.readouterr().out
    assert "No custom exercise name" in out and "2 customs match" in out


def test_cli_output_has_no_people(client, signed_in, capsys):
    alice, bob = signed_in("alice@example.com"), signed_in("bob@example.com")
    custom(client, alice, "Copenhagen Plank", muscle_group="Core", measure="time")
    custom(client, bob, "Copenhagen Plank", muscle_group="Core", measure="time")
    assert suggestions_cli([]) == 0
    out = capsys.readouterr().out
    assert "'Copenhagen Plank': 2 people, 0 logs; Other 2; Core 2; time 2" in out
    assert "@" not in out
    assert suggestions_cli(["--min-people"]) == 2
