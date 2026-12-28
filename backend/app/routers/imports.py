"""Importing a log from another app: send the entries, save them, watch, undo (app/imports.py).
Free for everyone (Grant, 2026-12-28)."""

from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import and_, delete, func, or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert

from app import imports
from app.auth import DB, CurrentUser
from app.models import Exercise, LogImport, LogImportRow, User
from app.routers.exercises import entry_kind
from app.schemas import ImportIn, ImportOut, ImportRows

router = APIRouter(prefix="/api/imports", tags=["imports"])

# Entries sent but never saved (the app was closed half-way) are cleared after this.
ABANDONED = timedelta(days=1)


def _refuse(code: int, detail: str) -> HTTPException:
    return HTTPException(code, detail)


def _own(db: DB, user: User, import_id: int, *, lock: bool = False) -> LogImport:
    query = select(LogImport).where(LogImport.id == import_id, LogImport.user_id == user.id)
    if lock:
        query = query.with_for_update()
    imp = db.scalar(query)
    if imp is None:
        raise _refuse(status.HTTP_404_NOT_FOUND, "No such import")
    return imp


def _out(db: DB, found: list[LogImport]) -> list[ImportOut]:
    counts = imports.entry_counts(db, [i.id for i in found]) if found else {}
    out = []
    for imp in found:
        entries, edited = counts.get(imp.id, (0, 0))
        out.append(
            ImportOut.model_validate(imp).model_copy(update={"entries": entries, "edited": edited})
        )
    return out


@router.get("")
def list_imports(user: CurrentUser, db: DB) -> list[ImportOut]:
    """Imports being saved or done, newest first."""
    found = db.scalars(
        select(LogImport)
        .where(LogImport.user_id == user.id, LogImport.status != "uploading")
        .order_by(LogImport.id.desc())
    ).all()
    return _out(db, list(found))


@router.post("", status_code=status.HTTP_201_CREATED)
def create_import(body: ImportIn, user: CurrentUser, db: DB) -> ImportOut:
    """Starts an import: how many entries are coming and what each exercise becomes. Nothing is in
    the log until it's saved."""
    # The person's row locked, so two started at once take turns.
    db.scalar(select(User.id).where(User.id == user.id).with_for_update())
    if db.scalar(
        select(LogImport.id).where(LogImport.user_id == user.id, LogImport.status == "saving")
    ):
        raise _refuse(status.HTTP_409_CONFLICT, "Another import is still being saved.")
    db.execute(
        delete(LogImport).where(
            LogImport.status == "uploading",
            or_(
                LogImport.user_id == user.id,
                LogImport.created_at < datetime.now(UTC) - ABANDONED,
            ),
        )
    )
    wanted = {e.id for e in body.exercises if e.id is not None}
    kinds = {
        e.id: entry_kind(e.muscle_group, e.measure)
        for e in db.scalars(
            select(Exercise).where(
                Exercise.id.in_(wanted),
                or_(
                    Exercise.user_id == user.id,
                    and_(Exercise.user_id.is_(None), Exercise.retired_at.is_(None)),
                ),
            )
        )
    }
    if wanted - kinds.keys():
        raise _refuse(status.HTTP_404_NOT_FOUND, "No such exercise")
    exercises = [
        {"id": e.id, "kind": kinds[e.id]}
        if e.create is None
        else {
            "create": e.create.model_dump(mode="json"),
            "kind": entry_kind(e.create.muscle_group, e.create.measure),
        }
        for e in body.exercises
    ]
    imp = LogImport(user_id=user.id, source=body.source, total=body.total, exercises=exercises)
    db.add(imp)
    db.commit()
    db.refresh(imp)
    return ImportOut.model_validate(imp)


@router.post("/{import_id}/rows", status_code=status.HTTP_204_NO_CONTENT)
def add_rows(import_id: int, body: ImportRows, user: CurrentUser, db: DB) -> None:
    """Some of the entries. A repeat of a request whose reply was lost changes nothing."""
    imp = _own(db, user, import_id, lock=True)
    if imp.status != "uploading":
        raise _refuse(status.HTTP_409_CONFLICT, "This import is already being saved.")
    if body.start + len(body.entries) > imp.total:
        raise _refuse(status.HTTP_422_UNPROCESSABLE_CONTENT, "More entries than announced")
    rows = []
    for position, entry in enumerate(body.entries, start=body.start):
        if entry.exercise >= len(imp.exercises):
            raise _refuse(status.HTTP_422_UNPROCESSABLE_CONTENT, "No such exercise in the import")
        if entry.measure != imp.exercises[entry.exercise]["kind"]:
            raise _refuse(
                status.HTTP_422_UNPROCESSABLE_CONTENT, "An entry doesn't fit its exercise"
            )
        rows.append(
            {
                "import_id": imp.id,
                "position": position,
                "entry": entry.model_dump(mode="json", exclude_none=True),
            }
        )
    db.execute(pg_insert(LogImportRow).values(rows).on_conflict_do_nothing())
    db.commit()


@router.post("/{import_id}/save")
def save_import(import_id: int, user: CurrentUser, db: DB) -> ImportOut:
    """Saves the entries to the log, in the background where there's a queue. Asking again while
    it's saving gives it another push (the app does when it seems stuck)."""
    imp = _own(db, user, import_id, lock=True)
    if imp.status == "uploading":
        sent = db.scalar(select(func.count()).where(LogImportRow.import_id == imp.id))
        if sent != imp.total:
            raise _refuse(status.HTTP_409_CONFLICT, "Some entries haven't arrived yet.")
        if problem := imports.make_exercises(db, imp):
            raise _refuse(status.HTTP_409_CONFLICT, problem)
        imp.status = "saving"
    saving = imp.status == "saving"
    db.commit()
    if saving:
        imports.start(db, imp)
    return get_import(import_id, user, db)


@router.get("/{import_id}")
def get_import(import_id: int, user: CurrentUser, db: DB) -> ImportOut:
    db.expire_all()
    return _out(db, [_own(db, user, import_id)])[0]


@router.delete("/{import_id}", status_code=status.HTTP_204_NO_CONTENT)
def undo_import(import_id: int, user: CurrentUser, db: DB) -> None:
    """Takes back everything it added, including entries edited since."""
    imports.undo(db, _own(db, user, import_id, lock=True))
