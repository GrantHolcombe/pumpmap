import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// Home's first screen (Grant, 2026-12-28): the two summaries and the top 5 exercises, then a short
// Recent, each list with a "View all" screen of its own.

/** Logs each exercise once through the API, in order, `daysAgo` days back. */
async function logAll(page: Page, names: string[], daysAgo = 0) {
  await page.evaluate(async ({ names, daysAgo }) => {
    const { token } = JSON.parse(localStorage.getItem("pumpmap.session")!);
    const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
    const exercises: { id: number; name: string }[] = await (await fetch("/api/exercises", { headers })).json();
    for (const name of names) {
      const { id } = exercises.find((e) => e.name === name)!;
      const body = JSON.stringify({
        weight: 50,
        reps: 8,
        sets: 3,
        ...(daysAgo ? { performed_at: new Date(Date.now() - daysAgo * 86_400_000).toISOString() } : {}),
      });
      const res = await fetch(`/api/exercises/${id}/logs`, { method: "POST", headers, body });
      if (!res.ok) throw new Error(`Logging ${name}: ${res.status}`);
    }
  }, { names, daysAgo });
}
const SEVEN = ["Back Squat", "Barbell Curl", "Barbell Row", "Bench Press", "Hip Thrust", "Overhead Press", "Romanian Deadlift"];

const yours = (page: Page) => page.getByRole("list", { name: "Your exercises" });
const recent = (page: Page) => page.getByRole("list", { name: "Recent" });

test("both summaries are always there; today's opens once something is logged today", async ({ page, signIn }) => {
  await signIn();
  await expect(page.getByRole("button", { name: "Today's summary" })).toBeDisabled();
  await page.getByRole("link", { name: "Weekly summary" }).click();
  await expect(page).toHaveURL("/summary");
  await page.getByRole("button", { name: "Back" }).click();

  await logAll(page, ["Bench Press"]);
  await page.reload();
  await page.getByRole("link", { name: "Today's summary" }).click();
  await expect(page).toHaveURL(/\/day\/\d{4}-\d{2}-\d{2}$/);
  await expect(page.getByRole("link", { name: /^Bench Press/ })).toBeVisible();
});

test("the summaries and the top 5 fit on a phone's first screen", async ({ page, signIn }) => {
  await page.setViewportSize({ width: 402, height: 780 }); // iPhone 16 Pro, less its status bar and home bar
  await signIn();
  await logAll(page, SEVEN);
  await page.reload();
  await expect(page.getByRole("link", { name: "Today's summary" })).toBeInViewport({ ratio: 1 });
  await expect(yours(page).getByRole("listitem")).toHaveCount(5);
  await expect(yours(page).getByRole("listitem").last()).toBeInViewport({ ratio: 1 });
});

test("View all opens every one of your exercises, and Back returns there, then Home", async ({ page, signIn }) => {
  await signIn();
  await logAll(page, SEVEN);
  await page.reload();
  // Logged once each, so A–Z. The ones in Recent are listed too.
  await expect(yours(page).getByRole("link").first()).toHaveAccessibleName(/^Back Squat/);
  await page.getByRole("link", { name: "View all 7 of your exercises" }).click();
  await expect(page).toHaveURL("/exercises");
  await expect(yours(page).getByRole("listitem")).toHaveCount(7);

  await page.getByRole("button", { name: "Barbell", exact: true }).click();
  await expect(page).toHaveURL("/exercises?equipment=Barbell");
  await yours(page).getByRole("link", { name: /^Romanian Deadlift/ }).click();
  await expect(page.getByRole("heading", { name: "Romanian Deadlift" })).toBeVisible();
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page).toHaveURL("/exercises?equipment=Barbell");
  await expect(page.getByRole("button", { name: "Barbell", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page).toHaveURL("/");
});

test("Recent shows the latest 5, and View all the rest", async ({ page, signIn }) => {
  await signIn();
  await logAll(page, SEVEN);
  await page.reload();
  await expect(recent(page).getByRole("listitem")).toHaveCount(5);
  await expect(recent(page).getByRole("link").first()).toHaveAccessibleName(/^Romanian Deadlift/);
  await page.getByRole("link", { name: "View all recent exercises" }).click();
  await expect(page).toHaveURL("/recent");
  await expect(recent(page).getByRole("listitem")).toHaveCount(7);
  await recent(page).getByRole("link", { name: /^Back Squat/ }).click();
  await expect(page.getByRole("heading", { name: "Back Squat" })).toBeVisible();
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page).toHaveURL("/recent");
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page).toHaveURL("/");
});

test("Home opened on a day leads with it; switching tabs moves nothing", async ({ page, signIn }) => {
  await signIn();
  await logAll(page, SEVEN);
  await page.reload();
  const headings = page.getByRole("heading", { level: 2 });
  await expect(headings).toHaveText(["Your exercises", "Recent", "Browse all"]);
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await expect(page).toHaveURL(/\/\?day=/);
  await expect(headings.first()).toHaveText("Your exercises");
  await page.reload();
  await expect(headings.nth(1)).toHaveText("Your exercises");
  await expect(page.getByRole("button", { name: "Today", exact: true })).toHaveAttribute("aria-pressed", "true");
});

test("something logged without signal counts for today's summary", async ({ page, signIn, context }) => {
  await signIn();
  await page.getByLabel("Find an exercise").fill("Bench Press");
  await page.getByRole("link", { name: /^Bench Press/ }).first().click();
  await expect(page.getByRole("heading", { name: "Bench Press" })).toBeVisible();
  // Only saving fails, so Home still loads and says nothing about today by itself.
  await context.route("**/api/exercises/*/logs", (route) =>
    route.request().method() === "POST" ? route.abort("internetdisconnected") : route.continue(),
  );
  await page.getByLabel("Weight (lb)", { exact: true }).fill("100");
  await page.getByRole("button", { name: "Log it" }).click();
  await page.getByRole("button", { name: "Back" }).click();
  await expect(recent(page)).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Today's summary" })).toBeVisible();
});

test("the routine editor shows 5 of your exercises, and the rest in place", async ({ page, signIn }) => {
  await signIn();
  await logAll(page, SEVEN);
  await page.goto("/routines/new");
  await page.getByLabel("Name").fill("Unsaved");
  await expect(yours(page).getByRole("listitem")).toHaveCount(5);
  await page.getByRole("button", { name: "Show all 7" }).click();
  await expect(yours(page).getByRole("listitem")).toHaveCount(7);
  await expect(page.getByLabel("Name")).toHaveValue("Unsaved");
});

test("the day summary button follows the day picked, and the tab names it", async ({ page, signIn }) => {
  await signIn();
  await logAll(page, ["Bench Press"]);
  await page.reload();
  const summaries = page.getByRole("navigation", { name: "Summaries" });
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await page.getByRole("button", { name: "Previous day", exact: true }).click();
  await expect(page).toHaveURL(/\?day=/);
  const day = new Date(`${new URL(page.url()).searchParams.get("day")}T12:00:00`);
  // Nothing logged the day before: named, but greyed out.
  const date = day.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  await expect(summaries.getByRole("button", { name: `${date} summary` })).toBeDisabled();
  const tabs = page.getByRole("group", { name: "Show" }).getByRole("button");
  await expect(tabs).toHaveText(["This week", new RegExp(`^\\s*\\w{3}, ${date}\\s*$`)]);
  await tabs.first().click();
  await expect(tabs).toHaveText(["This week", /^\s*Today\s*$/]);
  await expect(summaries.getByRole("link", { name: "Today's summary" })).toBeVisible();
});

test("This week lists only this week's, and what came before while the week is empty", async ({ page, signIn }) => {
  await signIn();
  await logAll(page, ["Back Squat"], 8);
  await page.reload();
  await expect(page.getByText("Nothing logged yet this week.")).toBeVisible();
  await expect(recent(page).getByRole("link", { name: /^Back Squat/ })).toBeVisible();

  await logAll(page, ["Bench Press"]);
  await page.reload();
  await expect(recent(page).getByRole("listitem")).toHaveCount(1);
  await expect(recent(page)).toContainText("Bench Press");
  await expect(page.getByText("Nothing logged yet this week.")).toHaveCount(0);
  await page.getByRole("link", { name: "View all recent exercises" }).click();
  await expect(recent(page).getByRole("listitem")).toHaveCount(2);
});
