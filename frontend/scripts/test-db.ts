// The e2e tests fill their database and pytest wipes it, so both only accept one whose name says
// it's for tests. Same rule as backend/tests/db_guard.py; keep them in step.

/** Returns the URL if it's a test database's, or throws (without the URL: it holds a password). */
export function requireTestDatabase(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("TEST_DATABASE_URL isn't a database URL, so the tests won't run.");
  }
  // libpq lets ?dbname= and ?service= replace the name in the path.
  if (parsed.searchParams.has("dbname") || parsed.searchParams.has("service")) {
    throw new Error("TEST_DATABASE_URL must name its database in the path, not in ?dbname or ?service.");
  }
  const name = decodeURIComponent(parsed.pathname.slice(1));
  if (!/(_test|_e2e)$/.test(name)) {
    throw new Error(
      `TEST_DATABASE_URL points at the database "${name}". The tests wipe their database, ` +
        "so its name must end in _test or _e2e (see backend/.env.example).",
    );
  }
  return url;
}
