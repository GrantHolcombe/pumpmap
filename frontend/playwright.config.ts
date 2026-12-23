import { defineConfig, devices } from "@playwright/test";
import { generateKeyPairSync } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { requireTestDatabase } from "./scripts/test-db.ts";

const here = dirname(fileURLToPath(import.meta.url));

// End-to-end tests: real browser, real API, real Postgres. See e2e/README.md. `npm run e2e`.
//
// Playwright starts its own servers so it never touches the dev ones:
//   API  :8100  against TEST_DATABASE_URL (the same disposable database pytest uses), ENV=dev so
//               sign-in codes are written to e2e/.codes/ for the tests to read.
//   Web  :5190  Vite, proxying /api to :8100.
// Each test signs in as a new user, so tests don't see each other's data.

const backend = resolve(here, "../backend");

function configuredDatabaseUrl(): string {
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL;
  const envFile = resolve(backend, ".env");
  if (existsSync(envFile)) {
    const line = readFileSync(envFile, "utf8").split(/\r?\n/).find((l) => l.startsWith("TEST_DATABASE_URL="));
    if (line) return line.slice("TEST_DATABASE_URL=".length).trim().replace(/^["']|["']$/g, "");
  }
  throw new Error("TEST_DATABASE_URL is not set (backend/.env or the environment)");
}

const python = process.platform === "win32" ? resolve(backend, ".venv/Scripts/python.exe") : "python";
export const CODE_DIR = resolve(here, "e2e/.codes");

const apiEnv = {
  DATABASE_URL: requireTestDatabase(configuredDatabaseUrl()),
  ENV: "dev",
  JWT_SECRET: "e2e-secret-that-is-long-enough-for-hs256",
  RESEND_API_KEY: "",
  DEV_CODE_DIR: CODE_DIR,
  // Each test sends its own made-up address, so the per-IP sign-in limit doesn't trip.
  CLIENT_IP_HEADER: "x-e2e-client-ip",
  ORIGIN_SECRET: "",
  // Rest alerts on, with a key made for this run and the in-process wait instead of SQS.
  VAPID_PRIVATE_KEY: generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ format: "jwk" }).d!,
  REST_QUEUE_URL: "",
  PYTHONPATH: backend,
};

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: true,
  workers: process.env.CI ? 2 : 3,
  retries: process.env.CI ? 1 : 0,
  timeout: 45_000,
  expect: { timeout: 8_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL: "http://localhost:5190",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    // The exercise demo needs WebGL; CI runners have no GPU, so allow Chrome's software one.
    launchOptions: { args: ["--enable-unsafe-swiftshader"] },
  },
  projects: [
    // Locally, the installed Chrome (no browser download); in CI, Playwright's Chromium.
    { name: "desktop", use: { ...devices["Desktop Chrome"], channel: process.env.CI ? undefined : "chrome" } },
    {
      name: "phone",
      use: { ...devices["Pixel 7"], channel: process.env.CI ? undefined : "chrome" },
      testMatch: /(smoke|landing)\.spec\.ts/,
    },
  ],
  webServer: [
    {
      command: `"${python}" -m uvicorn app.main:app --app-dir "${backend}" --port 8100`,
      url: "http://127.0.0.1:8100/api/health",
      env: apiEnv,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      // --bypass-lock: runs beside the dev server on :5180 (different port, separate process).
      command: "npx vite --port 5190 --strictPort --bypass-lock",
      url: "http://localhost:5190",
      env: { API_PROXY: "http://127.0.0.1:8100" },
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
  ],
});

export { apiEnv, backend, python };
