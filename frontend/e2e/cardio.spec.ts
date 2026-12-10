import { expect, test } from "./fixtures";

test("log time on a cardio machine, beat it, and see it in the week", async ({ page, signIn }) => {
  await signIn();
  await page.getByLabel("Find an exercise").fill("Treadmill");
  await page.getByRole("link", { name: /^Treadmill/ }).first().click();
  await expect(page.getByRole("heading", { name: "Treadmill" })).toBeVisible();

  // Time only: no weight, reps, sets or Quick / Per set.
  await expect(page.getByLabel("Weight (lb)", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("group", { name: "How to log" })).toHaveCount(0);
  await page.getByLabel("Minutes", { exact: true }).fill("20");
  await page.getByRole("button", { name: "Log it" }).click();
  await expect(page.getByRole("status")).toHaveText("Logged");
  await expect(page.getByRole("button", { name: "Edit 20 min" })).toBeVisible();

  // Longer than last time is a record.
  await page.getByRole("button", { name: "Fill from last: 20 min" }).click();
  await expect(page.getByLabel("Minutes", { exact: true })).toHaveValue("20");
  await page.getByRole("button", { name: "More minutes" }).click(); // 20 -> 25
  await expect(page.getByText("New PR if you log this")).toBeVisible();
  await expect(page.getByText("+5 min")).toBeVisible();
  await page.getByRole("button", { name: "Log it" }).click();
  await expect(page.getByRole("status")).toContainText("Longest time");
  await page.getByText("New PR!").click(); // a tap clears the celebration early
  await expect(page.getByText("New PR!")).toBeHidden();

  // Fixing a time.
  await page.getByRole("button", { name: "Edit 25 min" }).click();
  await page.getByRole("dialog").getByLabel("Minutes", { exact: true }).fill("30");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: "Edit 30 min" })).toBeVisible();

  // The chart is in minutes.
  await page.getByRole("link", { name: "View progress chart" }).click();
  await expect(page.getByText("Minutes logged that day.")).toBeVisible();
  await expect(page.getByRole("group", { name: "Chart metric" })).toHaveCount(0);
  await expect(page.locator(".stats")).toContainText("50 min"); // 20 + 30 today

  // The week: Cardio by time, and not shaded in Acute load.
  await page.goto("/");
  await page.getByRole("link", { name: "Weekly summary" }).click();
  const cardio = page.getByRole("list", { name: "Sets by muscle group" }).getByRole("listitem").filter({ hasText: "Cardio" });
  await expect(cardio).toContainText("50 min");
  await expect(cardio).toContainText("Treadmill");
  await expect(page.getByRole("region", { name: "Acute load" })).not.toContainText("Cardio");
});
