"""Beta testers' "This animation needs review" flags, and the command Grant reviews them with."""

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from test_beta import make_beta

from app.db import get_engine
from app.demo_flags import main as flags_cli
from app.models import DemoFlag, Exercise

BODY = {"view": "threeQuarter", "build": "49b52b6"}
CLEAR = {"flagged": False, "note": None}


def catalog_id(name="Back Squat"):
    with Session(get_engine()) as db:
        return db.scalar(
            select(Exercise.id).where(Exercise.name == name, Exercise.user_id.is_(None))
        )


def url(name="Back Squat"):
    return f"/api/exercises/{catalog_id(name)}/demo-flag"


def read(client, headers, name="Back Squat"):
    """The flag as the exercise screen gets it, with the exercise."""
    res = client.get(f"/api/exercises/{catalog_id(name)}", headers=headers)
    assert res.status_code == 200
    return res.json()["demo_flag"]


def rows():
    with Session(get_engine()) as db:
        return db.scalar(select(func.count()).select_from(DemoFlag))


@pytest.fixture
def tester(signed_in):
    def sign_in(email="tester@example.com"):
        headers = signed_in(email)
        make_beta(email)
        return headers

    return sign_in


def flag(client, headers, name="Back Squat", **fields):
    res = client.put(url(name), json={**BODY, **fields}, headers=headers)
    assert res.status_code == 200, res.text
    return res.json()


def test_only_beta_testers(client, signed_in):
    h = signed_in()
    assert read(client, h) is None  # no checkbox
    assert client.put(url(), json=BODY, headers=h).status_code == 403
    assert client.delete(url(), headers=h).status_code == 403
    assert client.put(url(), json=BODY).status_code == 401
    assert rows() == 0


def test_flag_note_and_unflag(client, tester):
    h = tester()
    assert read(client, h) == CLEAR
    assert flag(client, h) == {"flagged": True, "note": None}
    noted = {"flagged": True, "note": "left wrist twists"}
    assert flag(client, h, note="  left wrist\n twists\x00 ") == noted
    # Flagging twice keeps one flag, and its note unless a new one is sent.
    assert flag(client, h, view="side") == noted
    assert read(client, h) == noted
    assert rows() == 1
    assert flag(client, h, note=" ") == {"flagged": True, "note": None}

    for _ in range(2):  # removing twice is fine
        assert client.delete(url(), headers=h).status_code == 204
    assert read(client, h) == CLEAR
    assert rows() == 0


def test_flags_are_each_persons_own(client, tester):
    alice, bob = tester("alice@example.com"), tester("bob@example.com")
    flag(client, alice, note="hips jump")
    assert read(client, bob) == CLEAR
    client.delete(url(), headers=bob)
    assert read(client, alice)["flagged"] is True


@pytest.mark.parametrize("bad", [{"note": "x" * 201}, {"view": "behind"}, {"build": "v1; drop"}])
def test_bad_values_are_refused(client, tester, bad):
    assert client.put(url(), json={**BODY, **bad}, headers=tester()).status_code == 422


def test_only_catalog_exercises(client, tester):
    h = tester()
    custom = client.post(
        "/api/exercises",
        json={"name": "Sled Push", "equipment": "Other", "muscle_group": "Legs"},
        headers=h,
    ).json()["id"]
    assert client.get(f"/api/exercises/{custom}", headers=h).json()["demo_flag"] is None
    for i in (custom, 999_999_999):
        assert client.put(f"/api/exercises/{i}/demo-flag", json=BODY, headers=h).status_code == 404


def test_the_list_is_most_flagged_first_without_names(client, tester, capsys):
    alice, bob = tester("alice@example.com"), tester("bob@example.com")
    flag(client, alice, "Bench Press")
    flag(client, alice, view="side", note="left wrist twists at the top")
    flag(client, bob)
    flag(client, bob, "Deadlift", view="back")
    assert flags_cli([]) == 0
    out = capsys.readouterr().out
    assert out.index("Back Squat: 2 people") < out.index("Bench Press: 1 person")
    assert "build 49b52b6, side view: left wrist twists at the top" in out
    assert "build 49b52b6, three-quarter view\n" in out
    assert "build 49b52b6, back view\n" in out
    assert "alice" not in out and "@" not in out


def test_resolving_clears_the_checkbox_and_it_can_be_flagged_again(client, tester, capsys):
    alice, bob = tester("alice@example.com"), tester("bob@example.com")
    flag(client, alice, note="knees cave")
    flag(client, bob)
    flag(client, bob, "Bench Press")

    assert flags_cli(["resolve", "back squat"]) == 0
    assert "resolved 2 flags" in capsys.readouterr().out
    assert read(client, alice) == CLEAR
    assert read(client, bob, "Bench Press")["flagged"] is True
    assert flags_cli(["resolve", "Back Squat"]) == 1  # nothing open any more

    # Flagged again: the old note doesn't come back with it.
    assert flag(client, alice, build="abc1234") == {"flagged": True, "note": None}
    capsys.readouterr()
    assert flags_cli([]) == 0
    out = capsys.readouterr().out
    assert "Back Squat: 1 person" in out and "abc1234" in out and "knees cave" not in out


def test_cli_with_nothing_to_show_or_bad_arguments(capsys):
    assert flags_cli([]) == 0
    assert "No open flags" in capsys.readouterr().out
    assert flags_cli(["resolve"]) == 2
    assert flags_cli(["bogus", "Back Squat"]) == 2


def test_flags_are_in_the_export_and_go_with_the_account(client, tester):
    h = tester()
    flag(client, h, note="bar drifts")
    (exported,) = client.get("/api/me/export", headers=h).json()["demo_flags"]
    assert exported.pop("flagged_at")
    assert exported == {
        "exercise": "Back Squat",
        "note": "bar drifts",
        "view": "threeQuarter",
        "app_version": "49b52b6",
        "resolved_at": None,
    }
    res = client.request("DELETE", "/api/me", json={"email": "tester@example.com"}, headers=h)
    assert res.status_code == 204
    assert rows() == 0
