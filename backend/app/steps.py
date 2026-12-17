"""How to do each catalog exercise: catalog/steps.json, {exercise name: [step, ...]}.

Our own exercises (imported blank in exercises.csv) have steps written for them; imported ones
carry free-exercise-db's public-domain instructions, filled in by `python -m app.fedb --write`
(hand edits win: it only adds what's missing). The API reads the file, not the database: steps
are the same for everyone, never change between deploys, and stay out of the cached catalog
(GET /api/exercises/{id} sends them). A rename in exercises.csv needs the key renamed here too;
check_steps (run by the catalog sync and the tests) refuses a key that isn't a catalog name.
"""

import json
from functools import cache
from pathlib import Path

from app.catalog import CATALOG_DIR, CatalogError, Row

STEPS_FILE = "steps.json"
MAX_STEPS = 30
MAX_STEP_LENGTH = 1000


def read_steps(directory: Path = CATALOG_DIR) -> dict[str, list[str]]:
    path = directory / STEPS_FILE
    if not path.exists():
        return {}
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise CatalogError(f"{STEPS_FILE}: must be an object of name -> list of steps")
    return data


def check_steps(steps: dict, rows: list[Row]) -> None:
    """Every key is a catalog name (exact spelling), every list is 1-30 non-empty steps, and
    every one of our own exercises has steps."""
    names = {r.name for r in rows}
    for name, items in steps.items():
        where = f"{STEPS_FILE}: {name!r}"
        if name not in names:
            raise CatalogError(f"{where} isn't in exercises.csv (renamed? rename it here too)")
        if not isinstance(items, list) or not 1 <= len(items) <= MAX_STEPS:
            raise CatalogError(f"{where} needs a list of 1-{MAX_STEPS} steps")
        for step in items:
            if not isinstance(step, str) or not step.strip() or step != " ".join(step.split()):
                raise CatalogError(f"{where}: each step is text, without extra spaces")
            if len(step) > MAX_STEP_LENGTH:
                raise CatalogError(f"{where}: a step is over {MAX_STEP_LENGTH} characters")
    missing = [r.name for r in rows if not r.imported and r.name not in steps]
    if missing:
        raise CatalogError(f"{STEPS_FILE}: our own exercises need steps: {', '.join(missing)}")


@cache
def _by_name() -> dict[str, tuple[str, ...]]:
    return {name.lower(): tuple(items) for name, items in read_steps().items()}


def steps_for(name: str, custom: bool) -> list[str]:
    """The steps for a catalog exercise, [] for a custom one or a catalog one without any."""
    if custom:
        return []
    return list(_by_name().get(name.lower(), ()))
