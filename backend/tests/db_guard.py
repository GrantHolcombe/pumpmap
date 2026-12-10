"""The tests wipe their database, so they only accept one whose name says it's for tests.

The Playwright tests apply the same rule: frontend/scripts/test-db.ts. Keep them in step.
"""

from sqlalchemy.engine import make_url
from sqlalchemy.exc import ArgumentError

SUFFIXES = ("_test", "_e2e")


def refusal(url: str) -> str | None:
    """Why this database must not be wiped, or None if it's a test database. Never includes the
    URL itself, which holds a password."""
    try:
        parsed = make_url(url)
    except ArgumentError:
        return "TEST_DATABASE_URL isn't a database URL, so the tests won't run."
    # libpq lets ?dbname= and ?service= replace the name in the path.
    if "dbname" in parsed.query or "service" in parsed.query:
        return "TEST_DATABASE_URL must name its database in the path, not in ?dbname or ?service."
    name = parsed.database or ""
    if not name.endswith(SUFFIXES):
        return (
            f'TEST_DATABASE_URL points at the database "{name}". The tests wipe their database, '
            "so its name must end in _test or _e2e (see backend/.env.example)."
        )
    return None
