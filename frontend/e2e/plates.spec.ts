// Plate calculator and warm-up sets (Pro) on barbell exercises, with the default variants of the
// plates-display and warm-up-sets experiments (beta.spec.ts covers the others).
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

async function openExercise(page: Page, name: string) {
  await page.goto("/");
  await page.getByLabel("Find an exercise").fill(name);
  await page.getByRole("link", { name: new RegExp(`^${name}`) }).first().click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
}

test("plates per side under the weight; one tap adds warm-up sets", async ({ page, signIn }) => {
  await signIn();
  await openExercise(page, "Back Squat");
  await page.getByLabel("Weight (lb)", { exact: true }).fill("225");
  const line = page.getByRole("button", { name: /^Plates:/ });
  await expect(line).toContainText("45 × 2 per side");
  await page.getByLabel("Weight (lb)", { exact: true }).fill("187");
  await expect(line).toContainText("45 + 25 per side (closest)");
  await page.getByLabel("Weight (lb)", { exact: true }).fill("225");

  await line.click();
  const dialog = page.getByRole("dialog", { name: "Plates" });
  await expect(dialog.getByRole("img", { name: "One side of the bar: 45 × 2" })).toBeVisible();
  await expect(dialog.getByRole("list", { name: "Suggested warm-up sets" })).toContainText("180 × 2");
  await dialog.getByRole("button", { name: "Add warm-ups" }).click();
  await expect(dialog).toBeHidden();

  // Now per set, marked warm-ups first, then the working sets.
  await expect(page.getByRole("group", { name: "How to log" }).getByRole("button", { name: "Per set" })).toHaveAttribute("aria-pressed", "true");
  // A quick-pick weight now fills the working sets only.
  await page.getByRole("group", { name: "Quick-pick weight for every working set" }).getByRole("button", { name: "Set weight to 185 lb" }).click();
  await page.getByRole("button", { name: "Log it" }).click();
  await expect(page.getByRole("region", { name: "Just logged" })).toContainText(
    "8 sets: W 45×5, W 45×5, W 90×5, W 135×3, W 180×2, 185×8, 185×8, 185×8 lb",
  );
});

test("the barbell is a setting that the calculator uses; EZ bars don't get one", async ({ page, signIn }) => {
  await signIn();
  await page.goto("/settings");
  const bars = page.getByRole("group", { name: "Barbell" });
  const saved = page.waitForResponse((r) => r.url().endsWith("/api/me") && r.request().method() === "PATCH");
  await bars.getByRole("button", { name: "Light 35 lb" }).click();
  await saved;
  await expect(bars.getByRole("button", { name: "Light 35 lb" })).toHaveAttribute("aria-pressed", "true");

  await openExercise(page, "Bench Press");
  await page.getByLabel("Weight (lb)", { exact: true }).fill("135");
  await expect(page.getByRole("button", { name: /^Plates:/ })).toContainText("45 + 5 per side");

  await openExercise(page, "EZ-Bar Curl");
  await expect(page.getByRole("button", { name: /^Plates/ })).toHaveCount(0);
});

test("a free account sees the calculator and is offered Pro", async ({ page, signIn }) => {
  await signIn();
  await page.route("**/api/me", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), plan: "free", pro: false, billing_enabled: true } });
  });
  await page.reload();
  await openExercise(page, "Deadlift");
  await page.getByRole("button", { name: "Plate calculator (Pro)" }).click();
  await expect(page.getByText("Plate calculator and warm-up sets are part of PumpMap Pro")).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Plates" })).toBeHidden();
});
