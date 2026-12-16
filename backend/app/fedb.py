"""Imports free-exercise-db into catalog/exercises.csv. A dev tool: deploys never run it.

    python -m app.fedb            report what would change (writes nothing)
    python -m app.fedb --write    update catalog/exercises.csv

It reads the dataset's dist/exercises.json, downloaded at the commit pinned in
catalog/README.md to catalog/fedb-data/exercises.json (git-ignored). Then, for each entry:

- Dropped: stretching, strongman, foam roll / SMR and exercise ball (or Bosu / balance board)
  entries. Strength first, not stretching or balance, for now (Grant, 2026-12-16).
- Matched (catalog/fedb-matches.csv): the entry is one of our exercises. The first match for a
  name puts its id in that row's source_id; it never becomes a second row. A match with no name
  leaves the entry out on purpose (its note says why).
- Already in exercises.csv (by source_id): kept as the CSV has it. Hand edits there win, so a
  second run changes nothing.
- Otherwise added: a tidied name, mapped equipment, muscle group from the primary muscle, the
  dataset's muscles, source_id and imported=yes.

The report lists near-duplicates (the same name_key() as another row, which the sync refuses)
so each is matched, left out or renamed on purpose, plus the new rows that need a look: holds
and carries (measure), bodyweight moves (body_weight_pct).
"""

import csv
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

from app.catalog import CATALOG_DIR, name_key

DATA = CATALOG_DIR / "fedb-data" / "exercises.json"
MATCHES = CATALOG_DIR / "fedb-matches.csv"
COLUMNS = [
    "name",
    "equipment",
    "muscle_group",
    "body_weight_pct",
    "assisted",
    "measure",
    "primary_muscles",
    "secondary_muscles",
    "source_id",
    "imported",
]

EQUIPMENT = {
    "body only": "Bodyweight",
    "barbell": "Barbell",
    "e-z curl bar": "Barbell",
    "dumbbell": "Dumbbell",
    "cable": "Cable",
    "machine": "Machine",
    "kettlebells": "Kettlebell",
    "bands": "Band",
    "medicine ball": "Medicine Ball",
    "other": "Other",
    None: "Other",
}
GROUP_OF_MUSCLE = {
    "abdominals": "Core",
    "abductors": "Legs",
    "adductors": "Legs",
    "biceps": "Arms",
    "calves": "Legs",
    "chest": "Chest",
    "forearms": "Arms",
    "glutes": "Legs",
    "hamstrings": "Legs",
    "lats": "Back",
    "lower back": "Back",
    "middle back": "Back",
    "neck": "Other",
    "quadriceps": "Legs",
    "shoulders": "Shoulders",
    "traps": "Back",
    "triceps": "Arms",
}


def dropped(entry: dict) -> str | None:
    """Why an entry is left out of the import, or None to keep it."""
    name = entry["name"].lower()
    if entry.get("category") in ("stretching", "strongman"):
        return entry["category"]
    if entry.get("equipment") == "foam roll" or "smr" in re.findall(r"[a-z]+", name):
        return "foam roll / SMR"
    if entry.get("equipment") == "exercise ball" or re.search(
        r"exercise ball|stability ball|bosu|balance board", name
    ):
        return "exercise ball / balance"
    return None


# Plural words in the dataset's names -> our singular style ("Hammer Curls" -> "Hammer Curl").
WORDS = {
    "curls": "Curl",
    "raises": "Raise",
    "rows": "Row",
    "lunges": "Lunge",
    "squats": "Squat",
    "presses": "Press",
    "flyes": "Fly",
    "flye": "Fly",
    "crunches": "Crunch",
    "extensions": "Extension",
    "shrugs": "Shrug",
    "pulldowns": "Pulldown",
    "deadlifts": "Deadlift",
    "pushups": "Push-Up",
    "push-ups": "Push-Up",
    "pullups": "Pull-Up",
    "pullup": "Pull-Up",
    "pull-ups": "Pull-Up",
    "sit-ups": "Sit-Up",
    "step-ups": "Step-Up",
    "burpees": "Burpee",
    "swings": "Swing",
    "laterals": "Lateral Raise",
    "hyperextensions": "Hyperextension",
    "chins": "Chin-Up",
    "dips": "Dip",
    "tricep": "Triceps",
    "bicep": "Biceps",
    "db": "Dumbbell",
}
SMALL = {"a", "an", "and", "at", "from", "of", "on", "or", "the", "to", "with"}
# Two-word modifiers we hyphenate ("Bent-Over Row", "One-Arm Row", "Single-Leg Squat").
HYPHENATE = re.compile(
    r"\b(Bent|One|Two|Single|Close|Wide|Reverse|Neutral) (Over|Arm|Leg|Grip)\b", re.I
)


def tidy(name: str, equipment: str) -> str:
    """The dataset's name in PumpMap style: no "- Medium Grip", singular, "Band X" for band
    exercises, small words lowercase. A first pass; exercises.csv is then edited by hand."""
    name = " ".join(name.split())
    name = re.sub(r"\s*-\s*Medium Grip$", "", name)
    name = re.sub(r"\s+(Up|Ups)\b", r"-\1", name)  # "Step Ups", "Pull Ups" -> hyphenated
    if equipment == "Band":
        bare = re.sub(r"\s*(?:-\s*)?\bwith bands?$", "", name, flags=re.IGNORECASE)
        if bare != name or not re.search(r"\bbands?\b", name, re.IGNORECASE):
            name = "Band " + bare
    name = re.sub(r"\s+-\s*", " - ", name)
    name = HYPHENATE.sub(lambda m: f"{m[1].title()}-{m[2].title()}", name)
    words = []
    for i, word in enumerate(name.split(" ")):
        low = word.lower()
        word = WORDS.get(low, word)
        if i and low in SMALL:
            word = low
        elif word[:1].islower():
            word = word[:1].upper() + word[1:]
        words.append(word)
    return " ".join(words)


def new_row(entry: dict) -> dict:
    equipment = EQUIPMENT[entry.get("equipment")]
    primary = [m for m in dict.fromkeys(entry["primaryMuscles"])]
    secondary = [m for m in dict.fromkeys(entry["secondaryMuscles"]) if m not in primary]
    category = entry.get("category")
    if category == "cardio":
        group = "Cardio"
    elif category == "olympic weightlifting":
        group = "Full body"
    else:
        group = GROUP_OF_MUSCLE[primary[0]]
    measure = "time" if entry.get("force") == "static" and group != "Cardio" else ""
    return {
        "name": tidy(entry["name"], equipment),
        "equipment": equipment,
        "muscle_group": group,
        "body_weight_pct": "",
        "assisted": "",
        "measure": measure,
        "primary_muscles": "; ".join(sorted(primary)),
        "secondary_muscles": "; ".join(sorted(secondary)),
        "source_id": entry["id"],
        "imported": "yes",
    }


def read_matches(path: Path = MATCHES) -> dict[str, str | None]:
    """source_id -> our exercise's name, or None to leave the entry out."""
    out: dict[str, str | None] = {}
    if not path.exists():
        return out
    with open(path, newline="", encoding="utf-8") as f:
        for line, row in enumerate(csv.DictReader(f), start=2):
            source = (row.get("source_id") or "").strip()
            if not source or source in out:
                raise ValueError(f"fedb-matches.csv line {line}: source_id missing or repeated")
            out[source] = " ".join((row.get("name") or "").split()) or None
    return out


def run(
    entries: list[dict],
    rows: list[dict],
    matches: dict[str, str | None],
) -> tuple[list[dict], list[str]]:
    """The new exercises.csv rows and the report. Pure, for tests."""
    rows = [dict(r) for r in rows]
    by_name = {r["name"].lower(): r for r in rows}
    in_csv = {r["source_id"] for r in rows if r.get("source_id")}
    ids = {e["id"] for e in entries}
    report: list[str] = []
    drops: dict[str, int] = defaultdict(int)
    added: list[dict] = []
    matched = left_out = kept = 0

    for name in sorted({n for n in matches.values() if n and n.lower() not in by_name}):
        report.append(f"! fedb-matches.csv names {name!r}, which isn't in exercises.csv")
    for source in sorted(set(matches) - ids):
        report.append(f"! fedb-matches.csv has {source!r}, which isn't in the dataset")

    # Several entries may match one exercise; the first listed in fedb-matches.csv gives its id.
    first = {}
    for source, target in matches.items():
        if target:
            first.setdefault(target.lower(), source)
    for entry in sorted(entries, key=lambda e: e["id"]):
        if reason := dropped(entry):
            drops[reason] += 1
            continue
        source = entry["id"]
        if source in matches:
            target = matches[source]
            if target is None:
                left_out += 1
            elif (row := by_name.get(target.lower())) is not None:
                matched += 1
                if not row.get("source_id") and first[target.lower()] == source:
                    row["source_id"] = source
                    in_csv.add(source)
            continue
        if source in in_csv:
            kept += 1
            continue
        row = new_row(entry)
        added.append(row)
        in_csv.add(source)

    added.sort(key=lambda r: r["name"].lower())
    rows += added

    report.append(f"{len(entries)} dataset entries")
    for reason, n in sorted(drops.items()):
        report.append(f"  dropped {n:4} {reason}")
    report.append(f"  matched {matched:4} to our exercises (fedb-matches.csv)")
    report.append(f"  left out {left_out:3} on purpose (fedb-matches.csv, no name)")
    report.append(f"  kept    {kept:4} already in exercises.csv")
    report.append(f"  added   {len(added):4} new")
    report.append(f"exercises.csv: {len(rows)} rows")

    groups: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for r in rows:
        groups[(r["equipment"], name_key(r["name"], r["equipment"]))].append(r)
    dupes = [g for g in groups.values() if len(g) > 1]
    if dupes:
        report.append("\nNear-duplicates (the sync refuses these: match, leave out or rename):")
        for g in dupes:
            report.append(
                "  " + " = ".join(f"{r['name']} [{r.get('source_id') or 'ours'}]" for r in g)
            )
    names: dict[str, list[dict]] = defaultdict(list)
    for r in rows:
        names[r["name"].lower()].append(r)
    for same in (g for g in names.values() if len(g) > 1):
        report.append(
            "  same name: " + " = ".join(f"[{r.get('source_id') or 'ours'}]" for r in same)
        )

    review = [r for r in added if r["measure"] or r["equipment"] == "Bodyweight"]
    if review:
        report.append("\nNew rows to look at (measure, body_weight_pct):")
        for r in review:
            measure = r["measure"] or ("time" if r["muscle_group"] == "Cardio" else "reps")
            report.append(f"  {r['name']} ({r['equipment']}, {measure})")
    return rows, report


def read_rows(path: Path) -> list[dict]:
    with open(path, newline="", encoding="utf-8") as f:
        return [{c: (r.get(c) or "") for c in COLUMNS} for r in csv.DictReader(f)]


def write_rows(path: Path, rows: list[dict]) -> None:
    with open(path, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=COLUMNS, lineterminator="\n")
        w.writeheader()
        w.writerows({c: r.get(c, "") for c in COLUMNS} for r in rows)


def main(argv: list[str]) -> int:
    if not DATA.exists():
        print(f"Download the dataset first (catalog/README.md): {DATA} not found.")
        return 1
    entries = json.loads(DATA.read_text(encoding="utf-8"))
    csv_path = CATALOG_DIR / "exercises.csv"
    rows, report = run(entries, read_rows(csv_path), read_matches())
    print("\n".join(report))
    if "--write" in argv:
        write_rows(csv_path, rows)
        print(f"\nWrote {csv_path.name}. Check it with: python -m app.catalog")
    else:
        print("\nNothing written. Run again with --write to update exercises.csv.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
