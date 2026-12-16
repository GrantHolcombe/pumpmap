"""GET /api/exercises builds its rows in one pass, without a Pydantic model per row.

The rows must still be exactly what ExerciseListOut would give: the same fields in the same
order, with the same values, for catalog, imported, body-weight, custom and retired rows. The
expected rows here come from the ORM objects through the models, as the route used to build them.
"""

from datetime import UTC, datetime

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.db import get_engine
from app.models import Exercise, LogEntry
from app.routers.exercises import LIST_FIELDS
from app.schemas import ExerciseListOut, ExerciseOut


def _expected():
    """Each exercise as the old route built it, with the one signed-in user's log counts."""
    with Session(get_engine()) as db:
        user_id = db.scalar(select(func.min(LogEntry.user_id)))
        counts = dict(
            db.execute(
                select(LogEntry.exercise_id, func.count())
                .where(LogEntry.user_id == user_id)
                .group_by(LogEntry.exercise_id)
            ).all()
        )
        return {
            e.id: ExerciseListOut(
                **ExerciseOut.model_validate(e).model_dump(), logged=counts.get(e.id, 0)
            ).model_dump(mode="json")
            for e in db.scalars(select(Exercise))
        }


def test_rows_match_the_model_field_for_field(client, signed_in):
    h = signed_in()
    rows = client.get("/api/exercises", headers=h).json()
    by_name = {e["name"]: e["id"] for e in rows}

    custom = client.post(
        "/api/exercises",
        json={"name": "Hammer Strength Row", "equipment": "Machine", "muscle_group": "Back"},
        headers=h,
    ).json()
    retired = client.post(
        "/api/exercises",
        json={"name": "Old Custom Curl", "equipment": "Dumbbell", "muscle_group": "Arms"},
        headers=h,
    ).json()
    with get_engine().begin() as conn:
        conn.execute(
            update(Exercise)
            .where(Exercise.id == retired["id"])
            .values(retired_at=datetime.now(UTC))
        )
    for exercise, times in ((by_name["Pull-Up"], 2), (by_name["Back Squat"], 1), (custom["id"], 1)):
        for _ in range(times):
            res = client.post(
                f"/api/exercises/{exercise}/logs",
                json={"weight": 20, "reps": 5, "sets": 1},
                headers=h,
            )
            assert res.status_code == 201, res.text

    res = client.get("/api/exercises", headers=h)
    assert res.headers["content-type"] == "application/json"
    rows = res.json()
    expected = _expected()

    assert LIST_FIELDS == tuple(ExerciseListOut.model_fields)
    for row in rows:
        assert tuple(row) == LIST_FIELDS, row["name"]
        assert row == expected[row["id"]], row["name"]

    got = {r["id"]: r for r in rows}
    # Every kind of row is covered: logged, body weight, muscles, imported, custom, retired.
    assert got[by_name["Pull-Up"]]["logged"] == 2
    assert got[by_name["Pull-Up"]]["body_weight_pct"] == 100
    assert got[by_name["Back Squat"]]["primary_muscles"]
    assert any(r["imported"] for r in rows) and any(r["secondary_muscles"] for r in rows)
    assert got[custom["id"]]["custom"] is True and got[custom["id"]]["logged"] == 1
    assert got[retired["id"]]["retired"] is True


def test_openapi_still_documents_the_row_model(client):
    spec = client.get("/openapi.json").json()
    ok = spec["paths"]["/api/exercises"]["get"]["responses"]["200"]["content"]["application/json"]
    assert ok["schema"] == {
        "type": "array",
        "items": {"$ref": "#/components/schemas/ExerciseListOut"},
        "title": "Response List Exercises Api Exercises Get",
    }
