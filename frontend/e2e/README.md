# Browser tests (Playwright)

Real browser, real API, real Postgres. They check the flows people actually use, the way a
person would: finding buttons and fields by their names and labels, not CSS classes.

```
docker compose up -d --wait   # in the repo root: the test database (needs Docker Desktop running)
npm run e2e        # from frontend/; all tests, desktop + phone-size smoke and landing tests
npm run e2e:ui     # Playwright's UI: watch, pick and re-run tests
```

## How a run works

- `playwright.config.ts` starts its **own** servers, so your dev servers (:8000 / :5180) and the
  dev database are never touched:
  - **API on :8100** against `TEST_DATABASE_URL` (from `backend/.env` or the environment), the
    same disposable database pytest uses: Postgres in Docker, from `compose.yaml`. The tests
    refuse a database whose name doesn't end in `_test` or `_e2e`. Don't run pytest and the e2e tests at the same time:
    pytest wipes that database.
  - **Vite on :5190**, proxying `/api` to :8100.
- `global-setup.ts` migrates that database and syncs the catalog first, like a deploy.
- **Signing in:** the test API runs with `ENV=dev` and `DEV_CODE_DIR=e2e/.codes`, so each
  sign-in code is also written to a file the test reads (`signIn()` in `fixtures.ts`). Only
  `ENV=dev` does this; production never prints or stores a code.
- Every test signs in as a **brand-new user**, so tests run in parallel and never see each
  other's data. Each also sends its own made-up client IP, so the per-IP sign-in limit doesn't
  trip.
- **Console errors fail the test** (`fixtures.ts`): any browser console error or warning, or an
  uncaught exception. Allow one on purpose with `allowConsole(/pattern/)` in that test, with a
  comment saying why (see the wrong-code test).
- Locally the tests use your installed **Chrome** (no browser download). CI runs them with Playwright's
  Chromium in the `e2e` job of `.github/workflows/checks.yml`, inside Playwright's own Docker
  image (tagged with the `@playwright/test` version from `package-lock.json`, so upgrading
  Playwright upgrades the image too); on failure, the
  report and traces are uploaded as an artifact (`npx playwright show-trace <trace.zip>`).
  The two browsers can differ. To run exactly what CI runs, use Playwright's Chromium (already
  installed in `%LOCALAPPDATA%\ms-playwright`): `$env:CI=1; npx playwright test <spec>`. CI mode
  also starts fresh servers instead of reusing yours, and retries once.

## What's covered

| Spec | Flow |
| --- | --- |
| `smoke.spec.ts` (desktop + phone) | sign in with an emailed code, sign out; a wrong code is refused |
| `landing.spec.ts` (desktop + phone) | signed out at /: the pitch (in the HTML itself), Get started to sign-in without a reload and back, its links; signed in or elsewhere: never shown |
| `logging.spec.ts` | log a lift, the confirmation card and Log another, PR on beating it, the week summary with Acute load; the card's Change and Back to Home; quick-pick weights scaled to the exercise, per set; Enter moves fields without logging; "log per set by default"; logging offline, then syncing once |
| `beta.spec.ts` | Beta stays hidden while no experiment runs, even for a tester opted in with the real `python -m app.beta`; the loader on a slow page |
| `home.spec.ts` | both summary buttons, Daily opening once something is logged today (queued offline too); the summaries and top 5 fit an iPhone's first screen; "View all" for Your exercises and Recent, and Back; a day leads when Home opens on it; the routine editor's in-place "Show all" |
| `races.spec.ts` | logging while the history is still loading: the new entry shows exactly once, in either arrival order (requests held with `page.route`) |
| `passkeys.spec.ts` | Chrome's virtual authenticator (DevTools protocol): the offer after an email code, add, sign out, sign in with the passkey; Not now sticks; rename and remove, after which the removed passkey is refused; the email field's keyboard-suggestion request (asked, cancelled quietly when a code is sent). The button tests turn the suggestion request off, because Chromium completes it by itself with a virtual authenticator |
| `pro.spec.ts` | a free account is asked gently, subscribes and manages its plan (Stripe stood in for); what Free sees; muscle group trends on the body map |
| `supersets.spec.ts` | group two exercises in a routine and set the rounds, then alternate between them round by round (rest only once a round is done, one entry each); a round logged offline still takes turns and joins its entry when it syncs |
| `workouts.spec.ts` | build a routine, start it, log through it with "Next"; group a day into a workout (summary laid out like the week), then ungroup; two workouts in a day get separate boxes, rows open exercises, a box's heading opens its summary |

## Flaky test? Find the race

A test that fails only under parallel load is usually a real ordering bug. Reproduce it with
`npx playwright test -g "<name>" --repeat-each=10 --workers=6`, read the failing trace's network
log for request start/end times, then pin the ordering down with `page.route` (hold a request,
`route.fetch()` to run it, `route.fulfill()` to answer it later). `races.spec.ts` is the example.

## Adding tests

Every new feature gets its tests in the same change (see CLAUDE.md): logic in
`src/lib/*.test.ts`, a component's behavior in `src/components/*.test.ts`, and the user-facing
flow here. Prefer `getByRole` / `getByLabel` with the visible name; if a test can't find
something that way, a screen reader probably can't either.

## Landing page screenshots

`npm run landing:shots` (from `frontend/`) isn't a test: `shots/landing.shots.ts` signs in a new
account on the same servers, logs two weeks of made-up training through the API, and saves the
logging screen and the week summary, light and dark, to `public/landing/` as WebP. Look at them
before committing; dates in them are relative to the day they're taken.
