import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// The training summary's Month and Year tabs: a recap of what was logged, against the period before.

/** Logs 3 sets of 5 through the API, just after midnight on the 1st of this month or an earlier one
 *  (the 1st has always been, whatever day the test runs on). */
async function logOnThe1st(page: Page, monthsAgo: number, name: string, weight: number) {
  await page.evaluate(async ({ monthsAgo, name, weight }) => {
    const { token } = JSON.parse(localStorage.getItem("pumpmap.session")!);
    const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
    const exercises: { id: number; name: string }[] = await (await fetch("/api/exercises", { headers })).json();
    const { id } = exercises.find((e) => e.name === name)!;
    const now = new Date();
    const performed_at = new Date(now.getFullYear(), now.getMonth() - monthsAgo, 1, 0, 0, 1).toISOString();
    const body = JSON.stringify({ weight, reps: 5, sets: 3, performed_at });
    const res = await fetch(`/api/exercises/${id}/logs`, { method: "POST", headers, body });
    if (!res.ok) throw new Error(`Logging ${name}: ${res.status}`);
  }, { monthsAgo, name, weight });
}

const tab = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const list = (page: Page, name: string) => page.getByRole("list", { name });

test("a month's recap: totals, records and most used, against the month before", async ({ page, signIn }) => {
  await signIn();
  await logOnThe1st(page, 1, "Bench Press", 90);
  await logOnThe1st(page, 1, "Back Squat", 200);
  await logOnThe1st(page, 0, "Bench Press", 100);

  await page.getByRole("link", { name: "Weekly summary" }).click();
  await tab(page, "Month").click();
  await expect(page).toHaveURL("/summary?view=month");
  const totals = page.getByRole("region", { name: "Month totals" });
  await expect(totals).toContainText("Volume1,500 lb");
  await expect(totals).toContainText("−3 vs"); // 3 sets, not 6
  await expect(list(page, "New records").getByRole("link")).toHaveText(/^Bench PressHeaviest weight 100 lb/);
  await expect(list(page, "Most used").getByRole("listitem")).toHaveText([/^Bench Press1 day · 3 sets/]);
  await expect(page.getByRole("heading", { name: "Muscles trained" })).toBeVisible();

  // Into an exercise and back: the same recap.
  await list(page, "Most used").getByRole("link").click();
  await expect(page).toHaveURL(/\/exercise\/\d+$/);
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page).toHaveURL("/summary?view=month");

  // The month before is where the log starts: nothing to compare with, and no further back.
  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(page.getByText(/^Nothing logged in .+ to compare with\.$/)).toBeVisible();
  await expect(list(page, "Most used").getByRole("listitem")).toHaveCount(2);
  await expect(list(page, "New records")).toHaveCount(0); // first entries are the baseline
  await expect(page.getByRole("button", { name: "Previous month" })).toBeDisabled();

  await tab(page, "Year").click();
  await expect(page).toHaveURL(/view=year/);
  await expect(page.getByRole("region", { name: "Year totals" })).toBeVisible();
  await tab(page, "Week").click();
  await expect(page.getByRole("button", { name: "Previous week with logs" })).toBeVisible();
});

test("nothing logged yet reads as that", async ({ page, signIn }) => {
  await signIn();
  await page.goto("/summary?view=month");
  await expect(page.getByText("Nothing logged yet this month.")).toBeVisible();
  await tab(page, "Year").click();
  await expect(page.getByText("Nothing logged yet this year.")).toBeVisible();
});
