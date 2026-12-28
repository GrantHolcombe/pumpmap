"""Your data: the export (a copy of everything) and deleting the account."""

import pytest
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app import auth
from app.config import get_settings
from app.db import get_engine
from app.models import EmailLoginCode, Exercise, LogEntry, Routine, User, Workout


def ex_id(client, headers, name):
    rows = client.get("/api/exercises", headers=headers).json()
    return next(e["id"] for e in rows if e["name"] == name)


def log(client, headers, exercise, body):
    res = client.post(f"/api/exercises/{exercise}/logs", json=body, headers=headers)
    assert res.status_code == 201, res.text
    return res.json()


def count(model, **where) -> int:
    with Session(get_engine()) as db:
        query = select(func.count()).select_from(model)
        for column, value in where.items():
            query = query.where(getattr(model, column) == value)
        return db.scalar(query)


def set_user(email="lifter@example.com", **values):
    sets = ", ".join(f"{k} = :{k}" for k in values)
    with get_engine().begin() as conn:
        conn.execute(
            text(f"UPDATE app_user SET {sets} WHERE email = :email"), {**values, "email": email}
        )


def delete(client, headers, email="lifter@example.com"):
    return client.request("DELETE", "/api/me", json={"email": email}, headers=headers)


@pytest.fixture
def lifter(client, signed_in):
    """A signed-in account with a bit of everything: quick, per-set and cardio entries, a
    custom exercise, a routine and a run of it."""
    h = signed_in()
    bench, squat = ex_id(client, h, "Bench Press"), ex_id(client, h, "Back Squat")
    treadmill = ex_id(client, h, "Treadmill")
    custom = client.post(
        "/api/exercises",
        json={"name": "Sled Push", "equipment": "Other", "muscle_group": "Legs"},
        headers=h,
    ).json()
    routine = client.post(
        "/api/routines", json={"name": "Day 1", "exercise_ids": [squat, custom["id"]]}, headers=h
    ).json()
    run = client.post("/api/workouts", json={"routine_id": routine["id"]}, headers=h).json()
    log(client, h, bench, {"weight": 135, "reps": 8, "sets": 3, "workout_id": run["id"]})
    log(
        client,
        h,
        squat,
        {
            "set_details": [
                {"weight": 135, "reps": 5, "kind": "warmup"},
                {"weight": 205, "reps": 3, "rpe": 8.5, "note": "belt"},
            ],
            "workout_id": run["id"],
        },
    )
    log(client, h, treadmill, {"duration_seconds": 1200})
    log(client, h, custom["id"], {"weight": 90, "reps": 20, "sets": 1, "unit": "kg"})
    return h


def test_export_has_everything_in_order(client, lifter):
    res = client.get("/api/me/export", headers=lifter)
    assert res.status_code == 200
    data = res.json()

    assert data["account"]["email"] == "lifter@example.com"
    assert data["account"]["body_shape"] == "shoulders"
    assert data["account"]["bar"] == "standard"
    assert data["custom_exercises"] == [
        {
            "name": "Sled Push",
            "equipment": "Other",
            "muscle_group": "Legs",
            "primary_muscles": [],
            "secondary_muscles": [],
            "measure": "reps",
            "imported_from": None,
        }
    ]
    assert data["routines"] == [
        {
            "name": "Day 1",
            "exercises": ["Back Squat", "Sled Push"],
            "supersets": [],
            "from_shared_link": False,
            "shared_links": [],
        }
    ]

    entries = data["entries"]
    assert [e["exercise"] for e in entries] == [
        "Bench Press",
        "Back Squat",
        "Treadmill",
        "Sled Push",
    ]
    quick, per_set, cardio, custom = entries
    assert (quick["weight"], quick["reps"], quick["sets"], quick["workout"]) == (135, 8, 3, "Day 1")
    assert quick["primary_muscles"] == ["chest"]
    assert quick["secondary_muscles"] == ["shoulders", "triceps"]
    assert quick["set_details"] == []
    assert per_set["set_details"] == [
        {"weight": 135, "reps": 5, "seconds": None, "distance": None, "kind": "warmup"}
        | {"rpe": None, "note": None},
        {"weight": 205, "reps": 3, "seconds": None, "distance": None, "kind": None}
        | {"rpe": 8.5, "note": "belt"},
    ]
    assert per_set["workout"] == "Day 1"
    assert (cardio["duration_seconds"], cardio["weight"], cardio["workout"]) == (1200, None, None)
    assert (custom["unit"], custom["muscle_group"]) == ("kg", "Legs")
    assert entries[0]["performed_at"].endswith("+00:00")


def test_export_is_only_your_own(client, lifter, signed_in):
    other = signed_in("other@example.com")
    data = client.get("/api/me/export", headers=other).json()
    assert (data["entries"], data["custom_exercises"], data["routines"]) == ([], [], [])


def test_export_needs_sign_in(client):
    assert client.get("/api/me/export").status_code == 401


def test_delete_removes_the_account_and_everything_in_it(client, lifter, signed_in):
    other = signed_in("other@example.com")
    log(client, other, ex_id(client, other, "Bench Press"), {"weight": 95, "reps": 10, "sets": 2})
    with Session(get_engine()) as db:
        user_id = db.scalar(select(User.id).where(User.email == "lifter@example.com"))

    assert delete(client, lifter).status_code == 204

    assert count(User, email="lifter@example.com") == 0
    for model in (LogEntry, Exercise, Routine, Workout):
        assert count(model, user_id=user_id) == 0
    assert count(EmailLoginCode, email="lifter@example.com") == 0
    # The token stops working, and the catalog and other people are untouched.
    assert client.get("/api/me", headers=lifter).status_code == 401
    assert count(Exercise, name="Bench Press") == 1
    assert len(client.get("/api/me/export", headers=other).json()["entries"]) == 1

    # Signing in again later starts a brand-new, empty account.
    again = signed_in()
    assert client.get("/api/me/export", headers=again).json()["entries"] == []


def test_delete_needs_the_email_typed_again(client, lifter):
    res = delete(client, lifter, email="someone@example.com")
    assert res.status_code == 400
    assert count(User, email="lifter@example.com") == 1
    # Case and spaces don't matter.
    assert delete(client, lifter, email="  Lifter@Example.com ").status_code == 204


def test_delete_needs_sign_in(client):
    assert client.request("DELETE", "/api/me", json={"email": "x@example.com"}).status_code == 401


class FakeStripe:
    def __init__(self, fail=False):
        self.deleted: list[str] = []
        self.fail = fail

    def delete_customer(self, customer_id):
        if self.fail:
            raise RuntimeError("Stripe is down")
        self.deleted.append(customer_id)


@pytest.fixture
def stripe_keys(monkeypatch):
    monkeypatch.setattr(get_settings(), "stripe_secret_key", "sk_test_fake")


def use_stripe(monkeypatch, api):
    monkeypatch.setattr("app.routers.account.get_stripe", lambda: api)


def test_delete_cancels_a_subscription_by_deleting_the_stripe_customer(
    client, lifter, stripe_keys, monkeypatch
):
    api = FakeStripe()
    use_stripe(monkeypatch, api)
    set_user(
        plan="pro",
        plan_source="stripe",
        plan_status="active",
        stripe_customer_id="cus_1",
        stripe_subscription_id="sub_1",
    )

    assert delete(client, lifter).status_code == 204
    assert api.deleted == ["cus_1"]
    assert count(User, email="lifter@example.com") == 0


def test_delete_keeps_everything_if_stripe_fails(client, lifter, stripe_keys, monkeypatch):
    use_stripe(monkeypatch, FakeStripe(fail=True))
    set_user(plan="pro", plan_source="stripe", stripe_customer_id="cus_1")

    res = delete(client, lifter)
    assert res.status_code == 502
    assert "nothing was deleted" in res.json()["detail"]
    assert count(User, email="lifter@example.com") == 1
    assert len(client.get("/api/me/export", headers=lifter).json()["entries"]) == 4


def test_delete_with_a_customer_but_no_stripe_keys_refuses(client, lifter, monkeypatch):
    monkeypatch.setattr(get_settings(), "stripe_secret_key", None)
    set_user(stripe_customer_id="cus_1")
    assert delete(client, lifter).status_code == 503
    assert count(User, email="lifter@example.com") == 1


def test_delete_without_a_customer_never_calls_stripe(client, lifter, stripe_keys, monkeypatch):
    api = FakeStripe(fail=True)  # would fail if called
    use_stripe(monkeypatch, api)
    set_user(plan="pro", plan_source="comp", plan_status="active")
    assert delete(client, lifter).status_code == 204


def test_everything_that_belongs_to_a_user_is_deleted_with_them():
    """Deleting an account relies on the database: every foreign key to app_user must cascade.
    A new table that forgets ON DELETE CASCADE would make Delete account fail, so this lists
    them all."""
    with get_engine().connect() as conn:
        rules = conn.execute(
            text(
                """
                SELECT tc.table_name, rc.delete_rule
                FROM information_schema.referential_constraints rc
                JOIN information_schema.table_constraints tc
                  ON tc.constraint_name = rc.constraint_name
                JOIN information_schema.constraint_column_usage ccu
                  ON ccu.constraint_name = rc.unique_constraint_name
                WHERE ccu.table_name = 'app_user'
                """
            )
        ).all()
    assert rules, "expected tables that reference app_user"
    assert {table: rule for table, rule in rules if rule != "CASCADE"} == {}


def test_delete_sees_a_customer_stored_a_moment_ago(client, lifter, stripe_keys, monkeypatch):
    """The webhook stores it after the request has read the user, before the delete."""
    api = FakeStripe()
    use_stripe(monkeypatch, api)
    real = auth.normalize

    def normalize(email):
        set_user(plan="pro", plan_source="stripe", stripe_customer_id="cus_new")
        return real(email)

    monkeypatch.setattr("app.routers.account.auth.normalize", normalize)
    assert delete(client, lifter).status_code == 204
    assert api.deleted == ["cus_new"]
