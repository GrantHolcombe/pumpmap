"""Folds custom exercises into the catalog exercise that now covers them.

    python -m app.fold                    list customs whose name matches a catalog exercise
    python -m app.fold 12 34              show what folding customs 12 and 34 would move
    python -m app.fold 12 34 --apply      move their logs and routine rows, then delete them
    python -m app.fold 12 --apply --force fold even though they differ (see below)

Runs against DATABASE_URL (backend/.env), like the catalog sync and the beta script. After the
free-exercise-db import someone may have their own "Wall Ball" next to the catalog's; folding
moves everything logged against the custom one (and its places in routines) to the catalog
exercise, so history, PRs and routines carry on under one name. The listing shows ids and names
only, never whose they are. Pick the ids by hand: the repo is public, so they aren't committed.

A custom matches a catalog exercise when their names are equal ignoring case, punctuation and
plurals (app.catalog.name_key), or equal once the equipment's own word is dropped and the
equipment is the same. A fold is refused when the equipment, the measure (reps, time, distance)
or the body weight settings differ, since the logged numbers would then mean something else,
unless forced. A custom saved as "Other" may fold into any equipment: it doesn't say what was
used, so read the preview, which shows both.

A fold can't be undone (the custom is deleted), so nothing is written without --apply. The move
itself is app.catalog.move_rows, shared with the catalog sync's merges.csv. It ungroups a
superset that would end up with the same exercise twice; the preview counts those.
"""

import sys

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.catalog import doubled_supersets, move_rows, name_key
from app.db import get_engine
from app.models import Exercise, LogEntry, RoutineExercise


def catalog_match(catalog: list[Exercise], custom: Exercise) -> Exercise | None:
    plain = name_key(custom.name)
    keyed = (custom.equipment, name_key(custom.name, custom.equipment))
    found = [
        e
        for e in catalog
        if name_key(e.name) == plain or (e.equipment, name_key(e.name, e.equipment)) == keyed
    ]
    # One with the same equipment beats one that only shares the name.
    return min(found, key=lambda e: e.equipment != custom.equipment, default=None)


def matches(db: Session) -> list[tuple[Exercise, Exercise]]:
    """(custom, catalog exercise) for every custom whose name matches a live catalog one."""
    catalog = list(
        db.scalars(
            select(Exercise).where(Exercise.user_id.is_(None), Exercise.retired_at.is_(None))
        )
    )
    customs = db.scalars(
        select(Exercise).where(Exercise.user_id.is_not(None)).order_by(Exercise.id)
    )
    return [(c, e) for c in customs if (e := catalog_match(catalog, c)) is not None]


def differences(custom: Exercise, target: Exercise) -> list[str]:
    """Why folding would change what the logged numbers mean (empty when it wouldn't)."""
    out = []
    if custom.equipment not in (target.equipment, "Other"):
        out.append(f"equipment {custom.equipment} vs {target.equipment}")
    if custom.measure != target.measure:
        out.append(f"measure {custom.measure} vs {target.measure}")
    if (custom.body_weight_pct, custom.assisted) != (target.body_weight_pct, target.assisted):
        out.append(
            f"body weight {custom.body_weight_pct or '-'}%{' assisted' if custom.assisted else ''}"
            f" vs {target.body_weight_pct or '-'}%{' assisted' if target.assisted else ''}"
        )
    return out


def counts(db: Session, exercise: Exercise) -> tuple[int, int]:
    logs = db.scalar(select(func.count()).where(LogEntry.exercise_id == exercise.id))
    rows = db.scalar(select(func.count()).where(RoutineExercise.exercise_id == exercise.id))
    return logs or 0, rows or 0


def describe(db: Session, custom: Exercise, target: Exercise) -> str:
    logs, rows = counts(db, custom)
    return (
        f"{custom.id} {custom.name!r} ({custom.equipment}) -> {target.id} {target.name!r} "
        f"({target.equipment}): {logs} logs, {rows} in routines"
    )


def fold(db: Session, ids: list[int], write: bool, force: bool) -> tuple[list[str], bool]:
    """Folds the customs with these ids. Returns the report and whether every one was fine.
    Nothing is written unless all of them can be folded."""
    found = dict((c.id, (c, e)) for c, e in matches(db))
    lines, ok = [], True
    plan = []
    for i in dict.fromkeys(ids):  # an id given twice is folded once
        if i not in found:
            lines.append(f"! {i}: not a custom exercise matching a catalog one")
            ok = False
            continue
        custom, target = found[i]
        why = differences(custom, target)
        line = describe(db, custom, target)
        if why and not force:
            lines.append(f"! {line}; refused ({'; '.join(why)}), --force after a look")
            ok = False
            continue
        lines.append(
            ("~ " if write else "  ") + line + (f" (forced: {'; '.join(why)})" if why else "")
        )
        plan.append((custom, target))
    for target in dict.fromkeys(t for _, t in plan):
        together = [target.id, *(c.id for c, t in plan if t is target)]
        if n := len(doubled_supersets(db, together)):
            lines.append(f"  supersets ungrouped, or they'd have {target.name!r} twice: {n}")
    if write and ok:
        for custom, target in plan:
            move_rows(db, custom, target)
            db.delete(db.get(Exercise, custom.id))
        db.commit()
    return lines, ok


def main(argv: list[str]) -> int:
    write, force = "--apply" in argv, "--force" in argv
    args = [a for a in argv if a not in ("--apply", "--force")]
    if not all(a.isdigit() for a in args) or (argv and not args):
        print(__doc__)
        return 2
    with Session(get_engine()) as db:
        if not args:
            pairs = matches(db)
            for custom, target in pairs:
                why = differences(custom, target)
                note = f"; differs: {'; '.join(why)}" if why else ""
                print(describe(db, custom, target) + note)
            if not pairs:
                print("No custom exercise matches a catalog one.")
            return 0
        lines, ok = fold(db, [int(a) for a in args], write, force)
        print("\n".join(lines))
        if not ok:
            print("\nNothing changed.")
            return 1
        print("\nFolded." if write else "\nNothing changed. Run again with --apply to fold these.")
        return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
