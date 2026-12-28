"""Bringing a log over from Strong, Hevy or FitNotes.

The phone reads the file (it knows the time zone, and has the catalog to match names against) and
sends entries, never the file. They wait in log_import_row until `save` moves them into the log:

- **In batches, on the job queue** (app/jobs.py): a long history doesn't fit in one 15-second
  Lambda call. Each job saves for a few seconds, then queues the next, so sign-in emails on the
  same queue don't wait long. The message is only the import's id.
- **Exactly once:** a batch adds its entries and deletes its rows in one transaction, with the
  import locked. A job delivered twice, or stopped half-way, carries on where the rows are.
- **Importing the same file again adds nothing:** an entry's client_id is a UUIDv5 of its app, time
  and exercise name there, and the unique index on (user_id, client_id) drops the repeats.
- **Undo** deletes what the import added, edited since or not (Grant, 2026-12-28), and the custom
  exercises it made that nothing else uses.

Custom exercises made here are ones the catalog is missing, so they're flagged for a review
(app/import_review.py).
"""

import logging
import time
import uuid
from datetime import UTC, datetime

from sqlalchemy import delete, func, insert, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app import import_review, jobs
from app.models import (
    Exercise,
    LogEntry,
    LogImport,
    LogImportRow,
    LogSet,
    RoutineExercise,
)
from app.routers.exercises import entry_kind, log_sets, summarize
from app.schemas import AMOUNT_FIELD, ImportEntry

log = logging.getLogger("pumpmap.imports")

BATCH = 250
# How long one job saves for before it queues the next.
JOB_SECONDS = 3.0
# Without a queue (dev, tests, SQS down) the request does it, inside the function's 15 s.
REQUEST_SECONDS = 9.0

# Never change this: the ids of entries already imported come from it.
NAMESPACE = uuid.UUID("5b0f3f0e-6b7c-4d0e-9a53-3c1c2f0f7a11")


def client_id(source: str, key: str) -> uuid.UUID:
    return uuid.uuid5(NAMESPACE, f"{source}|{key}")


def start(db: Session, imp: LogImport) -> None:
    """Saves the import in the background, or as much as fits in this request without a queue
    (asking again carries on)."""
    if not jobs.enqueue("import_log", {"import_id": imp.id}):
        save(db, imp.id, REQUEST_SECONDS)


@jobs.handler("import_log")
def import_job(db: Session, data: dict) -> None:
    if save(db, data["import_id"], JOB_SECONDS):
        return
    if not jobs.enqueue("import_log", data):
        raise RuntimeError("couldn't queue the rest of an import")


def save(db: Session, import_id: int, seconds: float) -> bool:
    """Saves batches for about this long. True when there's nothing left to do."""
    stop = time.monotonic() + seconds
    while True:
        # Locked, so two jobs for the same import take turns, and undo waits for a batch to end.
        imp = db.scalar(
            select(LogImport)
            .where(LogImport.id == import_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if imp is None or imp.status != "saving":  # undone, or another job finished it
            db.rollback()
            return True
        more = _save_batch(db, imp)
        if not more:
            _finish(db, imp)
        db.commit()
        if not more:
            import_review.announce(db, import_id)
            return True
        if time.monotonic() >= stop:
            return False


def _save_batch(db: Session, imp: LogImport) -> bool:
    """Moves the next rows into the log. False when there were none."""
    rows = db.scalars(
        select(LogImportRow)
        .where(LogImportRow.import_id == imp.id)
        .order_by(LogImportRow.position)
        .limit(BATCH)
    ).all()
    if not rows:
        return False
    ids = [e.get("id") for e in imp.exercises]
    # A custom exercise deleted since: its entries go with it. Locked against being deleted now.
    alive = set(
        db.scalars(
            select(Exercise.id)
            .where(Exercise.id.in_({i for i in ids if i is not None}))
            .with_for_update(read=True, key_share=True)
        )
    )
    entries: dict[uuid.UUID, tuple[LogEntry, list[LogSet]]] = {}
    for row in rows:
        # Checked when it was sent.
        sent = ImportEntry.model_validate(row.entry)
        exercise_id = ids[sent.exercise]
        if exercise_id in alive:
            cid = client_id(imp.source, sent.key)
            entries.setdefault(cid, _entry(imp, cid, exercise_id, sent))
    added = 0
    if entries:
        columns = (
            "user_id exercise_id import_id client_id unit performed_at weight reps sets seconds"
            " distance duration_seconds cardio_distance"
        ).split()
        new = db.execute(
            pg_insert(LogEntry)
            .values([{c: getattr(e, c) for c in columns} for e, _ in entries.values()])
            .on_conflict_do_nothing(
                index_elements=["user_id", "client_id"],
                index_where=LogEntry.client_id.is_not(None),
            )
            .returning(LogEntry.id, LogEntry.client_id)
        ).all()
        added = len(new)
        sets = [
            {
                "log_entry_id": entry_id,
                **{
                    c: getattr(s, c)
                    for c in ("position", "weight", "reps", "seconds", "distance", "kind")
                },
                "rpe": s.rpe,
                "note": s.note,
            }
            for entry_id, cid in new
            for s in entries[cid][1]
        ]
        if sets:
            db.execute(insert(LogSet), sets)
    db.execute(
        delete(LogImportRow)
        .where(
            LogImportRow.import_id == imp.id,
            LogImportRow.position <= rows[-1].position,
        )
        .execution_options(synchronize_session=False)
    )
    for row in rows:
        db.expunge(row)
    imp.saved += len(rows)
    imp.added += added
    return True


def _entry(
    imp: LogImport, cid: uuid.UUID, exercise_id: int, sent: ImportEntry
) -> tuple[LogEntry, list[LogSet]]:
    """The entry as columns, and its sets (none for a quick or cardio entry). Never added to the
    session: the batch is inserted in one statement."""
    entry = LogEntry(
        user_id=imp.user_id,
        exercise_id=exercise_id,
        import_id=imp.id,
        client_id=cid,
        unit=sent.unit,
        performed_at=sent.performed_at,
        duration_seconds=sent.duration_seconds,
        cardio_distance=sent.cardio_distance,
    )
    if sent.set_details is None:
        for field in ("weight", "sets", *AMOUNT_FIELD.values()):
            setattr(entry, field, getattr(sent, field))
        return entry, []
    entry.set_details = log_sets(sent.set_details)
    summarize(entry)
    return entry, list(entry.set_details)


def make_exercises(db: Session, imp: LogImport) -> str | None:
    """Makes the import's new custom exercises. One the person already has under that name is used
    instead, if it logs the same thing. Returns what's wrong, if anything."""
    mine = {
        e.name.lower(): e
        for e in db.scalars(select(Exercise).where(Exercise.user_id == imp.user_id))
    }
    made = []
    for item in imp.exercises:
        fields = item.get("create")
        if fields is None:
            made.append(item)
            continue
        exercise = mine.get(fields["name"].lower())
        created = exercise is None
        if exercise is None:
            exercise = Exercise(user_id=imp.user_id, from_app=imp.source, **fields)
            db.add(exercise)
            db.flush()
            mine[exercise.name.lower()] = exercise
        elif entry_kind(exercise.muscle_group, exercise.measure) != item["kind"]:
            return f"You already have an exercise called {exercise.name} that logs something else."
        made.append({"id": exercise.id, "kind": item["kind"], "created": created})
    imp.exercises = made
    return None


def _finish(db: Session, imp: LogImport) -> None:
    imp.status = "done"
    imp.finished_at = datetime.now(UTC)
    # Every entry of one may have been in the log already, under an exercise since renamed.
    _drop_unused(db, imp)


def _drop_unused(db: Session, imp: LogImport) -> None:
    """Deletes the custom exercises this import made that have no logs and aren't in a routine."""
    created = [e["id"] for e in imp.exercises if e.get("created")]
    if not created:
        return
    db.execute(
        delete(Exercise)
        .where(
            Exercise.id.in_(created),
            Exercise.user_id == imp.user_id,
            ~select(LogEntry.id).where(LogEntry.exercise_id == Exercise.id).exists(),
            ~select(RoutineExercise.id).where(RoutineExercise.exercise_id == Exercise.id).exists(),
        )
        .execution_options(synchronize_session=False)
    )


def undo(db: Session, imp: LogImport) -> None:
    """Deletes everything the import added. `imp` is locked; a job still saving it then finds
    nothing to do."""
    db.execute(
        delete(LogEntry)
        .where(LogEntry.import_id == imp.id)
        .execution_options(synchronize_session=False)
    )
    _drop_unused(db, imp)
    db.execute(
        delete(LogImport).where(LogImport.id == imp.id).execution_options(synchronize_session=False)
    )
    db.commit()


def entry_counts(db: Session, import_ids: list[int]) -> dict[int, tuple[int, int]]:
    """Import id -> its entries still in the log, and how many were edited since."""
    rows = db.execute(
        select(LogEntry.import_id, func.count(), func.count(LogEntry.edited_at))
        .where(LogEntry.import_id.in_(import_ids))
        .group_by(LogEntry.import_id)
    )
    return {i: (n, edited) for i, n, edited in rows}
