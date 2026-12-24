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
  // The form folds into a confirmation card (so it's obvious it saved); Log another refills it.
  await expect(page.getByRole("region", { name: "Just logged" })).toContainText("135 lb × 8 reps × 3 sets");
  await expect(page.getByRole("button", { name: "Log it" })).toBeHidden();
  await page.getByRole("button", { name: "Log another" }).click();
  await expect(page.getByLabel("Weight (lb)", { exact: true })).toHaveValue("135");
  await expect(page.getByLabel("Reps", { exact: true })).toHaveValue("8");
  await page.getByLabel("Weight (lb)", { exact: true }).fill("145");
  await expect(page.getByText("New PR if you log this")).toBeVisible();
  await page.getByRole("button", { name: "Log it" }).click();
  // A PR takes over the screen (New PR!, the records, the lift, confetti), then clears itself.
  const celebration = page.getByRole("status").filter({ hasText: "New PR!" });
  await expect(celebration).toContainText("Heaviest weight");
  await expect(celebration).toContainText("145 lb × 8 reps × 3 sets");
  await expect(page.locator(".celebration .move")).toBeVisible(); // the mannequin, fetched at the nudge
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
  // Bench press partly works triceps and shoulders (secondary muscles: half a set each).
  const arms = heat.getByRole("listitem").filter({ hasText: "Arms" });
  await expect(arms).toContainText("3 sets · today");
  await expect(arms).toContainText("Triceps 3");
  await expect(heat.getByRole("listitem").filter({ hasText: "Shoulders" })).toContainText("3 sets");
  await expect(heat.getByRole("listitem").filter({ hasText: "Legs" })).toContainText("Not trained");
  await expect(page.getByRole("list", { name: "Sets by muscle group" }).getByRole("listitem").filter({ hasText: "Chest" })).toContainText("6 sets");
});

test("after logging: Change edits the entry, Back to Home goes home", async ({ page, signIn }) => {
  await signIn();
  await openExercise(page, "Bench Press");
  await page.getByLabel("Weight (lb)", { exact: true }).fill("135");
  await page.getByRole("button", { name: "Log it" }).click();
  const card = page.getByRole("region", { name: "Just logged" });
  await card.getByRole("button", { name: "Change" }).click();
  await expect(page.getByRole("group", { name: "How this entry was logged" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  // The card is gone once Change is used: the form is back.
  await expect(card).toHaveCount(0);
  await page.getByRole("button", { name: "Log it" }).click();
  await page.getByRole("link", { name: "Back to Home" }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByLabel("Find an exercise")).toBeVisible();
});

test("quick-pick weights are scaled to the exercise and your history", async ({ page, signIn }) => {
  await signIn();
  // No history yet: a starting range for a barbell leg lift.
  await openExercise(page, "Back Squat");
  const pills = page.getByRole("group", { name: "Quick-pick weight" });
  await expect(pills.getByRole("button")).toHaveText(["95", "135", "185", "225"]);
  await pills.getByRole("button", { name: "Set weight to 135 lb" }).click();
  await expect(page.getByLabel("Weight (lb)", { exact: true })).toHaveValue("135");
  await page.getByRole("button", { name: "Log it" }).click();
  // With history, they center on what you lift.
  await page.getByRole("button", { name: "Log another" }).click();
  await expect(pills.getByRole("button")).toHaveText(["125", "130", "135", "140"]);

  // Per set: every set until you choose one by its number (no keyboard), then just that set.
  await page.getByRole("group", { name: "How to log" }).getByRole("button", { name: "Per set" }).click();
  const weights = page.getByLabel(/^Set \d Weight \(lb\)$/);
  await expect(weights).toHaveCount(3);
  const perSet = page.getByRole("group", { name: "Quick-pick weight for every set" });
  await perSet.getByRole("button", { name: "Set weight to 140 lb" }).click();
  for (const box of await weights.all()) await expect(box).toHaveValue("140");
  await page.getByRole("button", { name: "Quick-pick weights fill set 1" }).click();
  await page.getByRole("group", { name: "Quick-pick weight for set 1" }).getByRole("button", { name: "Set weight to 125 lb" }).click();
  for (const [i, value] of ["125", "140", "140"].entries()) await expect(weights.nth(i)).toHaveValue(value);
  await expect(page.getByText("Fills set 1. Tap 1 again for every set.")).toBeVisible();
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

test("a set marked warm-up, with RPE and a note; warm-ups don't make records", async ({ page, signIn }) => {
  await signIn();
  await openExercise(page, "Bench Press");
  await page.getByLabel("Weight (lb)", { exact: true }).fill("135");
  await page.getByRole("button", { name: "Log it" }).click();
  await page.getByRole("button", { name: "Log another" }).click();

  // Per set: a heavy warm-up single, then two working sets at the same 135.
  await page.getByRole("group", { name: "How to log" }).getByRole("button", { name: "Per set" }).click();
  await page.getByLabel("Set 1 Weight (lb)").fill("225");
  await page.getByLabel("Set 1 reps").fill("1");
  await page.getByRole("button", { name: "Set 1 type, RPE and note" }).click();
  await page.getByRole("group", { name: "Set 1 type" }).getByRole("button", { name: "Warm-up" }).click();
  await page.getByRole("button", { name: "Set 3 type, RPE and note" }).click();
  await page.getByLabel("Set 3 RPE").selectOption("9");
  await page.getByLabel("Set 3 note").fill("last rep slow");
  // The 225 warm-up would be the heaviest weight ever, but it doesn't count.
  await expect(page.getByText("New PR if you log this")).toHaveCount(0);
  await page.getByRole("button", { name: "Log it" }).click();
  await expect(page.getByRole("region", { name: "Just logged" })).toContainText("3 sets: W 225×1, 135×8, 135×8 lb");

  const row = page.getByRole("button", { name: /Edit 3 sets: W 225×1/ });
  await expect(row).toContainText("Set 3: RPE 9, last rep slow");
  // Editing keeps them.
  await row.click();
  const dialog = page.getByRole("dialog", { name: "Edit entry" });
  await dialog.getByRole("button", { name: "Set 3 type, RPE and note" }).click();
  await expect(dialog.getByLabel("Set 3 RPE")).toHaveValue("9");
  await expect(dialog.getByLabel("Set 3 note")).toHaveValue("last rep slow");
  await dialog.getByRole("button", { name: "Cancel" }).click();

  // The week counts working sets only: 3 from the first entry, 2 from this one.
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("link", { name: "Weekly summary" }).click();
  await expect(page.getByRole("list", { name: "Sets by muscle group" }).getByRole("listitem").filter({ hasText: "Chest" })).toContainText("5 sets");
});
