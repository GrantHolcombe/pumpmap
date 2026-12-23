"""Exercise demos that beta testers flagged as needing review.

    python -m app.demo_flags                        open flags, most flagged exercise first
    python -m app.demo_flags resolve "Back Squat"   its fix has shipped: close its flags

Runs against DATABASE_URL (backend/.env), like the beta script. The list writes nothing and
never shows who flagged what: for each exercise, how many people flagged it, then a line per flag
with the day (UTC), the app build and view they were looking at, and their note if they left one.
The build tells whether a flag is older than a fix.

Resolving clears the testers' checkboxes, so they can flag the demo again if it still looks
wrong. Do it once the fix is live, not when it's merged.
"""

import sys
from datetime import UTC
from itertools import groupby

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.db import get_engine
from app.models import DemoFlag, Exercise

VIEW_LABELS = {"front": "front", "side": "side", "back": "back", "threeQuarter": "three-quarter"}


def open_flags(db: Session) -> list[tuple[str, list[DemoFlag]]]:
    """(exercise name, its open flags, newest first), most flagged first."""
    rows = db.execute(
        select(Exercise.name, DemoFlag)
        .join(Exercise, Exercise.id == DemoFlag.exercise_id)
        .where(DemoFlag.resolved_at.is_(None))
        .order_by(Exercise.name, DemoFlag.flagged_at.desc())
    ).all()
    groups = [(name, [flag for _, flag in g]) for name, g in groupby(rows, key=lambda r: r[0])]
    return sorted(groups, key=lambda g: (-len(g[1]), g[0]))


def resolve(db: Session, name: str) -> int:
    """Closes every open flag on the exercise with this name; returns how many."""
    exercises = select(Exercise.id).where(func.lower(Exercise.name) == name.strip().lower())
    closed = db.execute(
        update(DemoFlag)
        .where(DemoFlag.exercise_id.in_(exercises), DemoFlag.resolved_at.is_(None))
        .values(resolved_at=func.now())
        .execution_options(synchronize_session=False)
    ).rowcount
    db.commit()
    return closed


def main(argv: list[str]) -> int:
    if argv and (len(argv) != 2 or argv[0] != "resolve"):
        print(__doc__)
        return 2
    with Session(get_engine()) as db:
        if argv:
            closed = resolve(db, argv[1])
            if not closed:
                print(f"No open flags on {argv[1]!r}. Use the name exactly as the list shows it.")
                return 1
            print(f"{argv[1]}: resolved {closed} flag{'' if closed == 1 else 's'}.")
            return 0
        found = open_flags(db)
        for name, flags in found:
            print(f"{name}: {len(flags)} {'person' if len(flags) == 1 else 'people'}")
            for f in flags:
                day = f.flagged_at.astimezone(UTC).date().isoformat()
                note = f": {f.note}" if f.note else ""
                print(f"  {day}, build {f.build}, {VIEW_LABELS[f.view]} view{note}")
        if not found:
            print("No open flags.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
