import { expect, test } from "./fixtures";
import type { Page } from "@playwright/test";

async function openExercise(page: Page, name: string) {
  await page.getByLabel("Find an exercise").fill(name);
  await page.getByRole("link", { name: new RegExp(`^${name}`) }).first().click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
}

test("assisted machines log the assist, and less assist beats last time", async ({ page, signIn }) => {
  await signIn();
  await openExercise(page, "Assisted Pull-Up");

  await expect(page.getByLabel("Weight (lb)", { exact: true })).toHaveCount(0);
  const assist = page.getByLabel("Assist (lb)", { exact: true });
  await assist.fill("50");
  await page.getByRole("button", { name: "Log it" }).click();
  await expect(page.getByRole("status")).toHaveText("Logged");

  // Less help is progress, and a record; more help is below last time.
  await page.getByRole("button", { name: /^Fill from last/ }).click();
  await assist.fill("40");
  await expect(page.getByText("New PR if you log this")).toBeVisible();
  await expect(page.getByText("−10 lb assist · same reps · same sets")).toBeVisible();
  await expect(page.getByText("Least assist")).toBeVisible();
  await assist.fill("60");
  await expect(page.getByText("Below last time")).toBeVisible();
  await expect(page.getByText("+10 lb assist · same reps · same sets")).toBeVisible();
});

test("with a weigh-in, bodyweight and assisted sets count toward volume", async ({ page, signIn }) => {
  await signIn();
  await page.getByRole("link", { name: "Body stats" }).click();
  await page.getByRole("button", { name: "Turn on body stats" }).click();
  await page.getByLabel("Weight (lb)").fill("180");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Saved");
  await page.getByRole("button", { name: "Back" }).click();

  // 180 lb × 8 reps × 3 sets, then (180 − 60 assist) × 8 × 3.
  await openExercise(page, "Pull-Up");
  await page.getByLabel("Added weight (lb)", { exact: true }).fill("0");
  await page.getByRole("button", { name: "Log it" }).click();
  await expect(page.getByRole("status")).toHaveText("Logged");
  await page.getByRole("button", { name: "Back" }).click();
  await openExercise(page, "Assisted Pull-Up");
  await page.getByLabel("Assist (lb)", { exact: true }).fill("60");
  await page.getByRole("button", { name: "Log it" }).click();
  await expect(page.getByRole("status")).toHaveText("Logged");
  await page.getByRole("button", { name: "Back" }).click();

  await page.getByRole("link", { name: "Weekly summary" }).click();
  const totals = page.getByRole("region", { name: "Week totals" });
  await expect(totals.locator(".stat").filter({ hasText: "Volume" })).toContainText("7,200 lb");
});

test("a custom exercise can be bodyweight or assisted, and switched back", async ({ page, signIn }) => {
  await signIn();
  await page.getByRole("button", { name: "+ New custom exercise" }).click();
  await page.getByLabel("Name").fill("Dip Station");
  await page.getByLabel("Weight logged").selectOption({ label: "Added weight" });
  await expect(page.getByLabel("Body weight %")).toHaveValue("100");
  await page.getByRole("button", { name: "Create" }).click();

  await expect(page.getByRole("heading", { name: "Dip Station" })).toBeVisible();
  await expect(page.getByLabel("Added weight (lb)", { exact: true })).toBeVisible();

  const edit = async (kind: string, share?: string) => {
    await page.getByRole("button", { name: "Edit this custom exercise" }).click();
    await page.getByLabel("Weight logged").selectOption({ label: kind });
    if (share) await page.getByLabel("Body weight %").fill(share);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("status")).toHaveText("Saved");
  };
  await edit("Assist", "90");
  await expect(page.getByLabel("Assist (lb)", { exact: true })).toBeVisible();
  await edit("Weight lifted");
  await expect(page.getByLabel("Weight (lb)", { exact: true })).toBeVisible();
});
