"""Exercises people brought from Strong, Hevy or FitNotes that the catalog doesn't have.

    python -m app.import_review                       what's waiting, most people first
    python -m app.import_review dismiss "Lu Raise"    not one for the catalog

Runs against DATABASE_URL (backend/.env), like the catalog sync. An import turns a name we don't
know into a custom exercise, so nobody loses their history, but a missing exercise is our gap
(Grant, 2026-12-28), so each one is flagged to be made official:

1. An email to the support address says when an import brings names that weren't waiting already.
2. Review the list. Add the good ones to catalog/exercises.csv (or, for a lift we have under
   another name, teach the app that name in frontend/src/lib/import-match.ts).
3. Once deployed, `python -m app.fold` lists the customs the new row covers and moves their logs
   onto it. That takes them off this list.

Names are grouped ignoring case, punctuation and plurals. Neither the list nor the email ever says
who imported one, only how many people did.
"""

import logging
import sys
from collections import Counter
from dataclasses import dataclass, field
from datetime import UTC, datetime

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app import jobs
from app.catalog import name_key
from app.db import get_engine
from app.email import send_import_review
from app.fold import catalog_match
from app.models import Exercise, LogEntry, LogImport

log = logging.getLogger("pumpmap.imports")

EMAIL_LINES = 50


@dataclass
class Missing:
    ids: set[int] = field(default_factory=set)
    people: set[int] = field(default_factory=set)
    spellings: Counter = field(default_factory=Counter)
    details: Counter = field(default_factory=Counter)
    apps: set[str] = field(default_factory=set)
    logs: int = 0
    reviewed: bool = False

    @property
    def name(self) -> str:
        return min(self.spellings, key=lambda s: (-self.spellings[s], s))

    def line(self) -> str:
        people, logs = len(self.people), self.logs
        # What most people's copy says; a guess the import made from the name.
        details = min(self.details, key=lambda d: (-self.details[d], d))
        return (
            f"{self.name} ({details}): {people} {'person' if people == 1 else 'people'}, "
            f"{logs} {'log' if logs == 1 else 'logs'}, from {', '.join(sorted(self.apps))}"
        )


def _groups(db: Session) -> list[Missing]:
    catalog = list(
        db.scalars(
            select(Exercise).where(Exercise.user_id.is_(None), Exercise.retired_at.is_(None))
        )
    )
    logs = (
        select(func.count())
        .where(LogEntry.exercise_id == Exercise.id)
        .correlate(Exercise)
        .scalar_subquery()
    )
    groups: dict[str, Missing] = {}
    for e, n in db.execute(select(Exercise, logs).where(Exercise.from_app.is_not(None))):
        key = name_key(e.name) or e.name.lower()
        if catalog_match(catalog, e) is not None:
            continue  # the catalog has it now: app.fold's job
        g = groups.setdefault(key, Missing())
        g.ids.add(e.id)
        g.people.add(e.user_id)
        g.spellings[e.name] += 1
        g.details[f"{e.equipment}, {e.muscle_group}, {e.measure}"] += 1
        g.apps.add(e.from_app)
        g.logs += n
        g.reviewed = g.reviewed or e.from_app_reviewed_at is not None
    return list(groups.values())


def waiting(db: Session) -> list[Missing]:
    """What needs a review, most people first, then most logged. A name turned down once stays
    down when someone else imports it."""
    found = [g for g in _groups(db) if not g.reviewed]
    return sorted(found, key=lambda g: (-len(g.people), -g.logs, g.name))


def dismiss(db: Session, name: str) -> bool:
    key = name_key(name) or name.strip().lower()
    ids = {
        i
        for g in _groups(db)
        for i in g.ids
        if key in {name_key(s) or s.lower() for s in g.spellings}
    }
    for e in db.scalars(select(Exercise).where(Exercise.id.in_(ids))):
        e.from_app_reviewed_at = datetime.now(UTC)
    db.commit()
    return bool(ids)


# ---- The email ----


def announce(db: Session, import_id: int) -> None:
    """After an import: email about the names it added to the list, if any. Never fails the
    import, which is already saved; the list has them either way."""
    data = {"import_id": import_id}
    if not _new_names(db, import_id) or jobs.enqueue("import_review", data):
        return
    try:
        review_job(db, data)
    except Exception as err:
        log.warning("couldn't send the import review email: %s", type(err).__name__)


@jobs.handler("import_review")
def review_job(db: Session, data: dict) -> None:
    new = _new_names(db, data["import_id"])
    if new:
        lines = [g.line() for g in new[:EMAIL_LINES]]
        if len(new) > EMAIL_LINES:
            lines.append(f"and {len(new) - EMAIL_LINES} more")
        send_import_review(lines, len(new), key=f"import-review-{data['import_id']}")


def _new_names(db: Session, import_id: int) -> list[Missing]:
    """The waiting names only this import brought. Empty if it was undone meanwhile."""
    imp = db.get(LogImport, import_id)
    if imp is None:
        return []
    created = {e["id"] for e in imp.exercises if e.get("created")}
    return [g for g in waiting(db) if g.ids <= created] if created else []


def main(argv: list[str]) -> int:
    if argv and (len(argv) != 2 or argv[0] != "dismiss"):
        print(__doc__)
        return 2
    with Session(get_engine()) as db:
        if argv:
            if not dismiss(db, argv[1]):
                print(f"Nothing called {argv[1]!r} is waiting.")
                return 1
            print(f"{argv[1]}: dismissed.")
            return 0
        found = waiting(db)
        for g in found:
            print(g.line())
        print(f"\n{len(found)} to review." if found else "Nothing to review.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
