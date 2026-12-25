// Load test: what opening PumpMap costs, per route. Read-only (GETs), so it changes no data.
// How to run it and how to read the results: docs/PERFORMANCE.md.
//
//   $env:PUMPMAP_TOKEN = "<a session token>"   # never commit it or paste it in chat
//   k6 run bench/k6/baseline.js -e LABEL=baseline
//
// Production's Lambda runs at most 10 copies at once (ReservedConcurrency in infra/api.yaml), so
// against production this refuses more than 4 virtual users: real visitors keep a copy free.

import http from "k6/http";
import { check, fail, sleep } from "k6";
import { Rate, Trend } from "k6/metrics";

const BASE_URL = (__ENV.BASE_URL || "https://pumpmap.app").replace(/\/$/, "");
const TOKEN = __ENV.PUMPMAP_TOKEN;
const LABEL = __ENV.LABEL || "run";
const VUS = Number(__ENV.VUS || 4);
const DURATION = __ENV.DURATION || "5m";
const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(BASE_URL);
const PROD_MAX_VUS = 4;

// Each one is a k6 "name" tag, the same template the API logs, so k6 and CloudWatch line up.
const ROUTES = [
  "/api/health",
  "/api/me",
  "/api/exercises/mine",
  "/api/catalog/{version}",
  "/api/exercises/recent",
  "/api/logs",
  "/api/workouts",
  "/api/routines",
  "/api/exercises/{exercise_id}/logs",
];

// Server-side time from the API's Server-Timing header, so network time can be told apart.
const appMs = new Trend("server_app_ms", true);
const dbMs = new Trend("server_db_ms", true);
// Response size before compression (what the API builds; Cloudflare gzips it on the way out).
const bodyBytes = new Trend("body_bytes");
// Share of catalog requests Cloudflare answered from its cache (X-Edge-Cache, worker.js).
const edgeHits = new Rate("edge_cache_hit");

const thresholds = {};
// An empty threshold per route makes k6 keep that route's numbers in the summary.
for (const route of ROUTES) {
  for (const metric of ["http_req_duration", "server_app_ms", "server_db_ms", "body_bytes"]) {
    thresholds[`${metric}{name:${route}}`] = [];
  }
}
thresholds.checks = ["rate>0.99"];
thresholds.edge_cache_hit = [];

export const options = {
  scenarios: {
    open_the_app: { executor: "constant-vus", vus: VUS, duration: DURATION },
  },
  thresholds,
  summaryTrendStats: ["count", "med", "p(95)", "p(99)", "max"],
  userAgent: "pumpmap-bench (k6)",
};

export function setup() {
  if (!TOKEN) fail("Set PUMPMAP_TOKEN first (docs/PERFORMANCE.md says where to find it).");
  if (!LOCAL && VUS > PROD_MAX_VUS) {
    fail(`At most ${PROD_MAX_VUS} virtual users against ${BASE_URL} (Lambda's limit is 5).`);
  }
  const res = http.get(`${BASE_URL}/api/exercises/recent`, { headers: auth() });
  if (res.status !== 200) fail(`Token check failed: ${res.status} ${res.body.slice(0, 200)}`);
  const recent = res.json();
  // The first exercise this account logged recently, else any catalog exercise.
  let exerciseId = recent.length ? recent[0].exercise.id : null;
  if (exerciseId === null) {
    const { catalog } = http.get(`${BASE_URL}/api/exercises/mine`, { headers: auth() }).json();
    exerciseId = http.get(`${BASE_URL}/api/catalog/${catalog}`).json()[0].id;
  }
  return { exerciseId };
}

function auth() {
  return { Authorization: `Bearer ${TOKEN}` };
}

function get(path, name, headers = auth()) {
  const res = http.get(`${BASE_URL}${path}`, { headers, tags: { name } });
  check(res, { [`${name} is 200`]: (r) => r.status === 200 });
  const timing = res.headers["Server-Timing"] || "";
  const app = /app;dur=([\d.]+)/.exec(timing);
  const db = /db;dur=([\d.]+)/.exec(timing);
  if (app) appMs.add(Number(app[1]), { name });
  if (db) dbMs.add(Number(db[1]), { name });
  if (res.body) bodyBytes.add(res.body.length, { name });
  return res;
}

function range(days) {
  const end = new Date();
  const start = new Date(end.getTime() - days * 24 * 3600 * 1000);
  return `start=${encodeURIComponent(start.toISOString())}&end=${encodeURIComponent(end.toISOString())}`;
}

// One iteration is what the app asks for when someone opens it and looks at one exercise,
// then a few seconds of reading before the next.
export default function (data) {
  get("/api/health", "/api/health", {});
  get("/api/me", "/api/me");
  // The exercise list: your part, then the shared catalog it names (no sign-in, edge-cached).
  // A phone keeps the catalog offline and skips this most times; k6 asks every time.
  const { catalog } = get("/api/exercises/mine", "/api/exercises/mine").json();
  const shared = get(`/api/catalog/${catalog}`, "/api/catalog/{version}", {});
  edgeHits.add(shared.headers["X-Edge-Cache"] === "HIT");
  get("/api/exercises/recent", "/api/exercises/recent");
  get(`/api/logs?${range(1)}`, "/api/logs");
  get(`/api/workouts?${range(7)}`, "/api/workouts");
  get("/api/routines", "/api/routines");
  get(`/api/exercises/${data.exerciseId}/logs`, "/api/exercises/{exercise_id}/logs");
  sleep(1 + Math.random() * 2);
}

function stat(metrics, metric, route, key) {
  const m = metrics[`${metric}{name:${route}}`];
  return m && m.values[key] !== undefined ? Math.round(m.values[key] * 10) / 10 : null;
}

// Writes bench/results/<label>-<date>.json (per-route numbers only, no token) and prints a table.
export function handleSummary(data) {
  const rows = ROUTES.map((route) => ({
    route,
    count: stat(data.metrics, "http_req_duration", route, "count"),
    p50_ms: stat(data.metrics, "http_req_duration", route, "med"),
    p95_ms: stat(data.metrics, "http_req_duration", route, "p(95)"),
    p99_ms: stat(data.metrics, "http_req_duration", route, "p(99)"),
    server_p50_ms: stat(data.metrics, "server_app_ms", route, "med"),
    server_p95_ms: stat(data.metrics, "server_app_ms", route, "p(95)"),
    db_p50_ms: stat(data.metrics, "server_db_ms", route, "med"),
    db_p95_ms: stat(data.metrics, "server_db_ms", route, "p(95)"),
    kb: Math.round((stat(data.metrics, "body_bytes", route, "med") || 0) / 102.4) / 10,
  }));
  const report = {
    label: LABEL,
    at: new Date().toISOString(),
    base_url: BASE_URL,
    vus: VUS,
    duration: DURATION,
    requests: data.metrics.http_reqs.values.count,
    failed_rate: data.metrics.http_req_failed.values.rate,
    edge_cache_hit_rate: data.metrics.edge_cache_hit ? data.metrics.edge_cache_hit.values.rate : null,
    routes: rows,
  };
  const day = report.at.slice(0, 10);
  const header = "route | n | p50 | p95 | p99 | server p50 | server p95 | db p50 | db p95 | KB";
  const table = [header, header.replace(/[^|]/g, "-")]
    .concat(
      rows.map((r) =>
        [r.route, r.count, r.p50_ms, r.p95_ms, r.p99_ms, r.server_p50_ms, r.server_p95_ms, r.db_p50_ms, r.db_p95_ms, r.kb].join(" | "),
      ),
    )
    .join("\n");
  return {
    [`bench/results/${LABEL}-${day}.json`]: JSON.stringify(report, null, 2) + "\n",
    stdout: `\n${LABEL}: ${report.requests} requests, ${(report.failed_rate * 100).toFixed(2)}% failed\n\n${table}\n`,
  };
}
