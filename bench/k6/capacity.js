// Capacity test: how many requests a second the API holds, and what gives way first.
// Read-only (GETs), like baseline.js. How to run it safely: docs/PERFORMANCE.md, "Capacity test".
//
//   $env:PUMPMAP_TOKEN = "<a session token>"   # never commit it or paste it in chat
//   k6 run bench/k6/capacity.js -e CONCURRENCY=25
//
// It sends a fixed number of requests a second, whether or not the API keeps up, and steps that
// number up every 30 seconds. It stops by itself once 10% of a step's requests fail. CONCURRENCY is
// the Lambda's ReservedConcurrency while the test runs: raise it first, or this shuts real people
// out. AWS also refuses more than 10 requests a second per reserved copy on a Function URL, so
// 25 copies can't do better than 250.

import exec from "k6/execution";
import http from "k6/http";
import { fail, sleep } from "k6";
import { Counter, Rate, Trend } from "k6/metrics";

const BASE_URL = (__ENV.BASE_URL || "https://pumpmap.app").replace(/\/$/, "");
const TOKEN = __ENV.PUMPMAP_TOKEN;
const LABEL = __ENV.LABEL || "capacity";
const CONCURRENCY = Number(__ENV.CONCURRENCY || 0);
const STEPS = (__ENV.STEPS || "25,50,100,150,200,250,300").split(",").map(Number);
const STEP_SECONDS = Number(__ENV.STEP_SECONDS || 30);
const WARM_SECONDS = 20;
const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(BASE_URL);

// The signed-in requests that opening the app makes (baseline.js), without the ones Cloudflare
// answers from its cache. Taken in turn, so every step has the same mix.
const range = (days) => {
  const end = Date.now();
  const iso = (ms) => encodeURIComponent(new Date(ms).toISOString());
  return `start=${iso(end - days * 24 * 3600 * 1000)}&end=${iso(end)}`;
};
const ROUTES = [
  () => "/api/me",
  () => "/api/exercises/mine",
  () => "/api/exercises/recent",
  () => `/api/logs?${range(1)}`,
  () => `/api/workouts?${range(7)}`,
  () => "/api/routines",
  (data) => `/api/exercises/${data.exerciseId}/logs`,
];

const failed = new Rate("failed");
const okMs = new Trend("ok_ms", true);
const appMs = new Trend("server_app_ms", true);
const dbMs = new Trend("server_db_ms", true);
const refused = new Counter("refused_429"); // Lambda (or a rate limit) said no
const errors = new Counter("errors_5xx"); // the API or Neon broke
const lost = new Counter("no_answer"); // timed out or the connection failed

const scenarios = {
  // Starts every copy before measuring: a cold start takes seconds, and requests arriving
  // meanwhile would be refused and look like the limit.
  warm_up: {
    executor: "constant-vus",
    exec: "warmUp",
    vus: Math.max(CONCURRENCY, 1),
    duration: `${WARM_SECONDS}s`,
    gracefulStop: "10s",
  },
};
const thresholds = {};
STEPS.forEach((rate, i) => {
  const name = `rps_${rate}`;
  scenarios[name] = {
    executor: "constant-arrival-rate",
    exec: "one",
    rate,
    timeUnit: "1s",
    duration: `${STEP_SECONDS}s`,
    startTime: `${WARM_SECONDS + 10 + i * (STEP_SECONDS + 5)}s`,
    gracefulStop: "5s",
    preAllocatedVUs: Math.max(10, Math.ceil(rate / 2)),
    maxVUs: Math.max(20, rate * 2),
  };
  const tag = `{scenario:${name}}`;
  thresholds[`failed${tag}`] = [{ threshold: "rate<0.10", abortOnFail: true }];
  // An empty threshold makes k6 keep that step's numbers in the summary.
  for (const m of [
    "ok_ms", "server_app_ms", "server_db_ms", "refused_429", "errors_5xx", "no_answer",
    "dropped_iterations",
  ]) {
    thresholds[m + tag] = [];
  }
});

export const options = {
  scenarios,
  thresholds,
  summaryTrendStats: ["count", "med", "p(95)", "p(99)"],
  userAgent: "pumpmap-bench (k6)",
};

const params = () => ({ headers: { Authorization: `Bearer ${TOKEN}` }, timeout: "10s" });

export function setup() {
  if (!TOKEN) fail("Set PUMPMAP_TOKEN first (docs/PERFORMANCE.md says where to find it).");
  if (!LOCAL && CONCURRENCY < 10) {
    fail("Raise the Lambda's ReservedConcurrency first, then pass it: -e CONCURRENCY=25");
  }
  const res = http.get(`${BASE_URL}/api/exercises/recent`, params());
  if (res.status !== 200) fail(`Token check failed: ${res.status}`);
  const recent = res.json();
  if (!recent.length) fail("Use an account with some logged exercises.");
  return { exerciseId: recent[0].exercise.id };
}

export function warmUp() {
  http.get(`${BASE_URL}/api/me`, params());
  sleep(1);
}

export function one(data) {
  const path = ROUTES[exec.scenario.iterationInTest % ROUTES.length](data);
  const res = http.get(BASE_URL + path, params());
  const ok = res.status === 200;
  failed.add(!ok);
  if (ok) {
    okMs.add(res.timings.duration);
    const timing = res.headers["Server-Timing"] || "";
    const app = /app;dur=([\d.]+)/.exec(timing);
    const db = /db;dur=([\d.]+)/.exec(timing);
    if (app) appMs.add(Number(app[1]));
    if (db) dbMs.add(Number(db[1]));
  } else if (res.status === 429) refused.add(1);
  else if (res.status >= 500) errors.add(1);
  else lost.add(1);
}

// Writes bench/results/<label>-<date>.json (numbers only, no token) and prints a table.
export function handleSummary(data) {
  const value = (metric, step, key) => {
    const m = data.metrics[`${metric}{scenario:rps_${step}}`];
    return m && m.values[key] !== undefined ? Math.round(m.values[key] * 10) / 10 : 0;
  };
  const rows = STEPS.map((rate) => ({
    asked_per_s: rate,
    ok_per_s: Math.round((value("ok_ms", rate, "count") / STEP_SECONDS) * 10) / 10,
    p50_ms: value("ok_ms", rate, "med"),
    p95_ms: value("ok_ms", rate, "p(95)"),
    server_p50_ms: value("server_app_ms", rate, "med"),
    server_p95_ms: value("server_app_ms", rate, "p(95)"),
    db_p95_ms: value("server_db_ms", rate, "p(95)"),
    refused_429: value("refused_429", rate, "count"),
    errors_5xx: value("errors_5xx", rate, "count"),
    no_answer: value("no_answer", rate, "count"),
    not_sent: value("dropped_iterations", rate, "count"),
  })).filter((r) => r.ok_per_s || r.refused_429 || r.errors_5xx || r.no_answer);
  const report = {
    label: LABEL,
    at: new Date().toISOString(),
    base_url: BASE_URL,
    concurrency: CONCURRENCY,
    step_seconds: STEP_SECONDS,
    // A step cut short by the 10% rule has a low ok_per_s: it's the breaking point, not a rate held.
    steps: rows,
  };
  const keys = Object.keys(rows[0] || {});
  const table = [keys.join(" | "), ...rows.map((r) => keys.map((k) => r[k]).join(" | "))].join("\n");
  return {
    [`bench/results/${LABEL}-${report.at.slice(0, 10)}.json`]: JSON.stringify(report, null, 2) + "\n",
    stdout: `\n${LABEL}, ${CONCURRENCY} copies\n\n${table}\n`,
  };
}
