"""Keeps the shared exercise catalog in step with catalog/exercises.csv.

    python -m app.catalog            show what would change (nothing is written)
    python -m app.catalog --apply    make the changes

Edit catalog/exercises.csv to add an exercise, change its equipment, muscle group, muscles or
body weight columns, or remove it. body_weight_pct is the share of body weight a rep moves (blank
for weights only); assisted is "yes" for machines where the logged weight is help, not load.
measure is what a set counts: blank for reps, "time" for a hold (Plank) or "distance" for a
carry (Farmer's Carry). Cardio is always time (one total, no sets), so it leaves it blank.
primary_muscles and secondary_muscles name the muscles it works, separated by semicolons, from
MUSCLES in schemas.py; every exercise but cardio needs at least one primary. source_id is the
free-exercise-db id the row came from or was matched to, and imported is "yes" for rows that
import added (app/fedb.py writes both; see catalog/README.md).

Two names that are the same after name_key() (same equipment, ignoring case, punctuation,
plurals, the equipment's own word and a trailing grip such as "- Medium Grip") are refused as
near-duplicates: merge them or rename one.

To rename one, change its name in exercises.csv *and* add a line to catalog/renames.csv
(old_name,new_name), so everyone's history moves with it instead of the old one being retired
and a new one added.

To merge two that turn out to be the same lift, delete the extra from exercises.csv and add a
line to catalog/merges.csv (old_name,into_name): everyone's log entries and routine rows move to
the one kept, and the extra is retired. They must share equipment, measure and body weight
settings, or the logged numbers would mean something else; the sync refuses otherwise. A merge
line stays harmless once applied, and moves anything logged against the extra since.

Nothing is ever deleted: an exercise missing from the CSV is retired (hidden from the list, but
anyone who logged it keeps their history and can still open it). Putting it back un-retires it.
Custom exercises (user_id set) are never touched.
"""

import csv
import re
import sys
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import NamedTuple

from sqlalchemy import delete, func, literal, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.models import DemoRequest, Exercise, LogEntry, RoutineExercise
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
    source_id: str | None = None
    imported: bool = False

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
        source = (
            f" [{self.source_id}{', imported' if self.imported else ''}]" if self.source_id else ""
        )
        return f"{self.equipment}, {self.muscle_group}{load}{muscles}{source}"


class Merge(NamedTuple):
    source: str
    target: str
    logs: int
    routine_rows: int


@dataclass
class Plan:
    add: list[Row] = field(default_factory=list)
    rename: list[tuple[str, str]] = field(default_factory=list)
    merge: list[Merge] = field(default_factory=list)
    update: list[Row] = field(default_factory=list)
    restore: list[str] = field(default_factory=list)
    retire: list[str] = field(default_factory=list)
    skipped: list[str] = field(default_factory=list)

    def empty(self) -> bool:
        return not (
            self.add or self.rename or self.merge or self.update or self.restore or self.retire
        )

    def lines(self) -> list[str]:
        out = [f"+ add      {r.name} ({r.describe()})" for r in self.add]
        out += [f"~ rename   {old} -> {new}" for old, new in self.rename]
        out += [
            f"> merge    {m.source} -> {m.target} ({m.logs} logs, {m.routine_rows} in routines)"
            for m in self.merge
        ]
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
    keys: dict[tuple[str, str], str] = {}
    sources: set[str] = set()
    with open(directory / "exercises.csv", newline="", encoding="utf-8") as f:
        for line, row in enumerate(csv.DictReader(f), start=2):
            name = " ".join((row.get("name") or "").split())
            equipment = (row.get("equipment") or "").strip()
            muscle = (row.get("muscle_group") or "").strip()
            pct_text = (row.get("body_weight_pct") or "").strip()
            assisted_text = (row.get("assisted") or "").strip().lower()
            measure = (row.get("measure") or "").strip().lower()
            source_id = (row.get("source_id") or "").strip() or None
            imported_text = (row.get("imported") or "").strip().lower()
            where = f"exercises.csv line {line}"
            if not name or len(name) > 80:
                raise CatalogError(f"{where}: name must be 1-80 characters")
            if equipment not in EQUIPMENT:
                raise CatalogError(f"{where}: equipment {equipment!r} isn't one of {EQUIPMENT}")
            if muscle not in MUSCLE_GROUPS:
                raise CatalogError(f"{where}: muscle_group {muscle!r} isn't one of {MUSCLE_GROUPS}")
            if name.lower() in seen:
                raise CatalogError(f"{where}: {name!r} is listed twice")
            key = (equipment, name_key(name, equipment))
            if key in keys:
                raise CatalogError(
                    f"{where}: {name!r} is a near-duplicate of {keys[key]!r} "
                    "(merge them or rename one)"
                )
            if source_id is not None:
                if not re.fullmatch(r"[A-Za-z0-9_\-.,'()/]{1,80}", source_id):
                    raise CatalogError(f"{where}: source_id {source_id!r} isn't a dataset id")
                if source_id in sources:
                    raise CatalogError(f"{where}: source_id {source_id!r} is used twice")
                sources.add(source_id)
            if imported_text not in ("", "yes"):
                raise CatalogError(f"{where}: imported must be yes or blank")
            if imported_text and source_id is None:
                raise CatalogError(f"{where}: an imported exercise needs its source_id")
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
            keys[key] = name
            assisted = assisted_text == "yes"
            rows.append(
                Row(
                    name,
                    equipment,
                    muscle,
                    pct,
                    assisted,
                    measure,
                    primary,
                    secondary,
                    source_id,
                    imported_text == "yes",
                )
            )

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


def read_merges(rows: list[Row], directory: Path = CATALOG_DIR) -> list[tuple[str, str]]:
    """Reads merges.csv (old_name,into_name). The one kept must be in exercises.csv and the
    extra must not be (which also rules out chains: A into B into C), each extra once."""
    merges: list[tuple[str, str]] = []
    path = directory / "merges.csv"
    if not path.exists():
        return merges
    wanted = {r.name.lower() for r in rows}
    with open(path, newline="", encoding="utf-8") as f:
        for line, row in enumerate(csv.DictReader(f), start=2):
            old = " ".join((row.get("old_name") or "").split())
            into = " ".join((row.get("into_name") or "").split())
            where = f"merges.csv line {line}"
            if not old or not into:
                raise CatalogError(f"{where}: needs old_name and into_name")
            if old.lower() == into.lower():
                raise CatalogError(f"{where}: {old!r} can't merge into itself")
            if into.lower() not in wanted:
                raise CatalogError(f"{where}: {into!r} isn't in exercises.csv")
            if old.lower() in wanted:
                raise CatalogError(f"{where}: {old!r} is still in exercises.csv (delete its row)")
            merges.append((old, into))
    sources = [o.lower() for o, _ in merges]
    for old, _ in merges:
        if sources.count(old.lower()) > 1:
            raise CatalogError(f"merges.csv: {old!r} is merged twice")
    return merges


def doubled_supersets(db: Session, ids: list[int]) -> list[tuple[int, int]]:
    """(routine id, superset) for each superset with more than one of these exercises, which are
    about to become the same one."""
    r = RoutineExercise
    return [
        tuple(row)
        for row in db.execute(
            select(r.routine_id, r.superset)
            .where(r.exercise_id.in_(ids), r.superset.is_not(None))
            .group_by(r.routine_id, r.superset)
            .having(func.count() > 1)
        )
    ]


def move_rows(db: Session, source: Exercise, target: Exercise) -> tuple[int, int]:
    """Points every log entry and routine row at `source` to `target` instead; returns how many
    of each. Requests for a demo move too (someone who asked for both keeps one). Doesn't commit.
    Beta testers' demo flags aren't moved: they're about the source's own demo, and go with its row.
    Nothing else refers to an exercise. Shared by merges and app.fold.

    A superset holding both would now have the same exercise twice, which the routine editor
    doesn't allow, so it's ungrouped: its exercises stay in the routine, in order. (Refusing
    instead would let one person's routine stop a deploy, which runs the merges.)"""
    for routine_id, superset in doubled_supersets(db, [source.id, target.id]):
        db.execute(
            update(RoutineExercise)
            .where(RoutineExercise.routine_id == routine_id, RoutineExercise.superset == superset)
            .values(superset=None, rounds=None)
            .execution_options(synchronize_session=False)
        )
    logs = db.execute(
        update(LogEntry)
        .where(LogEntry.exercise_id == source.id)
        .values(exercise_id=target.id)
        .execution_options(synchronize_session=False)
    ).rowcount
    routine_rows = db.execute(
        update(RoutineExercise)
        .where(RoutineExercise.exercise_id == source.id)
        .values(exercise_id=target.id)
        .execution_options(synchronize_session=False)
    ).rowcount
    asked = select(DemoRequest.user_id, literal(target.id), DemoRequest.requested_at).where(
        DemoRequest.exercise_id == source.id
    )
    db.execute(
        insert(DemoRequest)
        .from_select(["user_id", "exercise_id", "requested_at"], asked)
        .on_conflict_do_nothing()
    )
    db.execute(
        delete(DemoRequest)
        .where(DemoRequest.exercise_id == source.id)
        .execution_options(synchronize_session=False)
    )
    db.expire_all()
    return logs, routine_rows


def _uses(db: Session, exercise: Exercise) -> tuple[int, int]:
    logs = db.scalar(select(func.count()).where(LogEntry.exercise_id == exercise.id))
    rows = db.scalar(select(func.count()).where(RoutineExercise.exercise_id == exercise.id))
    return logs or 0, rows or 0


def _merge_differences(source: Exercise, target: Row) -> list[str]:
    """Why moving source's logs to target would change what they mean (empty when it wouldn't)."""
    out = []
    if source.equipment != target.equipment:
        out.append(f"equipment {source.equipment} vs {target.equipment}")
    if source.measure != target.measure:
        out.append(f"measure {source.measure} vs {target.measure}")
    if (source.body_weight_pct, bool(source.assisted)) != (target.body_weight_pct, target.assisted):
        out.append("body weight settings differ")
    return out


# Words naming the equipment itself, dropped from a name when they match its equipment column:
# "Barbell Bench Press" (Barbell) is the same lift as "Bench Press" (Barbell).
EQUIPMENT_WORDS = {
    "Barbell": ("barbell",),
    "Dumbbell": ("dumbbell", "db"),
    "Machine": ("machine",),
    "Cable": ("cable",),
    "Bodyweight": ("bodyweight",),
    "Kettlebell": ("kettlebell",),
    "Band": ("band",),
    "Medicine Ball": ("medicine", "ball"),
}
# A trailing grip or width note: "- Medium Grip", "(Wide Grip)".
_GRIP_SUFFIX = re.compile(r"(?:\s+-\s+[\w\s-]*\bgrip|\s*\([\w\s-]*\bgrip\))\s*$")


def _singular(word: str) -> str:
    if word in ("biceps", "triceps") or len(word) <= 2:
        return word
    if word.endswith("sses"):
        return word[:-2]
    if word.endswith("ies"):
        return word[:-3] + "y"
    if word.endswith("s") and not word.endswith(("ss", "us")):
        word = word[:-1]
    return word[:-1] if word.endswith("flye") else word


def name_key(name: str, equipment: str | None = None) -> str:
    """A name reduced for spotting near-duplicates: lowercase letters and digits only, each word
    singular, without a trailing grip note or the equipment's own word. "Barbell Bench Press -
    Medium Grip" and "Bench Press" (both Barbell) give the same key; "Close-Grip Bench Press"
    doesn't (a leading grip is a different lift)."""
    text = _GRIP_SUFFIX.sub("", name.lower())
    drop = EQUIPMENT_WORDS.get(equipment or "", ())
    words = [_singular(w) for w in re.findall(r"[a-z0-9]+", text) if w not in drop]
    return "".join(words)


def _muscles(text: str | None, where: str) -> tuple[str, ...]:
    """'quadriceps; glutes' -> ('quadriceps', 'glutes'), each checked against MUSCLES."""
    names = tuple(n.strip().lower() for n in (text or "").split(";") if n.strip())
    for n in names:
        if n not in MUSCLES:
            raise CatalogError(f"{where}: {n!r} isn't one of {MUSCLES}")
    if len(set(names)) != len(names):
        raise CatalogError(f"{where}: lists a muscle twice")
    return names


def plan(db: Session, rows: list[Row], renames, merges=()) -> Plan:
    """Works out the changes without writing anything. Raises CatalogError for a merge that
    would change what the logged numbers mean."""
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
            existing.source_id,
            bool(existing.imported),
        )
        if current != row:
            result.update.append(row)
        if existing.retired_at is not None:
            result.restore.append(row.name)

    for key, e in catalog.items():
        if key not in wanted and e.retired_at is None:
            result.retire.append(e.name)

    by_row = {r.name.lower(): r for r in rows}
    for old, into in merges:
        source = catalog.get(old.lower())
        if source is None:
            result.skipped.append(f"merge {old} -> {into}: {old} isn't in the catalog")
            continue
        target = by_row[into.lower()]
        if why := _merge_differences(source, target):
            raise CatalogError(f"merges.csv: {old} -> {into}: {'; '.join(why)}")
        logs, routine_rows = _uses(db, source)
        if logs or routine_rows:
            result.merge.append(Merge(source.name, target.name, logs, routine_rows))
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
    # Retire first, giving up the dataset id, so a row updated below may take it over.
    for name in changes.retire:
        e = by_name(name)
        e.retired_at, e.source_id = now, None
    db.flush()
    for row in changes.update:
        e = by_name(row.name)
        e.equipment, e.muscle_group = row.equipment, row.muscle_group
        e.body_weight_pct, e.assisted = row.body_weight_pct, row.assisted
        e.measure = row.measure
        e.primary_muscles = list(row.primary_muscles)
        e.secondary_muscles = list(row.secondary_muscles)
        e.source_id, e.imported = row.source_id, row.imported
    db.flush()  # a source_id moving between rows is free before any add takes it
    for name in changes.restore:
        by_name(name).retired_at = None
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
                source_id=row.source_id,
                imported=row.imported,
            )
        )
    db.flush()  # a merge may move rows into an exercise added just now
    for m in changes.merge:
        move_rows(db, by_name(m.source), by_name(m.target))
    db.commit()


def sync(db: Session, write: bool, directory: Path = CATALOG_DIR) -> Plan:
    from app.steps import STEPS_FILE, check_steps, read_steps  # app.steps imports this module

    rows, renames = read_catalog(directory)
    if (directory / STEPS_FILE).exists():  # tests' scratch catalogs leave it out
        check_steps(read_steps(directory), rows)
    changes = plan(db, rows, renames, read_merges(rows, directory))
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
