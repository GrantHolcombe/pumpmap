import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// Each day gets a summary automatically (2026-12-10: it replaced grouping into workouts).

async function logOne(page: Page, name: string, weight = "100") {
  await page.getByLabel("Find an exercise").fill(name);
  await page.getByRole("link", { name: new RegExp(`^${name}`) }).first().click();
  await page.getByLabel("Weight (lb)", { exact: true }).fill(weight);
  await page.getByRole("button", { name: "Log it" }).click();
  await expect(page.getByRole("button", { name: new RegExp(`Edit ${weight} lb`) })).toBeVisible();
  await page.getByRole("button", { name: "Back" }).click();
}

test("build a routine, start it, and log through it in order", async ({ page, signIn }) => {
  await signIn();
  await page.getByRole("link", { name: "Routines" }).click();
  await page.getByRole("link", { name: "+ New routine" }).click();

  await page.getByLabel("Name").fill("Day 1");
  const search = page.getByLabel("Add an exercise");
  for (const name of ["Back Squat", "Bench Press"]) {
    await search.fill(name);
    await search.press("Enter"); // adds the top match
  }
  await expect(page.getByRole("listitem").filter({ hasText: "Back Squat" })).toBeVisible();
  await page.getByRole("button", { name: "Save routine" }).click();

  await expect(page.getByText("Back Squat · Bench Press")).toBeVisible();
  const started = page.waitForResponse((r) => r.url().endsWith("/api/workouts") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Start" }).click();
  const run = (await (await started).json()) as { id: number };

  // Home's view of today, with the routine's progress leading to the first exercise (2026-12-15:
  // progress moved here from the day summary).
  await expect(page).toHaveURL(/\/\?day=\d{4}-\d{2}-\d{2}$/);
  const progress = page.getByRole("region", { name: "Routine: Day 1" });
  await expect(progress).toContainText("0 of 2");
  await expect(page.getByText("Nothing logged yet.")).toBeVisible();
  await progress.getByRole("link", { name: "Next: Back Squat" }).click();
  await page.getByLabel("Weight (lb)", { exact: true }).fill("185");
  await page.getByRole("button", { name: "Log it" }).click();

  // Logged into the routine, and the banner points at the next one.
  await page.getByRole("link", { name: "Next: Bench Press ›" }).click();
  // A fresh screen for the new exercise (it used to keep Back Squat's state).
  await expect(page.getByRole("heading", { name: "Bench Press" })).toBeVisible();
  await expect(page.getByText("No logs yet.")).toBeVisible();
  await page.getByLabel("Weight (lb)", { exact: true }).fill("135");
  await page.getByRole("button", { name: "Log it" }).click();
  await page.getByRole("link", { name: "Done · see the day ›" }).click();

  // The summary is named after the routine, and is about afterwards: no progress card.
  await expect(page.getByRole("heading", { name: "Day 1" })).toBeVisible();
  await expect(page.getByRole("region", { name: /^Routine:/ })).toHaveCount(0);
  const summary = page.getByRole("region", { name: "Day summary" });
  await expect(summary).toContainText("Sets");
  await expect(summary).toContainText("6");

  const day = page.url();

  // Back goes up a level: the exercises replaced each other, so to the day view it started on,
  // which shows the routine done.
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page).toHaveURL(/\/\?day=\d{4}-\d{2}-\d{2}$/);
  await expect(page.getByRole("region", { name: "Routine: Day 1" })).toContainText("Routine done.");
  // Finished, so Home's Recent has nothing to continue.
  await page.getByRole("button", { name: "Recent", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Recent" })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Continue Day 1/ })).toHaveCount(0);

  // An old workout link opens the day it belongs to.
  await page.goto(`/workout/${run.id}`);
  await expect(page).toHaveURL(day);
});

async function newRoutine(page: Page, name: string, exercises: string[]) {
  await page.goto("/routines/new");
  await page.getByLabel("Name").fill(name);
  const search = page.getByLabel("Add an exercise");
  for (const ex of exercises) {
    await search.fill(ex);
    await search.press("Enter");
    await expect(page.getByRole("listitem").filter({ hasText: ex })).toBeVisible();
  }
  await page.getByRole("button", { name: "Save routine" }).click();
  await expect(page.getByText(exercises.join(" · "))).toBeVisible();
}

async function startFromRoutines(page: Page) {
  await page.goto("/routines");
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page).toHaveURL(/\/\?day=/);
}

async function logHere(page: Page, weight: string) {
  await page.getByLabel("Weight (lb)", { exact: true }).fill(weight);
  await page.getByRole("button", { name: "Log it" }).click();
  await expect(page.getByRole("button", { name: new RegExp(`Edit ${weight} lb`) })).toBeVisible();
}

test("Home leads back to an unfinished routine, and its progress collapses", async ({ page, signIn }) => {
  await signIn();
  await newRoutine(page, "Push", ["Bench Press", "Overhead Press"]);
  await startFromRoutines(page);
  await page.getByRole("link", { name: "Next: Bench Press" }).click();
  await logHere(page, "135");

  // Home's Recent area offers the run back, so a second one isn't started by mistake.
  await page.goto("/");
  await page.getByRole("link", { name: /^Continue Push: 1 of 2 done, next Overhead Press/ }).click();
  const progress = page.getByRole("region", { name: "Routine: Push" });
  await expect(progress).toContainText("1 of 2");

  // Collapsed, the Next button stays; it's remembered after a reload.
  const head = progress.getByRole("button", { name: /^Push/ });
  await head.click();
  await expect(head).toHaveAttribute("aria-expanded", "false");
  await expect(progress.getByRole("link", { name: "Overhead Press (not done yet)" })).toBeHidden();
  await expect(progress.getByRole("link", { name: "Next: Overhead Press" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("region", { name: "Routine: Push" }).getByRole("button", { name: /^Push/ })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
});

test("a routine run can be deleted from its day, keeping or deleting its sets", async ({ page, signIn }) => {
  await signIn();
  await newRoutine(page, "Legs", ["Back Squat", "Leg Press"]);
  await startFromRoutines(page);
  await page.getByRole("link", { name: "Next: Back Squat" }).click();
  await logHere(page, "225");
  // A duplicate, started by mistake.
  await startFromRoutines(page);
  const runs = page.getByRole("region", { name: "Routine: Legs" });
  await expect(runs).toHaveCount(2);

  // Nothing logged to the duplicate: one confirm, and it's gone.
  await runs.nth(1).getByRole("button", { name: "Delete this run" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete this run of Legs?" });
  await expect(dialog).toContainText("Nothing is logged to it yet.");
  await dialog.getByRole("button", { name: "Delete run" }).click();
  await expect(runs).toHaveCount(1);

  // Keep the sets: the run goes, the squat stays on the day as an ordinary log.
  await runs.getByRole("button", { name: "Delete this run" }).click();
  await expect(dialog.getByLabel(/Keep the sets/)).toBeChecked();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(runs).toHaveCount(1); // Cancel deletes nothing
  await runs.getByRole("button", { name: "Delete this run" }).click();
  await dialog.getByRole("button", { name: "Delete run" }).click();
  await expect(runs).toHaveCount(0);
  const dayList = page.getByRole("list", { name: /^Logged on/ });
  await expect(dayList).toContainText("Back Squat");

  // Delete the sets too: a new run with a leg press logged into it, removed with its sets.
  await startFromRoutines(page);
  await runs.getByRole("link", { name: /^Leg Press/ }).click();
  await logHere(page, "300");
  await page.getByRole("button", { name: "Back" }).click();
  await expect(runs).toContainText("1 of 2");
  await runs.getByRole("button", { name: "Delete this run" }).click();
  await dialog.getByLabel(/Delete the sets too/).check();
  await dialog.getByRole("button", { name: "Delete run and 1 entry" }).click();
  await expect(runs).toHaveCount(0);
  await expect(dayList).toContainText("Back Squat");
  await expect(dayList).not.toContainText("Leg Press");
});

/** A local day `n` days before today, as YYYY-MM-DD (the browser runs in the same time zone). */
function daysAgo(n: number) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

test("a day's summary builds itself from what was logged", async ({ page, signIn }) => {
  await signIn();
  for (const name of ["Lat Pulldown", "Seated Cable Row", "Bench Press"]) await logOne(page, name);

  // Home's Day tab lists the exercises; Daily summary is up top, whichever tab is on.
  await page.getByRole("button", { name: "Day", exact: true }).click();
  await expect(page.getByRole("button", { name: /Group into a workout/ })).toHaveCount(0);
  await page.getByRole("link", { name: "Daily summary" }).click();

  // No routine today, so it's named by the date.
  await expect(page).toHaveURL(/\/day\/\d{4}-\d{2}-\d{2}$/);
  await expect(page.getByRole("region", { name: "Day summary" })).toContainText("3");
  // Same layout as the week summary: muscle-group rows, and Acute load for this day only.
  await expect(
    page.getByRole("list", { name: "Sets by muscle group" }).getByRole("listitem").filter({ hasText: "Back" }),
  ).toContainText("6 sets");
  const load = page.getByRole("region", { name: "Acute load" });
  await expect(load.getByRole("listitem").first()).toContainText(/Back\s*6 sets/);
  await expect(load).not.toContainText("weighted toward"); // one day: no freshness weighting

  // A row opens its exercise, and Back returns to the day.
  const day = page.url();
  await page.getByRole("link", { name: /Seated Cable Row/ }).click();
  await expect(page.getByRole("heading", { name: "Seated Cable Row" })).toBeVisible();
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page).toHaveURL(day);
  // Nothing logged before today: no earlier day to go to.
  await expect(page.getByRole("button", { name: "Previous day with logs" })).toBeDisabled();

  // The week summary lists the day, and tapping it opens the same summary.
  await page.goto("/summary");
  await page.getByRole("link", { name: /^Today/ }).click();
  await expect(page).toHaveURL(day);
});

test("the day summary's arrows skip empty days; Home's step one day; an empty day has no summary", async ({ page, signIn }) => {
  await signIn();
  const logOn = async (name: string, date: string) => {
    await page.getByLabel("Find an exercise").fill(name);
    await page.getByRole("link", { name: new RegExp(`^${name}`) }).first().click();
    await page.getByLabel("Date").fill(date);
    await page.getByLabel("Weight (lb)", { exact: true }).fill("100");
    await page.getByRole("button", { name: /^Log (it|for )/ }).click();
    await expect(page.getByRole("button", { name: /Edit 100 lb/ })).toBeVisible();
    await page.getByRole("button", { name: "Back" }).click();
  };
  const [today, three, seven] = [daysAgo(0), daysAgo(3), daysAgo(7)];
  await logOn("Bench Press", today);
  await logOn("Back Squat", three);
  await logOn("Barbell Row", seven);

  // Home's day view steps one day at a time, empty days included.
  await page.getByRole("button", { name: "Day", exact: true }).click();
  await page.getByRole("button", { name: "Previous day", exact: true }).click();
  await expect(page).toHaveURL(`/?day=${daysAgo(1)}`);
  // Nothing logged that day: its summary is greyed out. Daily summary is always today's.
  await expect(page.getByRole("button", { name: "This day's summary" })).toBeDisabled();
  await expect(page.getByRole("link", { name: "Daily summary" })).toHaveAttribute("href", `/day/${today}`);
  await page.getByLabel("Day to show").fill(three);
  await expect(page).toHaveURL(`/?day=${three}`);

  // The day summary's arrows skip to days with logs, and stop at the ends.
  await page.getByRole("link", { name: "This day's summary" }).click();
  await expect(page).toHaveURL(`/day/${three}`);
  await page.getByRole("button", { name: "Next day with logs" }).click();
  await expect(page).toHaveURL(`/day/${today}`);
  await expect(page.getByRole("button", { name: "Next day with logs" })).toBeDisabled();
  await page.getByRole("button", { name: "Previous day with logs" }).click();
  await expect(page).toHaveURL(`/day/${three}`);
  await page.getByRole("button", { name: "Previous day with logs" }).click();
  await expect(page).toHaveURL(`/day/${seven}`);
  await expect(page.getByRole("button", { name: "Previous day with logs" })).toBeDisabled();
});

test("the week summary's arrows skip empty weeks", async ({ page, signIn }) => {
  await signIn();
  // Today, and three weeks back: the two weeks between have nothing logged.
  const old = daysAgo(21);
  for (const [name, date] of [["Bench Press", daysAgo(0)], ["Back Squat", old]] as const) {
    await page.getByLabel("Find an exercise").fill(name);
    await page.getByRole("link", { name: new RegExp(`^${name}`) }).first().click();
    await page.getByLabel("Date").fill(date);
    await page.getByLabel("Weight (lb)", { exact: true }).fill("100");
    await page.getByRole("button", { name: /^Log (it|for )/ }).click();
    await expect(page.getByRole("button", { name: /Edit 100 lb/ })).toBeVisible();
    await page.getByRole("button", { name: "Back" }).click();
  }

  await page.goto("/summary");
  await expect(page.getByRole("button", { name: "Next week with logs" })).toBeDisabled();
  await page.getByRole("button", { name: "Previous week with logs" }).click();
  await expect(page).toHaveURL(`/summary?week=${mondayOf(old)}`);
  await expect(page.getByRole("button", { name: "Previous week with logs" })).toBeDisabled();
  await page.getByRole("button", { name: "Next week with logs" }).click();
  await expect(page).toHaveURL("/summary");
  await expect(page.getByText("This week", { exact: true })).toBeVisible();
});

/** The Monday on or before a local YYYY-MM-DD day. */
function mondayOf(day: string) {
  const d = new Date(`${day}T12:00:00`);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
