"""Custom exercises that several people made on their own: candidates for the catalog.

    python -m app.suggestions                  names at least 2 people made
    python -m app.suggestions --min-people 5   a higher bar (never below 2)

Runs against DATABASE_URL (backend/.env), like the catalog sync and the fold script, and
writes nothing. Customs are grouped when their names are equal ignoring case, punctuation and
plurals (app.catalog.name_key), so "Hip Thrusts" and "hip thrust" count as one. Each line shows
the most common spelling, how many people made it, how often it's been logged, and the
equipment, muscle group and measure they chose, most common first. A good one goes into
catalog/exercises.csv by hand; the sync adds it and `python -m app.fold` then moves everyone's
custom onto it.

Customs that already match a catalog exercise are left out (they're fold candidates, see
app.fold), and so is any name fewer than --min-people people made: the report is about what's
missing for many, never about one person's list. It never shows who made what.
"""

import sys
from collections import Counter
from dataclasses import dataclass, field

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.catalog import name_key
from app.db import get_engine
from app.fold import catalog_match
from app.models import Exercise, LogEntry


@dataclass
class Suggestion:
    spellings: Counter = field(default_factory=Counter)
    people: set = field(default_factory=set)
    logs: int = 0
    equipment: Counter = field(default_factory=Counter)
    muscle_group: Counter = field(default_factory=Counter)
    measure: Counter = field(default_factory=Counter)

    @property
    def name(self) -> str:
        # Most common spelling; ties go to the first alphabetically, so the report is stable.
        return min(self.spellings, key=lambda s: (-self.spellings[s], s))


def _ranked(c: Counter) -> str:
    return ", ".join(f"{k} {n}" for k, n in sorted(c.items(), key=lambda kv: (-kv[1], kv[0])))


def suggestions(db: Session, min_people: int = 2) -> tuple[list[Suggestion], int]:
    """(groups at least min_people people made, most people first; how many customs were left
    out because a catalog exercise already covers them)."""
    catalog = list(
        db.scalars(
            select(Exercise).where(Exercise.user_id.is_(None), Exercise.retired_at.is_(None))
        )
    )
    log_counts = dict(
        db.execute(
            select(LogEntry.exercise_id, func.count())
            .join(Exercise, Exercise.id == LogEntry.exercise_id)
            .where(Exercise.user_id.is_not(None))
            .group_by(LogEntry.exercise_id)
        ).all()
    )
    groups: dict[str, Suggestion] = {}
    covered = 0
    for c in db.scalars(select(Exercise).where(Exercise.user_id.is_not(None))):
        if catalog_match(catalog, c) is not None:
            covered += 1
            continue
        key = name_key(c.name)
        if not key:
            continue
        g = groups.setdefault(key, Suggestion())
        g.spellings[c.name.strip()] += 1
        g.people.add(c.user_id)
        g.logs += log_counts.get(c.id, 0)
        g.equipment[c.equipment] += 1
        g.muscle_group[c.muscle_group] += 1
        g.measure[c.measure] += 1
    kept = [g for g in groups.values() if len(g.people) >= min_people]
    kept.sort(key=lambda g: (-len(g.people), -g.logs, g.name))
    return kept, covered


def main(argv: list[str]) -> int:
    min_people = 2
    if argv:
        if len(argv) != 2 or argv[0] != "--min-people" or not argv[1].isdigit():
            print(__doc__)
            return 2
        min_people = max(int(argv[1]), 2)
    with Session(get_engine()) as db:
        found, covered = suggestions(db, min_people)
    for g in found:
        print(
            f"{g.name!r}: {len(g.people)} people, {g.logs} logs; {_ranked(g.equipment)}; "
            f"{_ranked(g.muscle_group)}; {_ranked(g.measure)}"
        )
    if not found:
        print(f"No custom exercise name was made by {min_people} or more people.")
    if covered:
        print(f"\n{covered} customs match a catalog exercise already: see python -m app.fold.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
