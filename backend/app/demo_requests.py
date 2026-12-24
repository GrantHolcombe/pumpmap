"""Exercises without a demo that people asked to see one for ("Request a demo").

    python -m app.demo_requests                      most asked for first
    python -m app.demo_requests clear "Jump Rope"    its demo is live: delete its requests

Runs against DATABASE_URL (backend/.env), like the beta script. The list writes nothing and never
shows who asked: for each exercise, how many people did and the day (UTC) of the latest request.
"""

import sys
from datetime import UTC, datetime

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.db import get_engine
from app.models import DemoRequest, Exercise


def requested(db: Session) -> list[tuple[str, int, datetime]]:
    """(exercise name, how many people asked, when someone last did), most asked for first."""
    people = func.count()
    rows = db.execute(
        select(Exercise.name, people, func.max(DemoRequest.requested_at))
        .join(Exercise, Exercise.id == DemoRequest.exercise_id)
        .group_by(Exercise.id)
        .order_by(people.desc(), Exercise.name)
    )
    return [(name, n, last) for name, n, last in rows]


def clear(db: Session, name: str) -> int:
    """Deletes every request for the exercise with this name; returns how many."""
    exercises = select(Exercise.id).where(func.lower(Exercise.name) == name.strip().lower())
    gone = db.execute(
        delete(DemoRequest)
        .where(DemoRequest.exercise_id.in_(exercises))
        .execution_options(synchronize_session=False)
    ).rowcount
    db.commit()
    return gone


def main(argv: list[str]) -> int:
    if argv and (len(argv) != 2 or argv[0] != "clear"):
        print(__doc__)
        return 2
    with Session(get_engine()) as db:
        if argv:
            gone = clear(db, argv[1])
            if not gone:
                print(f"No requests for {argv[1]!r}. Use the name exactly as the list shows it.")
                return 1
            print(f"{argv[1]}: cleared {gone} request{'' if gone == 1 else 's'}.")
            return 0
        found = requested(db)
        for name, people, last in found:
            day = last.astimezone(UTC).date().isoformat()
            print(f"{name}: {people} {'person' if people == 1 else 'people'}, last asked {day}")
        if not found:
            print("No demo requests.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
