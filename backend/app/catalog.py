"""Keeps the shared exercise catalog in step with catalog/exercises.csv.

    python -m app.catalog            show what would change (nothing is written)
    python -m app.catalog --apply    make the changes

Edit catalog/exercises.csv to add an exercise, change its equipment, muscle group, muscles or
body weight columns, or remove it. body_weight_pct is the share of body weight a rep moves (blank
for weights only); assisted is "yes" for machines where the logged weight is help, not load.
measure is what a set counts: blank for reps, "time" for a hold (Plank) or "distance" for a
carry (Farmer's Carry). Cardio is always time (one total, no sets), so it leaves it blank.
primary_muscles and secondary_muscles name the muscles it works, separated by semicolons, from
MUSCLES in schemas.py; every exercise but cardio needs at least one primary.

To rename one, change its name in exercises.csv *and* add a line to catalog/renames.csv
(old_name,new_name), so everyone's history moves with it instead of the old one being retired
and a new one added.

Nothing is ever deleted: an exercise missing from the CSV is retired (hidden from the list, but
anyone who logged it keeps their history and can still open it). Putting it back un-retires it.
Custom exercises (user_id set) are never touched.
"""

import csv
import sys
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import NamedTuple

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Exercise
from app.schemas import CARDIO, EQUIPMENT, MEASURES, MUSCLE_GROUPS, MUSCLES, check_load

CATALOG_DIR = Path(__file__).resolve().parent.parent / "catalog"


class CatalogError(ValueError):
    pass


class Row(NamedTuple):
    name: str
    equipment: str
    muscle_group: str
    body_weight_pct: int | None = None
    assisted: bool = False
    measure: str = "reps"
    primary_muscles: tuple[str, ...] = ()
    secondary_muscles: tuple[str, ...] = ()

    def describe(self) -> str:
        load = ""
        if self.body_weight_pct is not None:
            load = f", {self.body_weight_pct}% body weight"
            load += ", assisted" if self.assisted else ""
        if self.measure != "reps" and self.muscle_group != CARDIO:
            load += f", {self.measure}"
        muscles = ""
        if self.primary_muscles or self.secondary_muscles:
            muscles = "; " + ", ".join(self.primary_muscles)
            if self.secondary_muscles:
                muscles += " (+ " + ", ".join(self.secondary_muscles) + ")"
        return f"{self.equipment}, {self.muscle_group}{load}{muscles}"


@dataclass
class Plan:
    add: list[Row] = field(default_factory=list)
    rename: list[tuple[str, str]] = field(default_factory=list)
    update: list[Row] = field(default_factory=list)
    restore: list[str] = field(default_factory=list)
    retire: list[str] = field(default_factory=list)
    skipped: list[str] = field(default_factory=list)

    def empty(self) -> bool:
        return not (self.add or self.rename or self.update or self.restore or self.retire)

    def lines(self) -> list[str]:
        out = [f"+ add      {r.name} ({r.describe()})" for r in self.add]
        out += [f"~ rename   {old} -> {new}" for old, new in self.rename]
        out += [f"~ update   {r.name} -> {r.describe()}" for r in self.update]
        out += [f"+ restore  {n}" for n in self.restore]
        out += [f"- retire   {n}" for n in self.retire]
        out += [f"! skipped  {s}" for s in self.skipped]
        return out


def read_catalog(
    directory: Path = CATALOG_DIR,
) -> tuple[list[Row], list[tuple[str, str]]]:
    """Reads and checks both CSVs. Raises CatalogError naming the bad line."""
    rows: list[Row] = []
    seen: set[str] = set()
    with open(directory / "exercises.csv", newline="", encoding="utf-8") as f:
        for line, row in enumerate(csv.DictReader(f), start=2):
            name = " ".join((row.get("name") or "").split())
            equipment = (row.get("equipment") or "").strip()
            muscle = (row.get("muscle_group") or "").strip()
            pct_text = (row.get("body_weight_pct") or "").strip()
            assisted_text = (row.get("assisted") or "").strip().lower()
            measure = (row.get("measure") or "").strip().lower()
            where = f"exercises.csv line {line}"
            if not name or len(name) > 80:
                raise CatalogError(f"{where}: name must be 1-80 characters")
            if equipment not in EQUIPMENT:
                raise CatalogError(f"{where}: equipment {equipment!r} isn't one of {EQUIPMENT}")
            if muscle not in MUSCLE_GROUPS:
                raise CatalogError(f"{where}: muscle_group {muscle!r} isn't one of {MUSCLE_GROUPS}")
            if name.lower() in seen:
                raise CatalogError(f"{where}: {name!r} is listed twice")
            pct = None
            if pct_text:
                if not pct_text.isdigit() or not 1 <= int(pct_text) <= 100:
                    raise CatalogError(f"{where}: body_weight_pct must be a whole number 1-100")
                pct = int(pct_text)
            if assisted_text not in ("", "yes"):
                raise CatalogError(f"{where}: assisted must be yes or blank")
            if assisted_text and pct is None:
                raise CatalogError(f"{where}: an assisted exercise needs body_weight_pct")
            if measure and (measure not in MEASURES or measure == "reps"):
                raise CatalogError(f"{where}: measure must be time, distance or blank (reps)")
            if muscle == CARDIO:
                if measure:
                    raise CatalogError(f"{where}: cardio always logs time; leave measure blank")
                measure = "time"
            measure = measure or "reps"
            primary = _muscles(row.get("primary_muscles"), f"{where}: primary_muscles")
            secondary = _muscles(row.get("secondary_muscles"), f"{where}: secondary_muscles")
            if not primary and muscle != CARDIO:
                raise CatalogError(f"{where}: needs at least one primary muscle")
            if both := set(primary) & set(secondary):
                raise CatalogError(f"{where}: {', '.join(sorted(both))} is primary and secondary")
            if problem := check_load(muscle, pct, assisted_text == "yes", measure):
                raise CatalogError(f"{where}: {problem}")
            seen.add(name.lower())
            assisted = assisted_text == "yes"
            rows.append(Row(name, equipment, muscle, pct, assisted, measure, primary, secondary))

    renames: list[tuple[str, str]] = []
    path = directory / "renames.csv"
    if path.exists():
        with open(path, newline="", encoding="utf-8") as f:
            for line, row in enumerate(csv.DictReader(f), start=2):
                old = " ".join((row.get("old_name") or "").split())
                new = " ".join((row.get("new_name") or "").split())
                if not old or not new:
                    raise CatalogError(f"renames.csv line {line}: needs old_name and new_name")
                renames.append((old, new))
    return rows, renames


def _muscles(text: str | None, where: str) -> tuple[str, ...]:
    """'quadriceps; glutes' -> ('quadriceps', 'glutes'), each checked against MUSCLES."""
    names = tuple(n.strip().lower() for n in (text or "").split(";") if n.strip())
    for n in names:
        if n not in MUSCLES:
            raise CatalogError(f"{where}: {n!r} isn't one of {MUSCLES}")
    if len(set(names)) != len(names):
        raise CatalogError(f"{where}: lists a muscle twice")
    return names


def plan(db: Session, rows: list[Row], renames) -> Plan:
    """Works out the changes without writing anything."""
    result = Plan()
    catalog = {
        e.name.lower(): e for e in db.scalars(select(Exercise).where(Exercise.user_id.is_(None)))
    }
    wanted = {r.name.lower() for r in rows}

    # Renames first, so the rows below find the exercise under its new name.
    renamed: dict[str, Exercise] = {}
    for old, new in renames:
        current = catalog.get(old.lower())
        if current is None:
            continue  # already applied, or never existed
        if new.lower() in catalog and catalog[new.lower()] is not current:
            result.skipped.append(f"rename {old} -> {new}: both exist (merge them instead)")
            continue
        if new.lower() not in wanted:
            result.skipped.append(f"rename {old} -> {new}: {new} isn't in exercises.csv")
            continue
        if current.name != new:
            result.rename.append((current.name, new))
        renamed[new.lower()] = current
        del catalog[old.lower()]

    for row in rows:
        existing = renamed.get(row.name.lower()) or catalog.get(row.name.lower())
        if existing is None:
            result.add.append(row)
            continue
        current = Row(
            row.name,
            existing.equipment,
            existing.muscle_group,
            existing.body_weight_pct,
            bool(existing.assisted),
            existing.measure,
            tuple(existing.primary_muscles),
            tuple(existing.secondary_muscles),
        )
        if current != row:
            result.update.append(row)
        if existing.retired_at is not None:
            result.restore.append(row.name)

    for key, e in catalog.items():
        if key not in wanted and e.retired_at is None:
            result.retire.append(e.name)
    return result


def apply(db: Session, changes: Plan) -> None:
    now = datetime.now(UTC)
    by_name = lambda name: db.scalar(  # noqa: E731
        select(Exercise).where(
            Exercise.user_id.is_(None), func.lower(Exercise.name) == name.lower()
        )
    )
    for old, new in changes.rename:
        by_name(old).name = new
    db.flush()
    for row in changes.update:
        e = by_name(row.name)
        e.equipment, e.muscle_group = row.equipment, row.muscle_group
        e.body_weight_pct, e.assisted = row.body_weight_pct, row.assisted
        e.measure = row.measure
        e.primary_muscles = list(row.primary_muscles)
        e.secondary_muscles = list(row.secondary_muscles)
    for name in changes.restore:
        by_name(name).retired_at = None
    for name in changes.retire:
        by_name(name).retired_at = now
    for row in changes.add:
        db.add(
            Exercise(
                name=row.name,
                equipment=row.equipment,
                muscle_group=row.muscle_group,
                body_weight_pct=row.body_weight_pct,
                assisted=row.assisted,
                measure=row.measure,
                primary_muscles=list(row.primary_muscles),
                secondary_muscles=list(row.secondary_muscles),
            )
        )
    db.commit()


def sync(db: Session, write: bool, directory: Path = CATALOG_DIR) -> Plan:
    rows, renames = read_catalog(directory)
    changes = plan(db, rows, renames)
    if write and not changes.empty():
        apply(db, changes)
    return changes


def main(argv: list[str]) -> int:
    from app.db import get_db

    write = "--apply" in argv
    db = next(get_db())
    try:
        changes = sync(db, write)
    except CatalogError as err:
        print(f"Catalog not changed: {err}")
        return 1
    for line in changes.lines():
        print(line)
    if changes.empty():
        print("Catalog already matches exercises.csv.")
    elif not write:
        print("\nNothing written. Run again with --apply to make these changes.")
    else:
        print("\nApplied.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
