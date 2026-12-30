"""The catalog split for edge caching: GET /api/catalog/{version} is the same for everyone (no
sign-in, cached for a year under a versioned URL, ETag and 304), and GET /api/exercises/mine
carries only what's per user. Together they must give the app exactly what GET /api/exercises
did."""

from datetime import UTC, datetime, timedelta, timezone

from sqlalchemy import update

from app.db import get_engine
from app.models import Exercise
from app.routers.exercises import CATALOG_FIELDS
from app.schemas import ExerciseOut


def _mine(client, h):
    res = client.get("/api/exercises/mine", headers=h)
    assert res.status_code == 200, res.text
    return res.json()


def _catalog_id(client, h, name):
    rows = client.get("/api/exercises", headers=h).json()
    return next(r["id"] for r in rows if r["name"] == name)


def test_catalog_is_public_versioned_and_immutable(client, signed_in):
    h = signed_in()
    version = _mine(client, h)["catalog"]
    assert len(version) == 16

    res = client.get(f"/api/catalog/{version}")  # no sign-in needed
    assert res.status_code == 200
    assert res.headers["cache-control"] == (
        "public, max-age=31536000, s-maxage=31536000, immutable"
    )
    assert res.headers["etag"] == f'"{version}"'
    rows = res.json()
    assert len(rows) > 700
    assert all(tuple(r) == CATALOG_FIELDS for r in rows)
    assert CATALOG_FIELDS == tuple(ExerciseOut.model_fields)
    assert not any(r["custom"] or r["retired"] for r in rows)

    # A conditional request for the same version is a 304 with no body.
    res = client.get(f"/api/catalog/{version}", headers={"If-None-Match": f'"{version}"'})
    assert res.status_code == 304 and res.content == b""
    assert res.headers["etag"] == f'"{version}"'


def test_a_catalog_change_is_a_new_url(client, signed_in):
    h = signed_in()
    before = _mine(client, h)["catalog"]
    pull_up = _catalog_id(client, h, "Pull-Up")
    with get_engine().begin() as conn:
        conn.execute(
            update(Exercise).where(Exercise.id == pull_up).values(retired_at=datetime.now(UTC))
        )
    after = _mine(client, h)["catalog"]
    assert after != before

    # The old URL sends the app on to the current one, and that redirect is never cached.
    res = client.get(f"/api/catalog/{before}", follow_redirects=False)
    assert res.status_code == 307
    assert res.headers["location"] == f"/api/catalog/{after}"
    assert res.headers["cache-control"] == "no-store"
    rows = client.get(f"/api/catalog/{after}").json()
    assert pull_up not in {r["id"] for r in rows}


def test_custom_exercises_and_counts_never_change_the_version(client, signed_in):
    h = signed_in()
    before = _mine(client, h)["catalog"]
    custom = client.post(
        "/api/exercises",
        json={"name": "Hammer Strength Row", "equipment": "Machine", "muscle_group": "Back"},
        headers=h,
    ).json()
    client.post(
        f"/api/exercises/{custom['id']}/logs",
        json={"weight": 20, "reps": 5, "sets": 1},
        headers=h,
    )
    assert _mine(client, h)["catalog"] == before


def test_mine_plus_catalog_is_what_the_old_list_sent(client, signed_in):
    h = signed_in()
    other = signed_in("other@example.com")
    pull_up = _catalog_id(client, h, "Pull-Up")
    custom = client.post(
        "/api/exercises",
        json={"name": "Hammer Strength Row", "equipment": "Machine", "muscle_group": "Back"},
        headers=h,
    ).json()
    theirs = client.post(
        "/api/exercises",
        json={"name": "Their Secret Curl", "equipment": "Dumbbell", "muscle_group": "Arms"},
        headers=other,
    ).json()
    for exercise, times, who in ((pull_up, 2, h), (custom["id"], 1, h), (pull_up, 3, other)):
        for _ in range(times):
            res = client.post(
                f"/api/exercises/{exercise}/logs",
                json={"weight": 20, "reps": 5, "sets": 1},
                headers=who,
            )
            assert res.status_code == 201, res.text

    mine = _mine(client, h)
    assert mine["logged"] == {str(pull_up): 2}  # only mine, only catalog ids
    assert [c["id"] for c in mine["custom"]] == [custom["id"]]  # not theirs
    assert mine["custom"][0]["logged"] == 1
    assert theirs["id"] not in {c["id"] for c in mine["custom"]}

    catalog = client.get(f"/api/catalog/{mine['catalog']}").json()
    merged = {r["id"]: {**r, "logged": mine["logged"].get(str(r["id"]), 0)} for r in catalog}
    merged.update({c["id"]: c for c in mine["custom"]})
    old = {r["id"]: r for r in client.get("/api/exercises", headers=h).json()}
    assert merged == old


def test_mine_needs_a_sign_in(client):
    assert client.get("/api/exercises/mine").status_code == 401


def test_days_counts_local_days_in_the_last_90(client, signed_in):
    h = signed_in()
    other = signed_in("other@example.com")
    pull_up = _catalog_id(client, h, "Pull-Up")
    squat = _catalog_id(client, h, "Back Squat")
    custom = client.post(
        "/api/exercises",
        json={"name": "Hammer Strength Row", "equipment": "Machine", "muscle_group": "Back"},
        headers=h,
    ).json()["id"]
    california = timezone(timedelta(hours=-8))
    today = datetime.now(california).replace(hour=0, minute=0, second=0, microsecond=0)

    def log(exercise, days_ago, hour, who=h):
        at = today - timedelta(days=days_ago) + timedelta(hours=hour)
        res = client.post(
            f"/api/exercises/{exercise}/logs",
            json={"weight": 20, "reps": 5, "sets": 1, "performed_at": at.isoformat()},
            headers=who,
        )
        assert res.status_code == 201, res.text

    # One evening, either side of midnight UTC (4 pm in California), then the day before.
    log(pull_up, 3, 15.5)
    log(pull_up, 3, 16.5)
    log(pull_up, 4, 12)
    log(custom, 89, 0.5)  # the first of the 90 days
    log(squat, 90, 23.5)  # the day before that
    log(squat, 1, 12, other)

    mine = client.get("/api/exercises/mine?utc_offset=-480", headers=h).json()
    assert mine["days"] == {str(pull_up): 2, str(custom): 1}
    assert mine["logged"][str(squat)] == 1  # still all-time
    # Without the offset, days are UTC's: the evening is split in two.
    assert _mine(client, h)["days"][str(pull_up)] == 3
    assert client.get("/api/exercises/mine?utc_offset=9999", headers=h).status_code == 422
