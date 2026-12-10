// Go Pro, as a free account once billing is on. The e2e API runs without Stripe (so everyone is
// open, like production before launch); these tests turn one account into a free one by
// rewriting its /api/me, and stand in for Stripe's Checkout and portal pages. The billing API
// itself is covered by backend/tests/test_billing.py.
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

type Plan = Record<string, unknown>;

const FREE: Plan = { plan: "free", plan_source: null, pro: false, billing_enabled: true, custom_exercise_limit: 5 };
const PRO_MONTHLY: Plan = {
  plan: "pro",
  plan_source: "stripe",
  plan_status: "active",
  plan_interval: "month",
  plan_renews_at: "2030-03-17T12:00:00Z",
  pro: true,
  billing_enabled: true,
  custom_exercise_limit: null,
};

/** Logs 3 sets of Bench Press on each of these days back, through the API. */
async function logHistory(page: Page, daysAgo: number[]) {
  await page.evaluate(async (days) => {
    const { token } = JSON.parse(localStorage.getItem("pumpmap.session")!);
    const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
    const exercises: { id: number; name: string }[] = await (await fetch("/api/exercises", { headers })).json();
    const bench = exercises.find((e) => e.name === "Bench Press")!;
    for (const n of days) {
      const when = new Date(Date.now() - 1000);
      when.setDate(when.getDate() - n);
      const body = JSON.stringify({ weight: 135, reps: 8, sets: 3, performed_at: when.toISOString() });
      const res = await fetch(`/api/exercises/${bench.id}/logs`, { method: "POST", headers, body });
      if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    }
  }, daysAgo);
}

/** Serves the real /api/me with `plan()`'s fields on top, then reloads so the app picks it up. */
async function asPlan(page: Page, plan: () => Plan) {
  await page.route("**/api/me", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), ...plan() } });
  });
  await page.reload();
}

test("a free account is offered Pro, subscribes, and manages it from Settings", async ({ page, signIn }) => {
  await signIn();
  let plan = FREE;
  await asPlan(page, () => plan);
  const dialog = page.getByRole("dialog", { name: "Part of Pro" });

  // Logging is free.
  await page.getByLabel("Find an exercise").fill("Bench Press");
  await page.getByRole("link", { name: /^Bench Press/ }).first().click();
  await page.getByLabel("Weight (lb)", { exact: true }).fill("135");
  await page.getByRole("button", { name: "Log it" }).click();
  await expect(page.getByRole("status")).toHaveText("Logged");

  // Top weight charts for free; est. 1RM asks, gently, and leaves the chart as it was.
  await page.getByRole("link", { name: "View progress chart" }).click();
  await page.getByRole("button", { name: "Est. 1RM · Pro" }).click();
  await expect(dialog).toContainText("Est. 1RM and volume charts are part of PumpMap Pro");
  await dialog.getByRole("button", { name: "Not now" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "Top weight" })).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("button", { name: "Est. 1RM · Pro" }).click();
  await dialog.getByRole("button", { name: "See Pro" }).click();
  await expect(page).toHaveURL("/pro");
  await expect(page.getByRole("heading", { name: "PumpMap Pro" })).toBeVisible();

  // Yearly is preselected; the renewal terms sit under Subscribe and follow the choice.
  await expect(page.getByRole("button", { name: /Yearly/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Subscribe, $24/year" })).toBeVisible();
  await page.getByRole("button", { name: /Monthly/ }).click();
  await expect(page.getByText("Renews automatically every month at $2.99 until you cancel.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Terms" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Refunds and cancellation" })).toBeVisible();

  // Stripe's Checkout stands in: it "succeeds" and sends the browser back to Settings, where the
  // webhook has already switched the plan on.
  let asked: unknown;
  await page.route("**/api/billing/checkout", async (route) => {
    asked = route.request().postDataJSON();
    plan = PRO_MONTHLY;
    await route.fulfill({ json: { url: "/settings?checkout=success" } });
  });
  await page.getByRole("button", { name: "Subscribe, $2.99/month" }).click();
  await expect(page).toHaveURL("/settings");
  expect(asked).toEqual({ interval: "month" });
  await expect(page.getByRole("status").filter({ hasText: "Welcome to Pro" })).toBeVisible();
  await expect(page.getByText(/^Monthly, renews .*2030\.$/)).toBeVisible();

  // Manage subscription opens Stripe's billing portal (stood in for here).
  await page.route("**/api/billing/portal", (route) => route.fulfill({ json: { url: "/?portal=return" } }));
  await page.getByRole("button", { name: "Manage subscription" }).click();
  await expect(page).toHaveURL("/?portal=return");
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("free accounts see what's Pro instead of using it", async ({ page, signIn }) => {
  await signIn();
  await asPlan(page, () => FREE);

  // Routines: starting a new one asks.
  await page.getByRole("link", { name: "Routines" }).click();
  await page.getByRole("button", { name: "+ New routine" }).click();
  await expect(page.getByRole("dialog", { name: "Part of Pro" })).toContainText("Routines are part of");
  await page.getByRole("button", { name: "Not now" }).click();

  // Summaries and the body map are free (2026-12-10): the week opens, nothing asks for Pro by itself.
  await logHistory(page, [0]);
  await page.goto("/summary");
  await expect(page.getByRole("region", { name: "Week totals" })).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Part of Pro" })).toBeHidden();

  // Trends on the body map are Pro.
  await page.getByRole("button", { name: "Trend vs your usual · Pro" }).click();
  await expect(page.getByRole("dialog", { name: "Part of Pro" })).toContainText("Muscle group trends are part of");
  await page.getByRole("button", { name: "Not now" }).click();

  // Settings shows the plan and Go Pro.
  await page.goto("/settings");
  await expect(page.getByText("Logging and your history are free, always.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Go Pro" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Manage subscription" })).toBeHidden();
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("the week's body map shows each group's trend once there are four weeks of logs", async ({ page, signIn }) => {
  await signIn(); // Pro is open to everyone here
  await logHistory(page, [0]);
  await page.goto("/summary");
  const card = page.getByRole("region", { name: "Acute load" });
  await expect(card).toContainText("building your baseline");

  // The same session every week: about usual, whatever day the test runs.
  await logHistory(page, [7, 14, 21, 28, 35, 42, 49]);
  await page.reload();
  const chest = card.getByRole("listitem").filter({ hasText: "Chest" });
  await expect(chest).toContainText("About usual");
  await expect(card.getByRole("listitem").filter({ hasText: "Legs" })).not.toContainText("usual");

  await card.getByRole("link", { name: "About trends" }).click();
  await expect(page.getByRole("heading", { name: "Trend: compared with your usual" })).toBeVisible();
});

test("the body map covers the last 7 days, not just since Monday", async ({ page, signIn }) => {
  await signIn();
  await logHistory(page, [0, 6, 7]);
  await page.goto("/summary");
  const card = page.getByRole("region", { name: "Acute load" });
  // Today and 6 days ago count; 7 days ago doesn't.
  await expect(card.getByRole("listitem").filter({ hasText: "Chest" })).toContainText("6 sets · today");
});
