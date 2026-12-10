import { expect, test } from "./fixtures";
import type { Page } from "@playwright/test";

async function openExercise(page: Page, name: string) {
  await page.getByLabel("Find an exercise").fill(name);
  await page.getByRole("link", { name: new RegExp(`^${name}`) }).first().click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
}

test("log a lift, see it in history, the heat map and the week", async ({ page, signIn }) => {
  await signIn();
  await openExercise(page, "Bench Press");

  await page.getByRole("button", { name: "More weight (lb)" }).click(); // 0 -> 5
  await page.getByLabel("Weight (lb)", { exact: true }).fill("135");
  await page.getByRole("button", { name: "Log it" }).click();

  // The first entry is the baseline; beating it is a personal record.
  await expect(page.getByRole("status")).toHaveText("Logged");
  await expect(page.getByRole("button", { name: /Edit 135 lb × 8 reps × 3 sets/ })).toBeVisible();
  // By default the form clears after a log (so it's obvious it saved), with a one-tap refill.
  await expect(page.getByLabel("Weight (lb)", { exact: true })).toHaveValue("");
  await expect(page.getByRole("button", { name: "Log it" })).toBeDisabled();
  await page.getByRole("button", { name: "Fill from last: 135 lb × 8 reps × 3 sets" }).click();
  await expect(page.getByLabel("Reps", { exact: true })).toHaveValue("8");
  await page.getByLabel("Weight (lb)", { exact: true }).fill("145");
  await expect(page.getByText("New PR if you log this")).toBeVisible();
  await page.getByRole("button", { name: "Log it" }).click();
  // A PR takes over the screen (New PR!, the records, the lift, confetti), then clears itself.
  const celebration = page.getByRole("status").filter({ hasText: "New PR!" });
  await expect(celebration).toContainText("Heaviest weight");
  await expect(celebration).toContainText("145 lb × 8 reps × 3 sets");
  await expect(celebration).toBeHidden({ timeout: 5000 });

  // The week summary: Acute load and the muscle-group rows count this week's sets.
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByRole("region", { name: "Acute load" })).toHaveCount(0); // not on Home
  await page.getByRole("link", { name: "Weekly summary" }).click();
  await expect(page.getByRole("heading", { name: "Training summary" })).toBeVisible();
  const heat = page.getByRole("region", { name: "Acute load" });
  await expect(heat.getByRole("listitem").first()).toContainText("Chest");
  await expect(heat.getByRole("listitem").first()).toContainText("6 sets · today");
  await expect(heat).toContainText("Shaded by sets over the last 7 days, weighted toward the most recent.");
  await expect(page.getByRole("list", { name: "Sets by muscle group" }).getByRole("listitem").filter({ hasText: "Chest" })).toContainText("6 sets");
});

test("Settings > Body map figure draws the heat map with wider hips", async ({ page, signIn }) => {
  await signIn();
  await openExercise(page, "Bench Press");
  await page.getByLabel("Weight (lb)", { exact: true }).fill("135");
  await page.getByRole("button", { name: "Log it" }).click();
  await expect(page.getByRole("status")).toHaveText("Logged");

  await page.goto("/settings");
  const shape = page.getByRole("group", { name: "Body map figure" });
  await expect(shape.getByRole("button", { name: "Broader shoulders" })).toHaveAttribute("aria-pressed", "true");
  await shape.getByRole("button", { name: "Wider hips" }).click();
  await expect(shape.getByRole("button", { name: "Wider hips" })).toHaveAttribute("aria-pressed", "true");
  await page.reload(); // saved on the account, not just this screen
  await expect(shape.getByRole("button", { name: "Wider hips" })).toHaveAttribute("aria-pressed", "true");

  await page.goto("/");
  await page.getByRole("link", { name: "Weekly summary" }).click();
  // The drawing is aria-hidden (the list says the same in words), so check which figure it is.
  const heat = page.getByRole("region", { name: "Acute load" });
  await expect(heat.locator(".body-map")).toHaveAttribute("data-shape", "hips");
  await expect(heat.getByRole("listitem").first()).toContainText("Chest");
});

test("Enter moves through the fields instead of logging", async ({ page, signIn }) => {
  await signIn();
  await openExercise(page, "Back Squat");
  await page.getByLabel("Weight (lb)", { exact: true }).fill("185");
  await page.getByLabel("Weight (lb)", { exact: true }).press("Enter");
  await expect(page.getByLabel("Reps", { exact: true })).toBeFocused();
  await expect(page.getByText("No logs yet.")).toBeVisible(); // nothing was logged
});

test("logging per set by default (Settings)", async ({ page, signIn }) => {
  await signIn();
  await page.getByRole("link", { name: "Settings" }).click();
  const toggle = page.getByRole("switch", { name: /Log per set by default/ });
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");

  await page.goto("/");
  await openExercise(page, "Arnold Press");
  await expect(page.getByRole("button", { name: "Per set" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Set 3 reps")).toBeVisible();
});

test("a log with no signal waits on the phone and syncs when it's back", async ({ page, context, signIn }) => {
  await signIn();
  await openExercise(page, "Barbell Row");
  await page.getByLabel("Weight (lb)", { exact: true }).fill("95");

  await context.setOffline(true);
  await page.getByRole("button", { name: "Log it" }).click();
  await expect(page.getByText("Saved on this phone · syncs when you have signal")).toBeVisible();
  await expect(page.getByText("1 entry saved on this phone.")).toBeVisible();
  await expect(page.getByText(/saved on this phone, waiting to sync/)).toBeVisible();

  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.getByText("1 entry saved on this phone.")).toBeHidden();
  await expect(page.getByRole("button", { name: /Edit 95 lb × 8 reps × 3 sets/ })).toBeVisible();

  // It reached the server exactly once.
  await page.reload();
  await expect(page.getByRole("button", { name: /Edit 95 lb/ })).toHaveCount(1);
});
