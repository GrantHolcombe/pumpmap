import { expect, test } from "./fixtures";

test("a plank logs a hold time, and a longer hold is a record", async ({ page, signIn }) => {
  await signIn();
  await page.getByLabel("Find an exercise").fill("Plank");
  await page.getByRole("link", { name: /^Plank/ }).first().click();
  await expect(page.getByRole("heading", { name: "Plank" })).toBeVisible();

  // Seconds where the reps go; the weight is optional added weight.
  await expect(page.getByLabel("Reps", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Added weight (lb)", { exact: true })).toHaveValue("0");
  await page.getByLabel("Seconds", { exact: true }).fill("60");
  await page.getByRole("button", { name: "Log it" }).click();
  await expect(page.getByRole("status")).toHaveText("Logged");
  await expect(page.getByRole("button", { name: "Edit 1 min × 3 sets" })).toBeVisible();

  await page.getByRole("button", { name: "Log another" }).click();
  await expect(page.getByLabel("Seconds", { exact: true })).toHaveValue("60");
  await page.getByRole("button", { name: "More seconds" }).click(); // 60 -> 65
  await expect(page.getByText("New PR if you log this")).toBeVisible();
  await expect(page.getByText("+5 s · same sets")).toBeVisible();
  await page.getByRole("button", { name: "Log it" }).click();
  await expect(page.getByRole("status")).toContainText("Longest hold");
  await page.getByText("New PR!").click();
  await expect(page.getByText("New PR!")).toBeHidden();

  // Per set: each set's seconds.
  await page.getByRole("button", { name: "Log another" }).click();
  await page.getByRole("button", { name: "Per set" }).click();
  await page.getByLabel("Set 3 seconds").fill("40");
  await page.getByRole("button", { name: "Log it" }).click();
  await expect(page.getByRole("button", { name: "Edit 3 sets: 1 min 5 s, 1 min 5 s, 40 s" })).toBeVisible();

  // The chart: longest hold per day.
  await page.getByRole("link", { name: "View progress chart" }).click();
  await expect(page.getByText("Longest set that day, in seconds.")).toBeVisible();
  await expect(page.locator(".stats")).toContainText("1 min 5 s");
});

test("a farmer's carry logs weight and distance", async ({ page, signIn }) => {
  await signIn();
  await page.getByLabel("Find an exercise").fill("Farmer");
  await page.getByRole("link", { name: /^Farmer's Carry/ }).first().click();
  await expect(page.getByRole("heading", { name: "Farmer's Carry" })).toBeVisible();

  await page.getByLabel("Weight (lb)", { exact: true }).fill("100");
  await page.getByLabel("Distance (yd)", { exact: true }).fill("40");
  await page.getByLabel("Sets", { exact: true }).fill("2");
  await page.getByRole("button", { name: "Log it" }).click();
  await expect(page.getByRole("status")).toHaveText("Logged");
  await expect(page.getByRole("button", { name: "Edit 100 lb × 40 yd × 2 sets" })).toBeVisible();

  // Fixing the distance in the edit dialog.
  await page.getByRole("button", { name: "Edit 100 lb × 40 yd × 2 sets" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Distance (yd)", { exact: true }).fill("45.5");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: "Edit 100 lb × 45.5 yd × 2 sets" })).toBeVisible();

  // Sets count for the muscle group in the week.
  await page.goto("/");
  await page.getByRole("link", { name: "Weekly summary" }).click();
  const group = page.getByRole("list", { name: "Sets by muscle group" }).getByRole("listitem").filter({ hasText: "Full body" });
  await expect(group).toContainText("Farmer's Carry");
});
