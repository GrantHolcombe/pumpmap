# Performance: how PumpMap is measured

The speed work (expanding the catalog, edge caching, Redis) is judged against numbers, not
feel. There are two sources, and they answer different questions:

| Source | What it measures | When |
| --- | --- | --- |
| **API timing logs** in CloudWatch | Every real request: per-route p50/p95, database time, cold starts | Always on |
| **k6 load test** (`bench/k6/baseline.js`) | A fixed, repeatable workload through Cloudflare, including the network | Before and after each speed change |

Results go in the table at the bottom and in `bench/results/`.

## API timing logs

`backend/app/timing.py` writes one JSON line per request to the Lambda's log group
(`/aws/lambda/pumpmap-api`, kept 30 days):

```json
{"type": "request", "method": "GET", "route": "/api/exercises", "status": 200, "ms": 41.2,
 "db_ms": 18.9, "db_queries": 2, "bytes": 16384, "cold": false}
```

- `route` is the route's template (`/api/workouts/{workout_id}`), never the real path, so no ids
  are logged. Nothing about the user, the query string or the body is ever in the line
  (`tests/test_timing.py` checks the exact fields).
- `ms` is time inside the API, from the request arriving at uvicorn to the response finishing.
  It doesn't include Lambda's cold start (the `REPORT` line's `Init Duration`) or the network.
- `db_ms` is time spent executing queries against Neon, `db_queries` how many ran.
- `cold` is true on a Lambda copy's first real request (the adapter's `/api/health` readiness
  check comes before it and doesn't count). That request opens the first Neon connection.
- The same numbers come back in a `Server-Timing: app;dur=…, db;dur=…` header, which the browser's
  network tab and k6 read.

### Logs Insights queries

CloudWatch > Logs Insights, log group `/aws/lambda/pumpmap-api`, pick the time range, paste.

**Per-route latency** (the main one):

```
filter type = "request" and route != "/api/health"
| stats count(*) as n, pct(ms, 50) as p50, pct(ms, 95) as p95, pct(ms, 99) as p99,
        pct(db_ms, 50) as db_p50, pct(db_ms, 95) as db_p95, avg(db_queries) as queries,
        avg(bytes) as avg_bytes
  by method, route
| sort n desc
```

**How much of the time is the database:**

```
filter type = "request" and route != "/api/health"
| stats sum(db_ms) / sum(ms) * 100 as db_share_pct, pct(db_ms, 95) as db_p95 by route
| sort db_share_pct desc
```

**Cold starts** (Lambda's own report lines):

```
filter @type = "REPORT"
| stats count(*) as invocations, count(@initDuration) as cold_starts,
        pct(@initDuration, 50) as init_p50, pct(@initDuration, 95) as init_p95,
        pct(@duration, 95) as duration_p95
```

**Errors by route:**

```
filter type = "request" and status >= 500
| stats count(*) by route, status
```

### Cache hit rate

Nothing is cached at the edge yet: every `/api/*` request goes to Lambda (Cloudflare reports
them as `DYNAMIC`), so the baseline hit rate is 0%. The edge-cache cards add caching and, with
it, the hit rate (Cloudflare dashboard > Caching, filtered to the cached paths).

## k6 load test

`bench/k6/baseline.js` repeats what opening the app costs: health, `/api/me`, the exercise
list, recent exercises, today's logs, this week's workouts, routines and one exercise's history,
then 1–3 s of reading. It only reads (GETs), so it changes no data.

**Production limit:** the Lambda runs at most 5 copies at once (`ReservedConcurrency` in
`infra/api.yaml`). The script refuses more than 4 virtual users against anything but
localhost, so real visitors always have a copy free.

### Running it

1. Install k6 once: `winget install GrafanaLabs.k6` (it's in `C:\Program Files\k6`; open a new
   terminal so it's on the PATH).
2. Sign in at pumpmap.app, open the browser's dev tools console and run
   `JSON.parse(localStorage["pumpmap.session"]).token`. Use an account with some history (your
   own is fine: the test only reads). Put the token in the terminal, never in a file or chat:

   ```powershell
   $env:PUMPMAP_TOKEN = "<token>"
   ```

3. From the repo root:

   ```powershell
   k6 run bench/k6/baseline.js -e LABEL=baseline
   ```

   Defaults: 4 virtual users for 5 minutes against https://pumpmap.app. Override with
   `-e VUS=2`, `-e DURATION=1m` or `-e BASE_URL=http://localhost:8000` (local runs go to the Neon
   `dev` branch from your home connection, so their numbers aren't comparable with production's).

4. It prints a per-route table and writes `bench/results/<label>-<date>.json` (numbers only, no
   token). Commit that file with the results table below.

The columns: `p50`/`p95`/`p99` are what k6 saw (network + Cloudflare + Lambda); `server` is the
API's own time from `Server-Timing`; `db` is the database's share of that; `KB` is the response
before compression.

Run it at a quiet time, and run it twice: the first minute includes cold starts.

## Results

| Run | Date | `/api/exercises` p50 / p95 (k6) | server p95 | payload | Notes |
| --- | --- | --- | --- | --- | --- |
| baseline | | | | | ~90 catalog exercises |
| after free-exercise-db | | | | | ~900 exercises |
| after edge caching | | | | | |
