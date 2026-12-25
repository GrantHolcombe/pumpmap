""" "Request a demo" on exercises without one, and the command Grant reads the requests with."""

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.catalog import move_rows
from app.db import get_engine
from app.demo_requests import main as requests_cli
from app.models import DemoRequest, Exercise


def url(name="Jump Rope"):
    with Session(get_engine()) as db:
        found = db.scalar(
            select(Exercise.id).where(Exercise.name == name, Exercise.user_id.is_(None))
        )
    return f"/api/exercises/{found}"


def asked(client, headers, name="Jump Rope"):
    """Whether they've asked, as the exercise screen gets it with the exercise."""
    return client.get(url(name), headers=headers).json()["demo_requested"]


def ask(client, headers, name="Jump Rope"):
    return client.put(f"{url(name)}/demo-request", headers=headers).status_code


def rows():
    with Session(get_engine()) as db:
        return db.scalar(select(func.count()).select_from(DemoRequest))


def test_asking_once_or_twice_keeps_one_request(client, signed_in):
    h = signed_in()
    assert asked(client, h) is False
    assert ask(client, h) == 204
    assert asked(client, h) is True
    assert ask(client, h) == 204
    assert rows() == 1


def test_requests_are_each_persons_own(client, signed_in):
    alice, bob = signed_in("alice@example.com"), signed_in("bob@example.com")
    ask(client, alice)
    assert asked(client, bob) is False
    assert asked(client, alice, "Swimming (Freestyle)") is False


def test_only_signed_in_and_only_catalog_exercises(client, signed_in):
    assert client.put(f"{url()}/demo-request").status_code == 401
    h = signed_in()
    custom = client.post(
        "/api/exercises",
        json={"name": "Sled Push", "equipment": "Other", "muscle_group": "Legs"},
        headers=h,
    ).json()["id"]
    assert client.get(f"/api/exercises/{custom}", headers=h).json()["demo_requested"] is None
    for i in (custom, 999_999_999):
        assert client.put(f"/api/exercises/{i}/demo-request", headers=h).status_code == 404
    assert rows() == 0


def test_the_list_is_most_asked_first_without_names(client, signed_in, capsys):
    alice, bob = signed_in("alice@example.com"), signed_in("bob@example.com")
    ask(client, alice, "Aqua Jogging")
    ask(client, alice)
    ask(client, bob)
    assert requests_cli([]) == 0
    out = capsys.readouterr().out
    assert out.index("Jump Rope: 2 people, last asked 20") < out.index("Aqua Jogging: 1 person,")
    assert "alice" not in out and "@" not in out


def test_clearing_deletes_only_that_exercises_requests(client, signed_in, capsys):
    alice, bob = signed_in("alice@example.com"), signed_in("bob@example.com")
    ask(client, alice)
    ask(client, bob)
    ask(client, bob, "Aqua Jogging")
    assert requests_cli(["clear", "jump rope"]) == 0
    assert "cleared 2 requests" in capsys.readouterr().out
    assert asked(client, alice) is False
    assert asked(client, bob, "Aqua Jogging") is True
    assert requests_cli(["clear", "Jump Rope"]) == 1  # nothing left


@pytest.mark.parametrize("argv", [["clear"], ["bogus", "Jump Rope"]])
def test_bad_arguments_print_the_help(argv, capsys):
    assert requests_cli(argv) == 2
    assert "python -m app.demo_requests" in capsys.readouterr().out


def test_nothing_requested(capsys):
    assert requests_cli([]) == 0
    assert "No demo requests" in capsys.readouterr().out


def test_requests_are_in_the_export_and_go_with_the_account(client, signed_in):
    h = signed_in("asker@example.com")
    ask(client, h)
    (exported,) = client.get("/api/me/export", headers=h).json()["demo_requests"]
    assert exported.pop("requested_at")
    assert exported == {"exercise": "Jump Rope"}
    res = client.request("DELETE", "/api/me", json={"email": "asker@example.com"}, headers=h)
    assert res.status_code == 204
    assert rows() == 0


def test_requests_follow_a_merged_exercise(client, signed_in):
    alice, bob = signed_in("alice@example.com"), signed_in("bob@example.com")
    ask(client, alice)
    ask(client, alice, "Aqua Jogging")
    ask(client, bob)
    with Session(get_engine()) as db:
        source, target = (
            db.scalar(select(Exercise).where(Exercise.name == n, Exercise.user_id.is_(None)))
            for n in ("Jump Rope", "Aqua Jogging")
        )
        move_rows(db, source, target)
        db.commit()
    for person in (alice, bob):
        assert asked(client, person, "Aqua Jogging") is True
        assert asked(client, person) is False
    assert rows() == 2
