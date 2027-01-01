"""Monthly and yearly recaps (app/recap.py). The totals and records are worked out in SQL here and
in TypeScript everywhere else, so both run data/recap_cases.json (the other half is
frontend/src/lib/recap.test.ts)."""

import json
from datetime import UTC, datetime
from pathlib import Path

import pytest
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.db import get_engine
from app.models import BodyStat, Exercise, LogEntry, LogSet, User
from app.schemas import BODY_STATS_CONSENT_VERSION

CASES = json.loads((Path(__file__).parent / "data" / "recap_cases.json").read_text("utf-8"))
NOTHING = {
    "days": 0,
    "sets": 0,
    "reps": 0,
    "volume_kg": 0,
    "cardio_seconds": 0,
    "exercises": 0,
    "records": 0,
}


def save(email, cases):
    """Puts example logs straight into an account: the API can't make a custom exercise with a
    body weight share."""
    with Session(get_engine()) as db:
        user = db.scalar(select(User).where(User.email == email))
        user.body_stats_consent_at = datetime.now(UTC)
        user.body_stats_consent_version = BODY_STATS_CONSENT_VERSION
        exercises = {
            e["name"]: Exercise(user_id=user.id, equipment="Other", **e) for e in cases["exercises"]
        }
        db.add_all(exercises.values())
        db.flush()
        for w in cases["weigh_ins"]:
            db.add(
                BodyStat(
                    user_id=user.id,
                    kind="weight",
                    value=w["value"],
                    unit=w["unit"],
                    measured_at=datetime.fromisoformat(w["at"]),
                )
            )
        for e in cases["entries"]:
            sets = [LogSet(position=i, **s) for i, s in enumerate(e.get("set_details", []), 1)]
            # A per-set entry's own columns are a summary of its sets, as the API stores them.
            quick = sets[0] if sets else None
            db.add(
                LogEntry(
                    user_id=user.id,
                    exercise_id=exercises[e["exercise"]].id,
                    performed_at=datetime.fromisoformat(e["at"]),
                    unit=e["unit"],
                    weight=quick.weight if quick else e.get("weight"),
                    reps=quick.reps if quick else e.get("reps"),
                    seconds=quick.seconds if quick else e.get("seconds"),
                    distance=quick.distance if quick else e.get("distance"),
                    sets=len(sets) if quick else e.get("sets"),
                    duration_seconds=e.get("duration"),
                    cardio_distance=e.get("cardio_distance"),
                    set_details=sets,
                )
            )
        db.commit()


def ask(client, headers, period=CASES["period"], before=CASES["before"], tz=CASES["tz"]):
    params = {
        "start": period[0],
        "end": period[1],
        "before_start": before[0],
        "before_end": before[1],
        "tz": tz,
    }
    return client.get("/api/recap", params=params, headers=headers)


@pytest.fixture
def me(client, signed_in):
    headers = signed_in()
    save("lifter@example.com", CASES)
    return headers


def by_name(body):
    return {e["exercise"]["name"]: e for e in body["exercises"]}


def test_shared_cases(client, me):
    """The same logs, the same numbers as the app's own rules give."""
    res = ask(client, me)
    assert res.status_code == 200, res.text
    body = res.json()
    found = {
        "total": body["total"],
        "before": body["before"],
        "exercises": {
            name: {"total": e["total"], "before": e["before"], "records": sorted(e["records"])}
            for name, e in by_name(body).items()
        },
    }

    def rounded(value):
        if isinstance(value, dict):
            return {k: rounded(v) for k, v in value.items()}
        return pytest.approx(value, abs=0.001) if isinstance(value, float) else value

    assert found == rounded(CASES["expected"])


def test_record_values(client, me):
    """The best of each record: kg, seconds, meters and seconds per km; an assist is the help."""
    rows = by_name(ask(client, me).json())
    near = lambda **values: pytest.approx(values, abs=0.01)  # noqa: E731
    bench = rows["Bench"]["records"]
    assert bench == near(weight=195 / 2.20462, e1rm=88.45 * 1.2, volume=88.45 * 24)
    assert rows["Pull-Up"]["records"] == near(weight=10 / 2.20462)
    assert rows["Assisted Dip"]["records"]["weight"] == 30
    assert rows["Plank"]["records"] == near(hold=75, weight=25 / 2.20462)
    assert rows["Carry"]["records"] == near(distance=45 * 0.9144, weight=70 / 2.20462)
    assert rows["Run"]["records"] == near(time=3600, farthest=8000, pace=1500 / (3.11 * 1.609344))


def test_most_used_first_and_how_far_back(client, me):
    body = ask(client, me).json()
    names = [e["exercise"]["name"] for e in body["exercises"]]
    # Three days each: Bench has sets, Run only time. Then two days, then one (most sets first).
    assert names == ["Bench", "Run", "Assisted Dip", "Pull-Up", "Carry", "Plank"]
    assert body["first_day"] == "2026-09-10"


def test_days_follow_the_time_zone(client, me):
    """11 pm on November 30 in Los Angeles is December 1 in London."""
    here = by_name(ask(client, me).json())["Bench"]
    there = by_name(ask(client, me, tz="Europe/London").json())["Bench"]
    assert (here["before"]["days"], here["before"]["sets"]) == (2, 4)
    assert (there["before"]["days"], there["before"]["sets"]) == (1, 3)
    assert there["total"]["sets"] == here["total"]["sets"] + 1


def test_weigh_ins_only_count_with_consent_to_the_current_wording(client, me):
    with Session(get_engine()) as db:
        db.execute(update(User).values(body_stats_consent_version=BODY_STATS_CONSENT_VERSION - 1))
        db.commit()
    rows = by_name(ask(client, me).json())
    # Only the 10 lb added, and nothing for an assisted machine.
    assert rows["Pull-Up"]["total"]["volume_kg"] == pytest.approx(10 / 2.20462 * 18, abs=0.01)
    assert rows["Assisted Dip"]["total"]["volume_kg"] == 0


def test_only_your_own(client, me, signed_in):
    other = signed_in("someone@example.com")
    body = ask(client, other).json()
    assert body == {"first_day": None, "total": NOTHING, "before": NOTHING, "exercises": []}


def test_empty_period_with_something_before(client, me):
    body = ask(client, me, ("2027-02-01", "2027-02-28"), ("2027-01-01", "2027-01-31")).json()
    assert body["total"] == NOTHING
    assert body["before"]["sets"] == 1
    assert [e["exercise"]["name"] for e in body["exercises"]] == ["Pull-Up"]


def test_months_add_up_to_the_year(client, me):
    """Anything that can be added up is the same by month as by year."""
    year = ask(client, me, ("2026-01-01", "2026-12-31"), ("2025-01-01", "2025-12-31")).json()
    months = []
    for m, last in ((9, 30), (10, 31), (11, 30), (12, 31)):
        period = (f"2026-{m:02}-01", f"2026-{m:02}-{last}")
        months.append(ask(client, me, period, ("2025-01-01", "2025-01-31")).json()["total"])
    for key in ("days", "sets", "reps", "volume_kg", "cardio_seconds", "records"):
        assert year["total"][key] == pytest.approx(sum(m[key] for m in months), abs=0.001), key


@pytest.mark.parametrize(
    "asked",
    [
        {"period": ("2026-12-31", "2026-12-01")},
        {"before": ("2026-11-01", "2026-12-01")},  # overlaps
        {"period": ("2026-12-01", "2027-12-31")},  # over a year
        {"tz": "Mars/Olympus_Mons"},
        {"tz": ""},
    ],
)
def test_refuses_what_it_cant_answer(client, me, asked):
    assert ask(client, me, **asked).status_code == 422


def test_needs_a_sign_in(client):
    assert ask(client, {}).status_code == 401
