# PumpMap

A lifting log built for the gym floor: find an exercise, log weight × reps × sets in a couple of
taps, see what you did last time, and chart every entry to keep progressive overload on track.

- **Sign in by email.** No passwords: the API emails a 6-digit one-time code.
- **Searchable catalog** of ~90 common gym exercises (barbell, dumbbell, machine, cable,
  bodyweight, kettlebell), filterable by equipment.
- **Fast logging.** The form starts from your last entry, so matching it is one tap and beating
  it is two.
- **Progress chart** per exercise: top weight, estimated 1RM (Epley) or volume, per day.
- **Installable PWA** (works from the home screen; the catalog is cached for weak gym signal).

## Stack

| Part | Tech |
| --- | --- |
| Frontend | Vue 3 + TypeScript, Vite, vue-router, Chart.js, vite-plugin-pwa (S3 later) |
| API | Python 3.14, FastAPI, SQLAlchemy 2, Alembic, PyJWT |
| Database | Postgres on [Neon](https://neon.tech) |
| Email | [Resend](https://resend.com) (in dev, codes print in the API console) |
| Hosting (planned) | API as an ARM64 container image on AWS Lambda (Function URL), frontend on S3, Cloudflare in front |
| CI | GitHub Actions: ruff + pytest against Postgres 18, container build + smoke test on ARM64, vitest + type-check + build |

```
frontend/   Vue PWA            backend/   FastAPI app, Alembic migrations, pytest
docs/       roadmap, database, style guide, performance, decisions log
bench/      k6 load test and its results
```

## Run it locally

Needs Python 3.13+, [uv](https://docs.astral.sh/uv/) (`winget install astral-sh.uv`), Node 24+
and a Postgres database (a free Neon project works).

**API** (port 8000):

```powershell
cd backend
uv sync --extra dev       # .venv with exactly the versions in uv.lock
copy .env.example .env    # then fill in DATABASE_URL and JWT_SECRET
.venv\Scripts\python -m alembic upgrade head
.venv\Scripts\python -m uvicorn app.main:app --reload --port 8000
```

API docs are at http://localhost:8000/docs. With no `RESEND_API_KEY`, sign-in codes print in
this console.

**Python dependencies** are locked in `backend/uv.lock`, which CI and the container image install
exactly, so a new release on PyPI can't change a build by surprise. To add or change one, edit
`pyproject.toml`, run `uv lock` (or `uv lock --upgrade-package <name>`), then `uv sync --extra dev`,
and commit both files; CI fails if they disagree. Dependabot opens one PR a week with updates.

**Web** (port 5180, proxies `/api` to :8000):

```powershell
cd frontend
npm install
npm run dev
```

**Container image** (what production runs: AWS Lambda through the Lambda Web Adapter):

```powershell
docker build -t pumpmap-api backend
docker run -p 8080:8080 -e ENV=dev -e DATABASE_URL=... -e JWT_SECRET=... pumpmap-api
```

The same image runs migrations and the catalog sync (`alembic upgrade head`,
`python -m app.catalog --apply`). CI builds it for ARM64 on every pull request and smoke-tests it
against Postgres.

**On a phone:** `npm run dev:phone` serves the app on your LAN (the Network URL it prints).
Plain HTTP off localhost means no service worker or install prompt; the rest works.

**Tests:** `npm test` in `frontend/`; `docker compose up -d --wait` for a throwaway
Postgres (the same image CI uses), then `pytest` in `backend/` with `TEST_DATABASE_URL` set as in
`.env.example`. The tests wipe their database, so they refuse one not named `*_test` or `*_e2e`.

> **Windows note:** if `import sqlalchemy` fails with *"An Application Control policy has blocked
> this file"* (Smart App Control), reinstall it without its compiled extension (again after any `uv sync` that updates it):
> `$env:DISABLE_SQLALCHEMY_CEXT=1; uv sync --extra dev --reinstall-package sqlalchemy --no-binary-package sqlalchemy`
Smart App Control can also block the `.exe` launchers a fresh `uv sync` writes to `.venv\Scripts`
(alembic, uvicorn), which is why the steps above use `python -m`.

## Docs

[Roadmap](docs/ROADMAP.md) · [Database](docs/DATABASE.md) · [Style guide](docs/STYLE_GUIDE.md) ·
[Human in the loop: decisions log](docs/HUMAN_IN_THE_LOOP.md)

---

Source shown for portfolio purposes. All rights reserved; see [LICENSE](LICENSE).
