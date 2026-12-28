"""Importing a log from Strong, Hevy or FitNotes (app/imports.py) and the review list of exercises
the catalog is missing (app/import_review.py)."""

# ruff: noqa: F811 (pytest fixtures shared with test_jobs.py)

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from test_account import count, ex_id, set_user
from test_jobs import next_job, resend, sqs  # noqa: F401

from app import import_review, imports, jobs
from app.config import get_settings
from app.db import get_engine
from app.models import Exercise, LogEntry, LogImport, LogImportRow, LogSet

LU = {"name": "Lu Raise", "equipment": "Dumbbell", "muscle_group": "Shoulders"}


def lift(day=1, exercise=0, name="Bench Press (Barbell)", **fields):
    at = f"2025-03-{day:02}T18:00:00Z"
    fields = fields or {"weight": 60, "reps": 5, "sets": 3}
    return {
        "key": f"2025-03-{day:02}T10:00:00|{name}|0",
        "exercise": exercise,
        "unit": "kg",
        "performed_at": at,
        **fields,
    }


def send(client, h, entries, exercises, source="hevy", total=None):
    res = client.post(
        "/api/imports",
        json={"source": source, "total": total or len(entries), "exercises": exercises},
        headers=h,
    )
    assert res.status_code == 201, res.text
    import_id = res.json()["id"]
    res = client.post(
        f"/api/imports/{import_id}/rows", json={"start": 0, "entries": entries}, headers=h
    )
    assert res.status_code == 204, res.text
    return import_id


def save(client, h, import_id):
    res = client.post(f"/api/imports/{import_id}/save", headers=h)
    assert res.status_code == 200, res.text
    return res.json()


def run(client, h, entries, exercises, source="hevy"):
    return save(client, h, send(client, h, entries, exercises, source))


@pytest.fixture
def h(client, signed_in):
    return signed_in()


@pytest.fixture
def bench(client, h):
    return ex_id(client, h, "Bench Press")


def test_entries_land_in_the_log_as_they_were(client, h, bench):
    treadmill = ex_id(client, h, "Treadmill")
    sets = [
        {"weight": 40, "reps": 8, "kind": "warmup"},
        {"weight": 80, "reps": 5, "rpe": 8.5, "note": "belt"},
        {"weight": 82.5, "reps": 3, "kind": "failure"},
    ]
    done = run(
        client,
        h,
        [
            lift(1),
            lift(2, set_details=sets),
            lift(3, 1, "Running", duration_seconds=900, cardio_distance=2.5),
        ],
        [{"id": bench}, {"id": treadmill}],
    )
    assert (done["status"], done["total"], done["saved"], done["added"]) == ("done", 3, 3, 3)
    assert (done["entries"], done["edited"]) == (3, 0)

    detailed, quick = client.get(f"/api/exercises/{bench}/logs", headers=h).json()
    assert (quick["weight"], quick["reps"], quick["sets"], quick["unit"]) == (60, 5, 3, "kg")
    assert quick["performed_at"].startswith("2025-03-01T18:00:00")
    # The summary is the heaviest working set, as when it's logged here.
    assert (detailed["weight"], detailed["reps"], detailed["sets"]) == (82.5, 3, 3)
    assert [s["kind"] for s in detailed["set_details"]] == ["warmup", None, "failure"]
    assert detailed["set_details"][1]["rpe"] == 8.5
    assert detailed["set_details"][1]["note"] == "belt"
    [run_] = client.get(f"/api/exercises/{treadmill}/logs", headers=h).json()
    assert (run_["duration_seconds"], run_["cardio_distance"]) == (900, 2.5)
    assert count(LogImportRow) == 0


def test_importing_it_again_adds_only_what_is_new(client, h, bench):
    run(client, h, [lift(1), lift(2)], [{"id": bench}])
    again = run(client, h, [lift(1), lift(2), lift(3)], [{"id": bench}])
    assert (again["saved"], again["added"], again["entries"]) == (3, 1, 1)
    assert count(LogEntry) == 3
    # Another app's entry at the same time is another entry.
    assert run(client, h, [lift(1)], [{"id": bench}], source="strong")["added"] == 1


def test_undo_takes_back_everything_it_added(client, h, bench):
    mine = {"weight": 50, "reps": 5, "sets": 1}
    client.post(f"/api/exercises/{bench}/logs", json=mine, headers=h)
    done = run(
        client,
        h,
        [lift(1), lift(2, set_details=[{"weight": 1, "reps": 1}]), lift(1, 1, "Lu Raises")],
        [{"id": bench}, {"create": LU}],
    )
    entry = client.get(f"/api/exercises/{bench}/logs", headers=h).json()[-1]
    client.patch(f"/api/logs/{entry['id']}", json={"weight": 61}, headers=h)
    [listed] = client.get("/api/imports", headers=h).json()
    assert (listed["entries"], listed["edited"]) == (3, 1)

    assert client.delete(f"/api/imports/{done['id']}", headers=h).status_code == 204
    left = client.get(f"/api/exercises/{bench}/logs", headers=h).json()
    assert [e["weight"] for e in left] == [50]
    assert count(LogSet) == count(LogImport) == 0
    assert client.get("/api/exercises/mine", headers=h).json()["custom"] == []
    # And it can be imported again.
    assert run(client, h, [lift(1)], [{"id": bench}])["added"] == 1


def test_undo_keeps_a_custom_exercise_used_since(client, h):
    done = run(client, h, [lift(1, name="Lu Raises")], [{"create": LU}])
    [custom] = client.get("/api/exercises/mine", headers=h).json()["custom"]
    client.post(
        f"/api/exercises/{custom['id']}/logs", json={"weight": 5, "reps": 9, "sets": 1}, headers=h
    )
    client.delete(f"/api/imports/{done['id']}", headers=h)
    [kept] = client.get("/api/exercises/mine", headers=h).json()["custom"]
    assert kept["logged"] == 1


def test_a_custom_with_nothing_new_is_not_left_behind(client, h):
    run(client, h, [lift(1, name="Lu Raises")], [{"create": LU}])
    [custom] = client.get("/api/exercises/mine", headers=h).json()["custom"]
    client.patch(f"/api/exercises/{custom['id']}", json={"name": "My raise"}, headers=h)
    run(client, h, [lift(1, name="Lu Raises")], [{"create": LU}])
    assert [c["name"] for c in client.get("/api/exercises/mine", headers=h).json()["custom"]] == [
        "My raise"
    ]


def test_a_custom_you_already_have_is_used(client, h):
    mine = client.post("/api/exercises", json={**LU, "name": "lu raise"}, headers=h).json()
    run(client, h, [lift(1, name="Lu Raises")], [{"create": LU}])
    [custom] = client.get("/api/exercises/mine", headers=h).json()["custom"]
    assert (custom["id"], custom["logged"]) == (mine["id"], 1)

    held = {**LU, "measure": "time"}
    import_id = send(client, h, [lift(2, weight=0, seconds=30, sets=1)], [{"create": held}])
    res = client.post(f"/api/imports/{import_id}/save", headers=h)
    assert res.status_code == 409


def test_a_long_history_goes_through_the_queue_in_batches(client, h, bench, sqs, monkeypatch):
    monkeypatch.setattr(imports, "BATCH", 2)
    monkeypatch.setattr(imports, "JOB_SECONDS", 0)
    import_id = send(client, h, [lift(d) for d in range(1, 6)], [{"id": bench}])
    assert save(client, h, import_id)["saved"] == 0
    # The message says which import, and nothing about what's in it.
    assert jobs.unseal(sqs.waiting[0][0])["data"] == {"import_id": import_id}
    first = sqs.waiting[0][0]
    progress = []
    while sqs.waiting:
        assert next_job(client, sqs)
        progress.append(client.get(f"/api/imports/{import_id}", headers=h).json()["saved"])
    assert progress == [2, 4, 5, 5]
    assert count(LogEntry) == 5
    # SQS delivers one a second time.
    sqs.waiting.append((first, 0))
    assert next_job(client, sqs)
    assert count(LogEntry) == 5


def test_a_failed_batch_is_tried_again_and_adds_nothing_twice(client, h, bench, sqs, monkeypatch):
    monkeypatch.setattr(imports, "BATCH", 2)
    import_id = send(client, h, [lift(d) for d in range(1, 6)], [{"id": bench}])
    save(client, h, import_id)
    real, calls = imports._save_batch, []

    def flaky(db, imp):
        calls.append(1)
        more = real(db, imp)
        if len(calls) == 2:
            raise ConnectionError("gone")
        return more

    monkeypatch.setattr(imports, "_save_batch", flaky)
    assert next_job(client, sqs)
    assert count(LogEntry) == 2
    assert next_job(client, sqs)
    done = client.get(f"/api/imports/{import_id}", headers=h).json()
    assert (done["status"], done["added"], count(LogEntry)) == ("done", 5, 5)


def test_undo_while_it_is_being_saved(client, h, bench, sqs, monkeypatch):
    monkeypatch.setattr(imports, "BATCH", 2)
    monkeypatch.setattr(imports, "JOB_SECONDS", 0)
    import_id = send(client, h, [lift(d) for d in range(1, 6)], [{"id": bench}])
    save(client, h, import_id)
    next_job(client, sqs)
    res = client.post(
        "/api/imports", json={"source": "hevy", "total": 1, "exercises": [{"id": bench}]}, headers=h
    )
    assert res.status_code == 409
    assert client.delete(f"/api/imports/{import_id}", headers=h).status_code == 204
    assert next_job(client, sqs)
    assert not sqs.waiting
    assert count(LogEntry) == count(LogImportRow) == 0


def test_an_exercise_deleted_meanwhile_takes_its_entries_along(client, h, bench, sqs):
    import_id = send(client, h, [lift(1), lift(1, 1, "Lu Raises")], [{"id": bench}, {"create": LU}])
    save(client, h, import_id)
    [custom] = client.get("/api/exercises/mine", headers=h).json()["custom"]
    client.delete(f"/api/exercises/{custom['id']}", headers=h)
    assert next_job(client, sqs)
    done = client.get(f"/api/imports/{import_id}", headers=h).json()
    assert (done["status"], done["saved"], done["added"]) == ("done", 2, 1)


def test_rows_sent_twice_or_missing(client, h, bench):
    import_id = send(client, h, [lift(1)], [{"id": bench}], total=2)
    url = f"/api/imports/{import_id}"
    assert client.post(f"{url}/save", headers=h).status_code == 409
    for _ in range(2):
        body = {"start": 0, "entries": [lift(1), lift(2)]}
        assert client.post(f"{url}/rows", json=body, headers=h).status_code == 204
    assert client.get("/api/imports", headers=h).json() == []  # not saved yet
    assert save(client, h, import_id)["added"] == 2
    assert client.post(f"{url}/rows", json=body, headers=h).status_code == 409


@pytest.mark.parametrize(
    "entry",
    [
        lift(1, weight=0, seconds=30, sets=1),  # a hold for a rep exercise
        lift(1, 5),  # an exercise that isn't in the list
        {**lift(1), "performed_at": "2099-01-01T00:00:00Z"},
        lift(1, weight=9000, reps=5, sets=1),
        {**lift(1), "workout_id": 1},
    ],
)
def test_bad_entries_are_refused(client, h, bench, entry):
    res = client.post(
        "/api/imports", json={"source": "hevy", "total": 1, "exercises": [{"id": bench}]}, headers=h
    )
    url = f"/api/imports/{res.json()['id']}/rows"
    body = {"start": 0, "entries": [entry]}
    assert client.post(url, json=body, headers=h).status_code == 422


def test_other_peoples_imports_and_exercises(client, h, bench, signed_in):
    done = run(client, h, [lift(1, name="Lu Raises")], [{"create": LU}])
    [custom] = client.get("/api/exercises/mine", headers=h).json()["custom"]
    other = signed_in("other@example.com")
    url = f"/api/imports/{done['id']}"
    assert client.get(url, headers=other).status_code == 404
    assert client.delete(url, headers=other).status_code == 404
    assert client.post(f"{url}/save", headers=other).status_code == 404
    body = {"source": "hevy", "total": 1, "exercises": [{"id": custom["id"]}]}
    assert client.post("/api/imports", json=body, headers=other).status_code == 404
    assert client.get("/api/imports").status_code == 401


def test_imported_customs_do_not_count_toward_the_free_limit(client, h, monkeypatch):
    monkeypatch.setattr(get_settings(), "stripe_secret_key", "sk_test")
    monkeypatch.setattr(get_settings(), "billing_enabled_for", "all")
    names = [f"Lu Raise {'abcdefg'[i]}" for i in range(7)]
    run(
        client,
        h,
        [lift(1, i, n) for i, n in enumerate(names)],
        [{"create": {**LU, "name": n}} for n in names],
    )
    customs = client.get("/api/exercises/mine", headers=h).json()["custom"]
    assert len(customs) == 7
    for c in customs:
        res = client.patch(f"/api/exercises/{c['id']}", json={"equipment": "Cable"}, headers=h)
        assert res.status_code == 200
    made = [
        client.post("/api/exercises", json={**LU, "name": f"Mine {i}"}, headers=h).status_code
        for i in range(6)
    ]
    assert made == [201] * 5 + [402]


def test_the_export_and_deleting_the_account(client, h):
    run(client, h, [lift(1, name="Lu Raises")], [{"create": LU}])
    data = client.get("/api/me/export", headers=h).json()
    assert [(i["app"], i["entries_added"]) for i in data["imports"]] == [("hevy", 1)]
    assert data["custom_exercises"][0]["imported_from"] == "hevy"
    body = {"email": "lifter@example.com"}
    assert client.request("DELETE", "/api/me", json=body, headers=h).status_code == 204
    assert count(LogImport) == count(LogEntry) == 0


# --- What the catalog is missing ---------------------------------------------------------------


def waiting() -> list[str]:
    with Session(get_engine()) as db:
        return [g.line() for g in import_review.waiting(db)]


def test_missing_exercises_wait_for_a_review(client, h, bench, signed_in, capsys):
    raises = [lift(1, name="Lu Raises"), lift(2, name="Lu Raises")]
    run(client, h, raises, [{"create": LU}])
    other = signed_in("other@example.com")
    run(
        client,
        other,
        [lift(1, name="Lu raise"), lift(1, 1, "Sled")],
        [{"create": {**LU, "name": "Lu raises"}}, {"create": {**LU, "name": "Sled Drag"}}],
        source="strong",
    )
    # Made by hand, or in the catalog already: not on the list.
    client.post("/api/exercises", json={**LU, "name": "My Own"}, headers=h)
    run(client, h, [lift(5, name="x")], [{"create": {**LU, "name": "Lateral Raises"}}])
    assert waiting() == [
        "Lu Raise (Dumbbell, Shoulders, reps): 2 people, 3 logs, from hevy, strong",
        "Sled Drag (Dumbbell, Shoulders, reps): 1 person, 1 log, from strong",
    ]
    assert import_review.main([]) == 0
    out = capsys.readouterr().out
    assert "2 to review." in out and "@" not in out

    assert import_review.main(["dismiss", "sled drags"]) == 0
    assert import_review.main(["dismiss", "Nope"]) == 1
    assert len(waiting()) == 1
    # Turned down once: someone else importing it doesn't bring it back.
    third = signed_in("third@example.com")
    run(client, third, [lift(1, name="Sled")], [{"create": {**LU, "name": "Sled Drag"}}])
    assert len(waiting()) == 1


def test_making_it_official_clears_it(client, h):
    from app.fold import fold, matches

    run(client, h, [lift(1, name="Lu Raises")], [{"create": LU}])
    with Session(get_engine()) as db:
        db.add(Exercise(name="Lu Raise", equipment="Dumbbell", muscle_group="Shoulders"))
        db.commit()
        assert import_review.waiting(db) == []
        [(custom, _)] = matches(db)
        assert fold(db, [custom.id], write=True, force=False)[1]
        assert db.scalar(select(func.count()).where(Exercise.user_id.is_not(None))) == 0
    assert count(LogEntry) == 1


def test_we_get_one_email_with_the_new_names(client, h, sqs, resend, signed_in):
    import_id = send(client, h, [lift(1, name="Lu Raises")], [{"create": LU}])
    save(client, h, import_id)
    assert next_job(client, sqs) and next_job(client, sqs)
    [(key, email)] = resend
    assert key == f"import-review-{import_id}"
    assert email["to"] == [get_settings().support_email]
    assert "1 exercise to review" in email["subject"]
    assert "- Lu Raise (Dumbbell, Shoulders, reps): 1 person, 1 log, from hevy" in email["text"]
    assert "lifter" not in email["text"]


def test_no_email_when_there_is_nothing_new(client, h, bench, signed_in, sqs, resend):
    set_user(plan="free")
    save(client, h, send(client, h, [lift(1, name="Lu Raises")], [{"create": LU}]))
    while sqs.waiting:
        next_job(client, sqs)
    resend.clear()
    # The same name again, from someone else, and an import that only used the catalog.
    set_code = [{"create": LU}, {"id": bench}]
    entries = [lift(1, name="Lu Raises"), lift(2, 1)]
    monkey = get_settings().job_queue_url
    get_settings().job_queue_url = None
    get_settings().resend_api_key = None
    other = signed_in("other@example.com")
    get_settings().job_queue_url = monkey
    get_settings().resend_api_key = "re_test"
    save(client, other, send(client, other, entries, set_code))
    while sqs.waiting:
        next_job(client, sqs)
    assert resend == []


def test_an_import_survives_the_email_failing(client, h, caplog):
    # No queue and no Resend key here, so sending raises.
    assert run(client, h, [lift(1, name="Lu Raises")], [{"create": LU}])["status"] == "done"
    assert "couldn't send the import review email: EmailError" in caplog.text
