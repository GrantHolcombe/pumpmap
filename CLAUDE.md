# PumpMap: notes for Claude sessions

The app is **PumpMap** (pumpmap.app, Grant's call 2026-12-02); "Overloader" was its working
name. Everything was renamed at once (repo, AWS, Neon, Cloudflare, Resend, storage keys), so
"overloader" should only appear in history (old migrations, the decision log).

- Public repo (portfolio). Never commit secrets: `backend/.env` is git-ignored, and passwords,
  keys and connection strings stay out of chat. Grant enters them himself.
- Work is tracked on Grant's private GitHub Project "PumpMap" (draft cards, not issues, so
  the plan stays private). Move a card to In progress when starting and Done when finished.
- Layout: `frontend/` (Vue 3 + Vite PWA, port 5180) and `backend/` (FastAPI, port 8000). The
  Vite dev server proxies `/api` to the API, so local dev needs no CORS.
- Schema changes are Alembic migrations in `backend/migrations/versions/`; keep
  `backend/app/models.py` in step and update `docs/DATABASE.md` in the same change.
- The standard exercise list is `backend/catalog/exercises.csv`, not a migration. After
  `alembic upgrade head`, run `python -m app.catalog` (dry run) then `--apply`. Never delete a
  catalog row from the database; the sync retires it.
- `backend/Dockerfile` is the production image (Lambda Web Adapter 1.1.0, ARM64, non-root,
  `ENV=production` by default). The `image` job in
  `checks.yml` builds it on `ubuntu-24.04-arm` and smoke-tests migrate / catalog sync / serve.
  Keep the app free of Lambda-specific code. All Python is compiled during the build, and the `image` job
  fails if anything is compiled at start: that doubled cold starts (docs/PERFORMANCE.md).
- **Python dependencies are locked** in `backend/uv.lock` (2026-12-04, after opentelemetry-api
  1.46.0 broke FastAPI overnight). CI and the image install it with `uv sync --frozen`, and
  `uv lock --check` fails CI if it's out of step with `pyproject.toml`. Changing a dependency
  means `uv lock` and committing both files. uv is pinned to the same version in `checks.yml`
  and the `Dockerfile`; bump them together. Dependabot (`.github/dependabot.yml`) sends a weekly
  grouped uv update PR, plus at most one grouped security PR per package manager (uv, npm); npm
  gets no routine version bumps. Nothing auto-merges.
- **npm overrides** (`frontend/package.json`, 2026-12-09): glob ^14.0.6 under workbox-build and
  js-beautify, and minimatch ^11.0.12 under editorconfig, for Dependabot alerts their parents'
  ranges couldn't reach. Workbox's glob builds the service worker's precache list, so after
  changing these, check `npm run build` still precaches the same files. Remove each override once
  its parent's own range covers a fixed version (`npm ls glob minimatch`).
- **Every push to `main` that touches `backend/` or `frontend/` deploys to production**
  (`deploy-api.yml` via `aws cloudformation deploy` with only `ImageTag` changed;
  `deploy-web.yml` to S3), but only after the deploy's own test gate passes: both call
  `checks.yml` (`workflow_call`; api, image and e2e for the API, web and e2e for the web app), so a
  failing test stops a deploy even on a direct push. Ask Grant before pushing to `main`; docs-only
  pushes don't deploy. Rollback: run deploy-api with `image_tag` (skips the gate).
- **Beta testers** (`app_user.beta`, migration 0008) can switch UI experiments in Settings > Beta
  (`frontend/src/lib/experiments.ts`). Opt someone in with `python -m app.beta add <email>` in
  `backend/` (against prod: the same way as the catalog sync; Grant runs it). New UI ideas that
  need real-world comparison go in as experiments, not as permanent settings.
- **Plans** (migration 0012): `app_user.plan` is free or pro; `plan_source` is `stripe` or
  `comp`. Comp someone (Grant's own account, testers) with `python -m app.comp add <email>` in
  `backend/`, against prod the same way as the beta script. The Stripe webhook never changes a
  comped account. Billing routes are `backend/app/routers/billing.py` (Checkout, portal,
  webhook); Stripe calls go only through `app/stripe_api.py`, which tests replace with a fake.
  Off unless `STRIPE_SECRET_KEY` is set, and only for `BILLING_ENABLED_FOR` ("all" or emails);
  production values are api-stack parameters (infra/README.md step 14). Free/Pro limits live
  in `app/plans.py` (`has_pro`, `require_pro`/`ProUser`, 402 when Pro is needed); new Pro
  features that store data go through it. Nothing is limited until billing is on for the account.
- **Your data** (`backend/app/routers/account.py`, Settings > Your data): `GET /api/me/export`
  (JSON; the app makes the CSV in `src/lib/export.ts`, in the phone's time zone) and
  `DELETE /api/me` (email typed again; deletes the Stripe customer first, which cancels any
  subscription, then the account, relying on ON DELETE CASCADE). A new table that stores
  someone's data needs `ondelete="CASCADE"` to `app_user` (`test_account.py` checks every one)
  and a place in the export.
- **Passkeys** (migration 0013, Grant 2026-12-03): sign-in with Face ID / fingerprint /
  screen lock via WebAuthn, alongside email codes (never instead of them). Backend is
  py_webauthn only (`app/passkeys.py`, routes in `app/routers/passkeys.py`); the frontend uses
  the browser API directly (`src/lib/passkeys.ts`, no npm package). Passkeys are bound to
  `PASSKEY_RP_ID` and `PASSKEY_ORIGINS`, which default to APP_URL's host and origin (in dev and
  test, `localhost` and :5180/:5190), so production needs no new settings; a passkey made on one
  domain never works on another. Sign-in screen: a "Sign in with a passkey" button and the email
  field's keyboard suggestions (conditional mediation). Home offers one once after an email-code
  sign-in (`PasskeyOffer.vue`), Settings > Passkeys manages them. pytest uses a software
  authenticator; Playwright uses Chrome's virtual authenticator.
- **Signing out everywhere** (migration 0027): `python -m app.sign_out <email>` in `backend/` (against
  prod the same way as the beta script; Grant runs it) ends every sign-in, for a lost phone. It sets
  `app_user.tokens_valid_after`, checked in `current_user`. Passkeys aren't removed.
- **Supersets** (migration 0024, Grant 2026-12-22): exercises in a routine done in turns, with a
  number of rounds. Grouping is `src/lib/superset.ts`; which comes next is `routineSteps` /
  `nextStep` in `src/lib/workout.ts`, counting rounds waiting offline too. Every link into a run
  comes from `stepLink`, which adds `&superset=`; with it, the exercise screen logs one round. Each
  round joins **one growing entry** per exercise (Grant's call, over one entry per round) in
  `_superset_round` (`app/routers/exercises.py`), so history and records compare whole exercises.
- **Rest alerts** (migration 0023, Grant 2026-12-22): Settings > Rest between sets > "Alert when
  your phone is locked", Free, one switch per device. `src/lib/push.ts` tells the API about each
  rest, `app/push.py` waits it out on an SQS delay queue (15 minutes at most per message; a
  thread in dev) and sends an empty Web Push, and `public/push-sw.js` (imported into the service
  worker) holds the words. The queue's messages arrive at `POST /events` through the Lambda Web
  Adapter, signed because they carry no origin secret. Keep the push empty: the Privacy Policy says so.
  Off, and hidden, without `VAPID_PRIVATE_KEY` (infra/README.md step 15). Vite's dev server has no
  service worker, so try it on a build (`npm run build && npm run preview`).
- **Job queue** (`app/jobs.py`, 2026-12-24): sign-in emails, Stripe events and the Pro welcome go on the
  SQS queue `pumpmap-jobs` and come back to the same function at `POST /events`
  (`app/routers/events.py`). A new kind of job is a `@jobs.handler` that raises to be retried and is
  safe to repeat; the caller does the work itself when `enqueue` returns False (dev, tests, SQS down).
  Both queues send through `app/sqs.py`, which signs its own request: boto3 took seconds to load on a
  new Lambda copy, so it's no longer installed. A retry logs a warning, giving up logs a traceback (which emails
  Grant). Failed jobs wait in `pumpmap-jobs-failed` (infra/README.md step 18).
- **Body stats** (migration 0014, Grant 2026-12-08): weight, body fat % and height are consumer
  health data, so they're opt-in, Free, and never in logs or emails. The API stores nothing until
  the person agrees (`body_stats_consent_at` / `_version`), and turning them off deletes them all.
  The consent wording lives in `BodyStatsConsent.vue`; changing what it promises means bumping
  `CONSENT_VERSION` (`src/lib/body-stats.ts`) and `BODY_STATS_CONSENT_VERSION` (`schemas.py`)
  together, so everyone is asked again, and updating the Consumer Health Data Notice
  (`pages/legal/health-data.html`, linked from the landing page footer as the Act asks) and its
  effective date in the same change. The screen shows a week, month or year at a time
  (`src/lib/periods.ts`). BMI is worked out on the phone (`bmiSeries`), never stored or sent, and shown
  without a category (Grant, 2026-12-28); the notice says so.
- Production lives in `infra/` (registry, api and web stacks in us-west-2; step-by-step in
  `infra/README.md`). All IAM is in the registry stack, which only Grant deploys as root; GitHub's
  role can't change IAM. The API connects to Neon as `pumpmap_app` (migration 0004, renamed in 0009), never the
  owner. Secrets are NoEcho api-stack parameters; deploys keep their values.
- The web app is served by the Cloudflare Worker `pumpmap-edge` (`cloudflare/edge/worker.js`,
  pasted into the dashboard) at pumpmap.app: `/api/*` goes to
  the Lambda Function URL with the origin secret and `X-Client-IP`, everything else to the S3
  bucket from `infra/web.yaml`. `/api/catalog/<version>` (the shared exercise catalog) is kept
  in Cloudflare's cache: a catalog change makes a new version, never a purge (docs/PERFORMANCE.md).
  `/api/shared-routines/<token>` and the `/r/` previews share a copy kept for 60 seconds (`EDGE_CACHE`
  in `app/routers/shares.py`): the longest a turned-off link can still be seen, so don't raise it.
  Per-user data never goes in that cache. Worker changes need Grant to paste and deploy them.
- **Error emails** (`infra/alerts.yaml`, stack `pumpmap-alerts`, Grant deploys it): alarms on a logged
  traceback, a 5xx, Lambda's own errors, and a job waiting in `pumpmap-jobs-failed`. Anything logged with `log.exception` emails Grant, so
  keep it for things worth waking up to; use `log.warning` for expected failures.
  `tests/test_alerts.py` ties the patterns to the real log output. The address never goes in the repo.
- **Rate limits** (Grant, 2026-12-23): a Cloudflare rule blocks an IP address over 150 API requests in 10
  seconds (dashboard only, infra/README.md step 17); sign-in code, passkey and share link limits count
  rows in Postgres. No Redis until something measured needs it (docs/PERFORMANCE.md, "Capacity").
- **Tests ship with the feature, not after it** (Grant, 2026-12-01). Every change adds or updates:
  - API behavior: pytest in `backend/tests/` (real Postgres).
  - Logic: `frontend/src/lib/*.test.ts` (vitest, Node).
  - A component's behavior: `frontend/src/components/*.test.ts` (Vue Test Utils + happy-dom).
  - A user-facing flow: Playwright in `frontend/e2e/` (see its README), using roles and labels.
- Before pushing: `ruff check . && ruff format --check . && pytest` in `backend/` (pytest needs
  the local test database below), and `npm test && npm run build && npm run e2e` in
  `frontend/` (e2e uses the same test database; don't run both at once). CI
  (`.github/workflows/checks.yml`) runs all of it on every pull request (jobs api, image, web and e2e),
  and the deploys run their share again on `main` as their gate. Changes still reach `main`
  through a PR, docs included.
- **The test database is local** (Grant, 2026-12-10): Postgres 18 in Docker, the same image as CI.
  Start Docker Desktop, then `docker compose up -d --wait` in the repo root (`compose.yaml`); it
  keeps its data in memory and the tests rebuild it. `TEST_DATABASE_URL` in `backend/.env` points at it.
  pytest takes about 20 s and e2e about 40 s (pytest took 12 min against Neon). Both refuse a
  database whose name doesn't end in `_test` or `_e2e` (`backend/tests/db_guard.py` and
  `frontend/scripts/test-db.ts`, the same rule twice), so a wrong URL can't wipe a real one.
- The API runs on AWS Lambda as a container image (Lambda Web Adapter + uvicorn, ARM64,
  us-west-2 next to Neon) behind a Function URL, with Cloudflare in front. Keep the app
  host-agnostic (no Lambda-specific code), so the same image can move to Fargate or Fly.io.
- **Static pages** (`frontend/pages/`, Grant 2026-12-02): the knowledge base at `/help/<slug>/`
  now, the legal pages later. HTML fragments filled from `pages/site.config.json` and listed in
  `pages/sections.json`, rendered by `pages/render.ts` and served/built by the Vite plugin in
  `pages/plugin.ts` (ported from Setups.Bike's legal build). A TODO value, a heading without an
  id or a broken link fails the build. They're files in S3, not app routes: the service worker's
  `navigateFallbackDenylist` must include them. When a feature changes how something works,
  update its article in the same change (see the style guide).
- **Landing page** (`frontend/pages/landing.html`, 2026-12-03): the pitch signed-out visitors
  get at `/`. It's plain HTML put into `index.html` at build (`pages/plugin.ts`), filled and
  link-checked like the other pages, so search engines and link previews read it. An inline
  script in `index.html` hides it before the first paint for anyone signed in or at any other
  address (`html.in-app`); `src/lib/landing.ts` and `App.vue` keep that right afterwards, make its
  `data-app-link` links move within the app, wire its install button, and run the hero's
  slideshow of screenshots. Styles are the
  `.landing` rules in `src/style.css`. Its screenshots (`public/landing/`, light and dark) come
  from the real app with made-up data: `npm run landing:shots` in `frontend/` (same test
  database as e2e); look at them before committing. When a feature it describes changes, update
  its copy, and retake the shots when those screens change.
- **Legal pages** (`frontend/pages/legal/`, Grant 2026-12-03): the Privacy Policy is live; the
  Terms and Refunds are drafts (`"draft": true` in `pages/sections.json`: a "not in effect"
  banner, noindex, out of the sitemap) until the tax / merchant-of-record decision before launch.
  Keep them true in the same change as the code (the PR template asks): anything that alters
  what data is collected or kept, who processes it, the emails sent (marketing, tracking), Free
  vs Pro, prices, billing, refunds or the countries served updates the page and its effective
  date. Numbers they quote come from the code (`pages/values.ts`: prices and the Free limit from
  `src/lib/prices.ts`, sign-in and log retention read from the backend and `infra/` source), and
  the build fails if one can't be found or the app and API disagree on the Free limit.
- **North America only** (Grant, 2026-12-03, as on Setups.Bike): the `pumpmap-edge` Worker
  refuses visitors outside the US, Canada and Mexico (`geoBlock`), except the legal pages,
  crawlers and Stripe's webhook. The policies say the same, and `render.test.ts` checks they match.
- **Navigation** (Grant, 2026-12-02): every screen is in `frontend/src/routes.ts` with
  `meta.screen` and `meta.back` (the screens its Back may return to). Back means "up a level"
  and only uses the shared `BackButton` (`lib/back.ts`); never write a screen's own Back.
  `routes.test.ts` fails if Back could loop or `docs/NAVIGATION.md` is stale. When planning a
  new screen, add its route and Back rule first and run `npm run nav:diagram` in `frontend/`.
- **Exercise demos** (Grant, 2026-12-17; replaced a 2D SVG figure): a rigged 3D mannequin
  (`frontend/src/assets/mannequin/`, CC0, source in its README), never photos, traced images or
  motion taken from videos. `src/lib/pose3d.ts` is the skeleton (joint angles, or hands and feet
  placed where a cue puts them) and the four views (`VIEWS`; a new one also needs the demo flag's check, `demo_flag_view`); `src/lib/mannequin.ts` aims the model's bones along it with
  three.js; `src/lib/demos.ts` holds the poses keyed by catalog name (no entry = steps only,
  from `backend/catalog/steps.json`), each with the cues it follows and their sources. A pose's `torso`, `roll` and `twist` place the pelvis; `curl`, `bend` and
  `wring` bend the spine above it (crunches, side bends, twists), and hands in the torso's frame go with the chest. Every one
  of our own (not imported) exercises needs a demo or a `STEPS_ONLY` line saying why (the test
  fails otherwise), so a new catalog row comes with its demo or that reason. An exercise that a
  source or our own steps warn is hard on the body goes to `STEPS_ONLY`, never a demo (Grant,
  2026-12-23, for liability); ordinary form tips don't count. Dip and Muscle-Up are his exceptions.
  `demos.test.ts` runs every cue's check through the whole rep, plus names, joint limits and
  where the feet stand. `demo-motion.test.ts` plays every demo on the real model (`poser` in
  `mannequin.ts`, no WebGL needed) and fails on a joint that snaps or twists there and back, a hand
  sliding on a bar or handle, feet apart while hanging (Grant, 2026-12-22), and, from the first flagged
  demos (2026-12-23), a standing foot that slides, an ankle turned round on its shin, a palm pointing
  along its own forearm, a hand rolled on its forearm, or a machine's arm crossing to the other side of the fist. A twist is usually
  the `palm`: one that turns right round needs a middle direction. `demo-clash.test.ts` fails on any part
  of the body going over 2 cm into another or under the floor, or equipment (thin bars checked along their length, round or square) over 1 cm into the body, or a broad pad's edge over 2, on both builds; fix the
  pose, or give the reason in its `RESTS`. Passing isn't looking right: read a film strip of every new
  or changed demo too (`npm run poses:sheet -- --demo "Front Squat"`, and `--hips`; seven moments, then
  close-ups of the hands and feet: check those joint by joint, since Grant found a rolled wrist and a wrong ankle
  that the full-body pictures were too small to show). The renderer keeps both hands
  where they grip (`reachFor`) and both planted feet where they stand (`standAt`); `toes` is for a
  push-up or plank, `over` hooks a foot over a `roller` pad and turns it about that, and each armpit has a half-way bone added on load (`addHalfway`) so raised arms don't crumple it. Demos are grouped in `DEMO_BATCHES`, one batch per PR; look at every new
  or changed pose on its batch's contact sheet (`npm run poses:sheet -- <batch>` in `frontend/`,
  then open `pose-sheet-<batch>-light.png` and `-dark.png`) before it ships. The exercise's catalog muscles glow on the
  body (`src/lib/muscle-map.ts`: primaries in the accent colour, secondaries lighter, brightest
  mid-movement). `src/lib/muscle-detail.ts` draws the muscles as outlines on the model's rest pose,
  and the same outlines shape the body (grooves and bellies, in the shader; the `.glb` is unchanged)
  and bound the glow, so move a muscle there and both follow; check it on
  `npm run poses:sheet -- muscles`. `src/lib/body-build.ts` reshapes the skin into the second build
  (Settings > Body map figure > Wider hips) without moving a joint, so poses and cues
  serve both; its chest, abs, obliques and glutes have their own outlines and the rest are softer
  (`HIPS` in `muscle-detail.ts`, Grant 2026-12-23), so check a moved muscle on `muscles --hips` too; check a new or changed pose on it too (`npm run poses:sheet -- <batch> --hips`). The sheet also
  flags equipment sinking over 1 cm into the body (red line, and printed): fix the pose, or say why it stays. The renderer and three.js load
  only when a demo first opens and are cached then, not precached (`globIgnores` and the
  "demo" rule in `vite.config.ts`); `src/lib/demo-warmup.ts` fetches them when the phone is idle
  (signed in, a service worker in control, no data saver or 2G). Rendering stays on the phone
  for switchable views and bodies; prerendering to video is an optional Backlog card.
- **New-PR mannequin** (2026-12-24): a victory move of our own (never a game's or anyone's named dance)
  above "New PR!", drawn ahead of time, so no three.js there. The move is
  `frontend/scripts/celebration/move.ts`; `npm run celebration` in `frontend/` draws both builds
  (`pose-sheet-celebration.png`; look at it), and `-- --write` puts them in `src/assets/celebration/`.
  Run it after changing the move, the model or a build. The frame layout is `SHEET` in `src/lib/pr-move.ts`.
- **Body map art** (Grant, 2026-12-17; swapped in 2026-12-23): the flat body map is traced from the
  mannequin, one source for both. `npm run body:art` in `frontend/` draws the new art beside the
  current one (`pose-sheet-body-map.png`; look at it), and `-- --write` puts it in
  `src/lib/body-art.json`. Never edit that by hand. Run it after changing a muscle in
  `muscle-detail.ts` or a build in `body-build.ts` (`scripts/body-art/trace.test.ts` fails until you
  do), and retake the landing shots if the change shows there. The body map stays static SVG: no
  three.js on the summary or shared routine screens.
- **Flagged demos** (migration 0025, Grant 2026-12-22): beta testers can tick "This animation
  needs review" under a demo. `python -m app.demo_flags` in `backend/` lists open flags (against
  prod the same way as the beta script; Grant runs it), with the view, app build and note, never
  who. After a fix is live, `python -m app.demo_flags resolve "<exercise>"` clears them. The
  contact sheet shows only three moments per view, so draw a flagged demo's film strip (`--demo`).
- **Requested demos** (migration 0029, Grant 2026-12-24): people can tap "Request a demo" on an
  exercise without one, except those kept to their steps for safety (`canRequestDemo` in
  `lib/demos.ts`). `python -m app.demo_requests` lists the most asked for; once a demo is live,
  `python -m app.demo_requests clear "<exercise>"` deletes its requests.
- **Recaps** (Grant, 2026-12-31): the training summary's Month and Year tabs, Free. `GET /api/recap`
  (`app/recap.py`) adds everything up in SQL, by the same rules as `lifting.ts`, `summary.ts` and
  `body-weight.ts`. A change to how volume, records, warm-ups or body weight count goes in both, with a
  case in `backend/tests/data/recap_cases.json`, which pytest and vitest both check. The phone sends its
  time zone with the request; it isn't stored. An unfinished period compares with the same days of the
  one before (`recapRange` in `src/lib/recap.ts`). Nothing is cached (docs/PERFORMANCE.md).
- **Importing a log** (migration 0030, Grant 2026-12-28): Settings > Your data > Import from another app;
  Strong, Hevy and FitNotes CSVs, Free. The phone reads the file (`src/lib/import-file.ts`), matches names
  (`import-match.ts`: only sure matches, plus the `KNOWN` list) and sends entries, which `app/imports.py`
  saves on the job queue. An entry's `key` must never change for the same workout: it's what stops a second
  import from adding it twice. A name we don't have becomes a custom exercise (`exercise.from_app`) outside
  the Free limit, and is flagged so it can be made official: `python -m app.import_review`
  (`backend/catalog/README.md`; against prod the same way as the beta script; Grant runs it). Real export files are other people's logs:
  never commit one; test with small made-up rows.
- UI follows `docs/STYLE_GUIDE.md`.
- **Performance** (`docs/PERFORMANCE.md`, 2026-12-16): every API request logs one JSON line
  (`app/timing.py`: route template, ms, db_ms, queries, bytes, cold) and a `Server-Timing` header.
  Never add the user, a path with ids, the query string or the body to it (`test_timing.py`
  checks the fields). Speed changes are measured before and after with the k6 script in `bench/`
  (at most 4 virtual users against production) and the Logs Insights queries in that doc.
- `docs/HUMAN_IN_THE_LOOP.md` is for job applications and interviews (Grant, 2026-12-03): log
  only calls that show engineering judgment there (direction, trade-offs, overruling the agent,
  bugs found and how repeats were prevented), not routine setup or configuration choices. One
  entry per story: a bug and the work to prevent it recurring go together. Credit Grant only for
  calls he made.
- Windows: Smart App Control blocks SQLAlchemy's compiled extension; see the README note.
