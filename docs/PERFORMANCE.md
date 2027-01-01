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
- `ms` is time inside the API, from the request arriving at uvicorn to the last byte of the
  response. It doesn't include Lambda's cold start (the `REPORT` line's `Init Duration`) or the
  network. Until 2026-12-16's fix it ran to the end of the call instead, which on Lambda can come
  only after the copy wakes up for the next request, so `ms` logged before then is inflated
  (p95 in seconds). Use `Server-Timing` numbers from that day's baseline.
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

### What broke

For an alert email (`infra/alerts.yaml`; setup in [infra/README.md](../infra/README.md), step 16).
Set the time range around the email. Newest first:

```
filter @message like /Traceback \(most recent call last\)|unreadable job|Exception in ASGI application|Task timed out|Runtime\.|Error:/
    or (type = "request" and status >= 500)
| fields @timestamp, @message, @logStream
| sort @timestamp desc
| limit 100
```

A traceback can be spread over many log events. To read all of one, open its `@logStream` at that time.

### Exercise demos that can't be shown

Not speed, but the same logs: `backend/app/routers/demos.py` writes one line per outcome per visit
when someone opens a demo. It says nothing about who or which exercise.

```json
{"type": "demo", "outcome": "no-3d", "webgl2": false, "os": "iOS", "os_version": "18.6",
 "browser": "Safari", "browser_version": "26.1", "build": "8797b14"}
```

`outcome` is `shown`, `no-3d` (WebGL 2 off or missing; Lockdown Mode on an iPhone does this),
`download`, `unreadable` (the browser is too old for the code) or `other`. Offline failures aren't
sent. Trust `browser_version` over `os_version`: Android always says 10, and iOS 26 and later says
18.x. An app on an iPhone's Home Screen leaves its browser version out.

**How often, and why:**

```
filter type = "demo"
| stats count(*) as visits by outcome
| sort visits desc
```

**On which browsers:**

```
filter type = "demo" and outcome != "shown"
| stats count(*) as visits by outcome, os, os_version, browser, browser_version, build
| sort visits desc
```

The still-picture fallback (prerendered start and end poses) is only worth building if `no-3d` and
`unreadable` turn out to be common here (Grant, 2026-12-22).

### Cache hit rate

Two public responses are kept in Cloudflare's cache by the `pumpmap-edge` Worker, and both say
`X-Edge-Cache: HIT` or `MISS`. Everything else under `/api/*` always goes to Lambda.

| Path | Kept for | How it stays right |
| --- | --- | --- |
| `/api/catalog/{version}` | a year | a change makes a new URL, so nothing is purged |
| `/api/shared-routines/{token}` and the `/r/{token}` previews (one copy) | 60 seconds | time limit, plus a local purge when a link is turned off |

## k6 load test

`bench/k6/baseline.js` repeats what opening the app costs: health, `/api/me`, the exercise
list, recent exercises, today's logs, this week's workouts, routines and one exercise's history,
then 1–3 s of reading. It only reads (GETs), so it changes no data.

**Production limit:** the Lambda runs at most 10 copies at once (`ReservedConcurrency` in
`infra/api.yaml`), 4 of which its queues can take. The script refuses more than 4 virtual users against anything but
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

### Capacity test

`bench/k6/capacity.js` finds the breaking point, to size the rate limits from. It sends 25 requests a
second, steps up to 300 (30 seconds each, under 5 minutes in all, about 32,000 requests), and stops by
itself once 10% of a step fails. The mix is `baseline.js`'s signed-in GETs, so it changes no data.

AWS refuses more than 10 requests a second per reserved copy on a Function URL
([docs](https://docs.aws.amazon.com/lambda/latest/dg/urls-configuration.html)), whatever the API could
do: 100 a second at the normal 10 copies, 250 at 25.

Run it at a quiet time; real visitors share what's left. Turn off Cloudflare's rate limiting rule first
(infra/README.md, step 17) and back on afterwards, or it blocks the test. `baseline.js` at 4 virtual users
sends about 120 requests in 10 seconds, just under the rule's 150.

1. In CloudShell (us-west-2), raise the limit:

   ```bash
   aws lambda put-function-concurrency --function-name pumpmap-api --reserved-concurrent-executions 25
   ```

2. With `PUMPMAP_TOKEN` set as above: `k6 run bench/k6/capacity.js -e CONCURRENCY=25`
3. **Put it back straight away:** the same command with `10`, the value in the stack, so nothing drifts.
   Don't deploy the API in between.

In the table, `refused_429` means Lambda said no, `errors_5xx` that the API or Neon broke, and `not_sent`
that this computer couldn't keep up (then the step doesn't count).

## Results

| Run | Date | `/api/exercises` p50 / p95 (k6) | server p50 / p95 | payload | Notes |
| --- | --- | --- | --- | --- | --- |
| baseline | 2026-12-16 | 103.5 / 124.3 ms | 15.4 / 23.2 ms | 17.3 KB | ~90 catalog exercises |
| after free-exercise-db | 2026-12-16 | 225.5 / 359.6 ms | 93.1 / 121.0 ms | 198.6 KB | 727 catalog exercises (PR #71) |
| after one-pass list rows | 2026-12-16 | 147.1 / 221.2 ms | 26.3 / 42.6 ms | 198.8 KB | no Pydantic model per row (PR #75) |
| after edge caching | 2026-12-16 | 110.5 / 128.3 ms | 18.4 / 26.9 ms | 1.5 KB | `/api/exercises/mine`; catalog from the edge, 44.7 / 64.7 ms, 189.8 KB (PR #77) |

### Baseline, 2026-12-16

4 virtual users for 5 minutes against https://pumpmap.app: 3,185 requests, none failed
(`bench/results/baseline-2026-12-16.json`). Times in ms; "server" is the API's own time
(`Server-Timing`), "db" the part of it spent in Neon; queries per request from CloudWatch.

| Route | p50 | p95 | p99 | server p50 / p95 | db p50 / p95 | queries | KB |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `/api/health` | 82.7 | 101.8 | 268.0 | 1.1 / 1.5 | 0 / 0 | 0 | 0 |
| `/api/me` | 93.9 | 113.3 | 238.9 | 8.2 / 15.7 | 3.3 / 4.7 | 1 | 0.5 |
| `/api/exercises` | 103.5 | 124.3 | 201.2 | 15.4 / 23.2 | 5.5 / 12.6 | 2 | 17.3 |
| `/api/exercises/recent` | 138.0 | 171.7 | 299.0 | 49.8 / 60.9 | 34.2 / 43.4 | **11** | 4.5 |
| `/api/logs` (one day) | 100.6 | 121.2 | 185.0 | 13.8 / 21.1 | 6.5 / 14.1 | 2 | 0 |
| `/api/workouts` (one week) | 185.9 | 218.7 | 339.9 | 96.0 / 114.2 | 69.0 / 81.7 | **21** | 12.5 |
| `/api/routines` | 107.1 | 131.3 | 162.4 | 20.4 / 27.3 | 11.0 / 17.2 | 4 | 2.6 |
| `/api/exercises/{exercise_id}/logs` | 103.7 | 123.4 | 152.5 | 19.3 / 27.7 | 11.0 / 17.3 | 4 | 0.2 |

What it says:

- **The floor is about 80 ms**, and it isn't the API: `/api/health` takes 1 ms in the API and
  83 ms end to end. That's the network, Cloudflare and the Lambda Function URL. Most routes spend
  less than a quarter of their time in the API.
- **`/api/workouts` and `/api/exercises/recent` run a query per item** (21 and 11 queries a
  call), which is where their database time goes. Loading the items in one query is the cheapest
  speed-up on the board and needs no new infrastructure. `/api/logs` had the same problem; it
  only showed 2 queries because the benchmark's day was empty. Fixed 2026-12-16: each run's
  entries, routines and exercises now load together, and `backend/tests/test_query_counts.py`
  fails if any of these routes runs more queries with more data (before the fix, the test's
  data took `/api/workouts` from 7 to 27 queries; now it's 8 either way). k6 rerun: below.
- **Cold starts:** 3 in 3,185 requests, Init Duration p50 4.5 s (max 5.5 s). What the first
  request on a new copy adds (the first Neon connection) needs the fixed `ms`: next run. Peak
  memory 189 MB of 512.
- **The exercise list is 17.3 KB** for about 90 exercises, before compression. The
  free-exercise-db import (about 900) is the next measurement. Since this run each row also
  carries `logged` (your entry count, for Favorites and search ranking) from a grouped count
  joined into the same query, so still 2 queries; the import's run measures both together.

### After the N+1 fix, 2026-12-16 (PR #66)

The same run, 4 virtual users for 5 minutes, right after the deploy: 3,121 requests, one failed
(a timeout on the home connection, not the API) (`bench/results/n-plus-one-2026-12-16.json`).
Only the three routes the fix touched; the others moved by a few ms either way, which is noise.

| Route | k6 p50 / p95 | server p50 / p95 | db p50 / p95 | queries |
| --- | --- | --- | --- | --- |
| `/api/workouts` (one week) | 185.9 → **141.7** / 218.7 → **179.2** | 96.0 → **50.2** / 114.2 → **60.9** | 69.0 → **28.2** / 81.7 → **40.5** | 21 → **8** |
| `/api/exercises/recent` | 138.0 → **116.9** / 171.7 → **140.9** | 49.8 → **25.4** / 60.9 → **38.7** | 34.2 → **11.8** / 43.4 → **18.2** | 11 → **4** |
| `/api/logs` (one day) | 100.6 → 102.7 / 121.2 → 124.7 | 13.8 → 14.2 / 21.1 → 21.6 | 6.5 → 6.5 / 14.1 → 13.5 | 2 → 2 |

- **The API's own time halved** on both routes, and their database time dropped by 60–65%. Each
  query to Neon costs about 3 ms, so 13 fewer queries is about 40 ms.
- **End to end it's 20–45 ms**, because the ~80 ms network floor doesn't move. `/api/workouts`
  is still the slowest route, but now by 30 ms rather than 80.
- `/api/logs` didn't change because the benchmark's day is empty (2 queries either way). With
  entries it would have run one query per exercise; the query-count test covers that case.
- Query counts in production match `test_query_counts.py`'s pins exactly (8, 4, 4, 4).

### After the free-exercise-db import, 2026-12-16 (PR #71)

The same run, 4 virtual users for 5 minutes, right after the deploy that took the catalog from
98 to 727 exercises: 3,129 requests, none failed (`bench/results/free-exercise-db-2026-12-16.json`).
Compared with the run after the N+1 fix; the other routes moved by a few ms, which is noise.

| Route | k6 p50 / p95 | server p50 / p95 | db p50 / p95 | KB |
| --- | --- | --- | --- | --- |
| `/api/exercises` | 107.3 → **225.5** / 142.0 → **359.6** | 15.5 → **93.1** / 24.0 → **121.0** | 6.4 → 9.3 / 13.3 → 15.6 | 17.3 → **198.6** |

- **7.4× the rows cost 2.1× the time end to end** (p50 +118 ms) and **11.5× the bytes**. The
  phone gets it gzipped, about 12 KB (measured from the same rows on dev).
- **The database isn't the cost.** Its share went from 6 to 9 ms. The API's own time went from
  16 to 93 ms, so about 80 ms is Python building and serializing 727 rows (each row goes through
  `ExerciseOut` and then `ExerciseListOut`, both validated) on a 512 MB Lambda.
- The rest (k6 minus server: about 92 → 132 ms) is moving 200 KB through Lambda, Cloudflare and
  the network.
- **What to try, one change per run:** build the list rows without the double Pydantic pass
  (a cheap server-side win), then cache the catalog part at the edge (the "after edge caching"
  row), since it's the same for everyone and only `logged` is per person.


### After building the list rows in one pass, 2026-12-16 (PR #75)

The same run, 4 virtual users for 5 minutes, right after the deploy: 3,321 requests, none failed
(`bench/results/list-serialization-2026-12-16.json`). The only change was how `/api/exercises`
builds its rows: it selects the list's columns and serializes plain rows once, instead of
validating each row into `ExerciseOut` and again into `ExerciseListOut`. The JSON is byte-for-byte
the same (`tests/test_exercise_list.py` pins it to the models). Compared with the run after the
import; the other routes moved by up to 10 ms, which is noise.

| Route | k6 p50 / p95 / p99 | server p50 / p95 | db p50 / p95 | KB |
| --- | --- | --- | --- | --- |
| `/api/exercises` | 225.5 → **147.1** / 359.6 → **221.2** / 517.5 → **317.9** | 93.1 → **26.3** / 121.0 → **42.6** | 9.3 → 7.8 / 15.6 → 16.0 | 198.6 → 198.8 |

- **The API's own time fell 3.5×** (p50 93 → 26 ms). Outside the database it went from about
  84 to 19 ms, so the double validation was about 65 ms of it on a 512 MB Lambda. Locally the
  same change took the route's non-database time from 14.8 to 7.4 ms (median of 200 requests).
- **End to end, p50 dropped 78 ms and p95 138 ms.** What's left (k6 minus server: about
  121 ms) is mostly moving 200 KB through Lambda, Cloudflare and the network, which the edge
  caching card goes after next.
- Still 3 queries (`test_query_counts.py`).


### Edge-cached catalog, 2026-12-16 (PR #77)

The exercise list now comes in two parts, so the big, shared part can be cached:

- `GET /api/exercises/mine` (signed in, never cached at the edge): the catalog's current version,
  your custom exercises, how many entries you logged per catalog exercise and, since 2026-12-30, on
  how many of the last 90 days you logged each (ranks Favorites; same query). A few hundred
  bytes for most people, 4 queries (`test_query_counts.py`).
- `GET /api/catalog/{version}` (no sign-in, the same for everyone): the 727 catalog rows with
  `Cache-Control: public, max-age=31536000, s-maxage=31536000, immutable` and the version as its
  `ETag` (a conditional request gets a 304). The `pumpmap-edge` Worker keeps it in Cloudflare's
  cache (the Cache API, keyed by URL alone, never with a token) and marks responses
  `X-Edge-Cache: HIT` or `MISS`; the app's service worker keeps it offline (`CacheFirst`).

**Versioned URLs instead of purges.** The version is a hash of the catalog rows and the fields
they're sent with, computed in Postgres on each request (`catalog_version` in
`app/routers/exercises.py`, about 1 ms). Any change (a catalog sync, a rename, a retired exercise,
a new field) gives a new URL, so no copy anywhere is ever wrong and nothing needs purging. It's
computed from the rows rather than stored by the catalog sync, so a migration or a script that
edits catalog rows can't forget to bump it. An old version (an app that asked just before a sync)
gets a `307` to the current one, never cached.

`GET /api/exercises` still answers for app builds from before the split (the update prompt lets
an old build run for a while); it can go once those are gone.

The same run, 4 virtual users for 5 minutes, after the API deploy and the Worker (version
3b540dd8): 3,601 requests, none failed, and **every catalog request was an edge hit**
(`edge_cache_hit_rate` 1.0, `bench/results/edge-catalog-2026-12-16.json`). k6 asks for the
catalog every iteration, so its row is Cloudflare's own speed; a phone keeps it offline and
usually only asks for `mine`. Compared with `/api/exercises` after the one-pass rows:

| Route | k6 p50 / p95 / p99 | server p50 / p95 | db p50 / p95 | KB |
| --- | --- | --- | --- | --- |
| `/api/exercises` (before) | 147.1 / 221.2 / 317.9 | 26.3 / 42.6 | 7.8 / 16.0 | 198.8 |
| `/api/exercises/mine` | **110.5** / **128.3** / **142.2** | **18.4** / **26.9** | 10.6 / 18.0 | **1.5** |
| `/api/catalog/{version}` (edge) | **44.7** / **64.7** / **95.6** | none (HIT) | none | 189.8 |

- **The Lambda now sends 1.5 KB instead of 199 KB per list load**, and its time fell from 26.3 to
  18.4 ms at p50 (42.6 to 26.9 at p95). The catalog costs the API nothing once a data center
  has it.
- **A phone with the catalog cached waits 110 ms instead of 147 at p50, 128 instead of 221 at
  p95**: the slow tail was moving 200 KB out of Lambda.
- **A phone without it (first open, or the first open after a catalog change) is about the same
  as before:** `mine` then the catalog is two round trips, about 155 ms at p50 back to back. The
  win there is the p95 (about 193 ms against 221) and that it no longer touches the Lambda.
- **The database got slightly slower for this route** (p50 7.8 to 10.6 ms): `mine` runs 4 queries
  instead of 3, one of them the catalog fingerprint. It's still cheaper overall, because the
  serializing it replaced was the bigger cost; storing the version would save those ~3 ms at the
  price of a value that can go stale.
- **The catalog is 189.8 KB, not 198.8:** its rows no longer carry `logged` (`mine` sends counts
  only for exercises you've logged).
- The other routes were 5 to 12 ms slower than the previous run across the board (`/api/health`
  80 to 87 ms, `/api/me` 86 to 97), the same for routes this change didn't touch, so that's the
  network that evening; the comparisons above include it.

### Edge-cached shared routines, 2026-12-23

A link dropped in a group chat brings a burst of preview bots, and each one used to cost a Lambda
call when at most 5 can run at once. Now the previews (`/r/{token}`) and the page's own data
(`/api/shared-routines/{token}`) share one copy at the edge, so a burst costs about one call a minute
per data center. Requests that arrive together before the first answer is stored can each still
miss: the Cache API isn't documented to combine them.

**A time limit, with a purge as a bonus.** The catalog's versioned URLs don't work here, because
the link itself has to stay the same while the routine behind it changes. That leaves:

- **Purging on every change** can't be the guarantee. A Worker's `cache.delete` only reaches its own
  data center; a worldwide purge needs a Cloudflare API token to keep safe; and a request already on its
  way to the API can store the old answer just after the purge.
- **A 60-second limit** covers every kind of change (turned off, edited, routine or account deleted)
  with nothing to remember, and a minute is as good as an hour against a burst.
- **The purge is for the sharer:** turning a link off answers with `X-Edge-Purge`, and the Worker drops
  its data center's copy, so checking your own link shows it gone.

Adding the routine is a POST and never cached, so a turned-off link can't be added from the moment
it's off. 404s are kept too (an inactive link never becomes active); a 429 or a 5xx never is.

### Capacity, 2026-12-23

`bench/k6/capacity.js` with the Lambda raised from 5 copies to 25
(`bench/results/capacity-2026-12-23.json`; copies and cold starts from CloudWatch). Times in ms.

| Asked for | Answered | k6 p50 / p95 | server p50 / p95 | db p95 | refused |
| --- | --- | --- | --- | --- | --- |
| 25/s | 25/s | 86 / 109 | 19 / 38 | 17 | 0 |
| 50/s | 50/s | 88 / 106 | 21 / 34 | 17 | 0 |
| 100/s | 100/s | 90 / 110 | 22 / 35 | 17 | 0 |
| 150/s | 150/s | 91 / 109 | 22 / 35 | 18 | 0 |
| 200/s | stopped after a few seconds | 93 / 169 | 22 / 80 | 24 | 130 |

- **150 requests a second held with no slowdown**, on at most 9 copies in any minute before the last step.
- **Lambda gave way first, not Neon.** At 200 a second it started 10 more copies, which take about 6
  seconds each. All 25 were then taken, and Lambda refused 130 requests (429). No 5xx, and the
  database stayed fast.
- **So 200 a second isn't a proven ceiling:** the test's 10% rule stopped it during those cold
  starts. Whether it would have settled is unknown.
- **Production's real ceiling is 50 a second**, AWS's limit for a Function URL with 5 copies. The API
  handled three times that, so raising `ReservedConcurrency` is the first step if traffic grows.
  (Raised to 10 on 2026-12-25, so 100 a second, because the two queues can use 4 copies.)

### Monthly and yearly recaps, 2026-12-31

Measured before deciding whether `GET /api/recap` needs a cache or saved totals. On a PC against the
local test database, four per-set lifting days a week; the server's own times for one request, after
the first. Not Neon's numbers: check the route in the timing logs once it's live.

| History | Database, first version | Database, now | Response |
| --- | --- | --- | --- |
| 1 year (1,254 entries, 5,016 sets) | 21 ms | 15 ms | 15 KB |
| 5 years (6,258 entries, 25,032 sets) | 180 to 220 ms | 45 to 50 ms | 14 KB |

- **A month costs the same as a year**, because records need every earlier entry of each exercise.
- **The slow part was matching entries to weigh-ins** with a join on a range of days: 1.6 million
  comparisons for 5 years. Carrying each weigh-in forward by day first makes it a plain equality join.
- **No cache.** Saved totals would also have to be redone whenever an old entry or weigh-in changes.

### Cold starts, 2026-12-24

Production, from CloudWatch: Dec 17 up to the deploys that took boto3 out (PRs 147 and 148), against
the hours since. Seconds, p50 / p95. Total is Init plus the first request on the same copy.

| | copies | Init Duration | first request | total |
| --- | --- | --- | --- | --- |
| Before | 361 | 4.5 / 5.9 | 1.7 / 3.3 | 6.4 / 8.6 |
| After | 18 | 4.4 / 6.2 | 1.9 / 5.3 | 6.4 / 9.6 |

- **Taking boto3 out didn't change cold starts.** It was loaded on the first alert, not at start, so it
  only helped that request. 18 copies is a small sample, but the middle hasn't moved.
- **Opening the app can start several copies at once**, because Home sends its requests together.
- **The cause is missing bytecode.** Init was about 2.1 s until the deploy of `6949e9a` (2026-12-04),
  which swapped pip for uv in the `Dockerfile`, and about 4.4 s from that hour on. pip compiles
  packages to `.pyc` as it installs; uv doesn't unless told to. The image had no `.pyc` files at all,
  so every new copy compiled all its Python before it could answer.
- **The database is a small part:** queries take about 0.05 s of a usual first request. The rest is
  connecting, and code that loads or runs for the first time.

Measured on a laptop with the same `Dockerfile` (x86, 1 CPU to start, then the 0.29 CPU that 512 MB
gets; p50 of 4). Compare the rows; the seconds are not Lambda's.

| Image | start to healthy | first request |
| --- | --- | --- |
| Nothing compiled | 2.19 | 0.61 |
| Packages compiled (`UV_COMPILE_BYTECODE=1`) | 1.07 | 0.35 |
| Packages, Python's own library and `app/` compiled | 0.64 | 0.29 |
| The same, with 1 GB of memory (0.58 CPU after start) | 0.62 | 0.14 |

**The fix** (Grant, 2026-12-24): compile everything while the image is built, for about 95 MB more image.
CI's `image` job fails if starting the API compiles any file. 1 GB of memory waits until it's
clear whether this is enough.

**In production after the deploy** (PR 154): 8 requests at once for shared routines that don't exist,
which started 7 new copies. Seconds, p50 (slowest).

| | Init Duration | first request | total |
| --- | --- | --- | --- |
| Before (Dec 17 to 24, all routes) | 4.5 | 1.7 | 6.4 |
| After | 1.5 (1.6) | 0.8 (0.8) | 2.3 (2.5) |

- **About 4 seconds less wait on a new copy.** From a home connection the 8 requests took 1.8 to 3.0 s.
- **It's a small, kind sample:** one light route, minutes after a deploy. Real traffic will say more; the
  "Cold starts" query above shows it.
- **The very first copy of a new image is still slow** (6.4 s here), before Lambda has the image
  cached. No visitor waited for this one.
