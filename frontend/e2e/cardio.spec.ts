import { expect, expectPointDetail, test } from "./fixtures";

test("log a distance too: pace, records and charts", async ({ page, signIn }) => {
  await signIn();
  // Kilometers go with kg.
  await page.goto("/settings");
  await page.getByRole("button", { name: "Kilograms (kg)" }).click();
  await page.goto("/");
  await page.getByLabel("Find an exercise").fill("Treadmill");
  await page.getByRole("link", { name: /^Treadmill/ }).first().click();

  await page.getByLabel("Minutes", { exact: true }).fill("25");
  await page.getByLabel("Distance (km)", { exact: true }).fill("5");
  await expect(page.getByText("Pace 5:00 /km")).toBeVisible();
  await page.getByRole("button", { name: "Log it" }).click();
  await expect(page.getByRole("button", { name: "Edit 5 km in 25 min · 5:00 /km" })).toBeVisible();

  // The same distance in less time beats last time.
  await page.getByRole("button", { name: "Log another" }).click();
  await expect(page.getByLabel("Distance (km)", { exact: true })).toHaveValue("5");
  await page.getByLabel("Minutes", { exact: true }).fill("24");
  await page.getByLabel("Seconds", { exact: true }).fill("37");
  await expect(page.getByText("same distance · 0:05 /km faster")).toBeVisible();
  await page.getByRole("button", { name: "Log it" }).click();
  await expect(page.getByRole("status")).toContainText("Fastest pace");
  await page.getByText("New PR!").click();
  await expect(page.getByText("New PR!")).toBeHidden();

  // The edit dialog opens on the exact time.
  await page.getByRole("button", { name: "Edit 5 km in 24 min 37 s · 4:55 /km" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Seconds", { exact: true })).toHaveValue("37");
  await dialog.getByRole("button", { name: "Cancel" }).click();

  await page.getByRole("link", { name: "View progress chart" }).click();
  await expectPointDetail(page, page.getByRole("img", { name: "Progress chart" }));
  const metric = page.getByRole("group", { name: "Chart metric" });
  await metric.getByRole("button", { name: "Distance" }).click();
  await expect(page.locator(".stats")).toContainText("10 km");
  await metric.getByRole("button", { name: "Pace" }).click();
  await expect(page.locator(".stats")).toContainText("4:55 /km");
});

test("log time on a cardio machine, beat it, and see it in the week", async ({ page, signIn }) => {
  await signIn();
  await page.getByLabel("Find an exercise").fill("Treadmill");
  await page.getByRole("link", { name: /^Treadmill/ }).first().click();
  await expect(page.getByRole("heading", { name: "Treadmill" })).toBeVisible();

  // Time, and a distance if you like: no weight, reps, sets or Quick / Per set.
  await expect(page.getByLabel("Weight (lb)", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("group", { name: "How to log" })).toHaveCount(0);
  await page.getByLabel("Minutes", { exact: true }).fill("20");
  await page.getByRole("button", { name: "Log it" }).click();
  await expect(page.getByRole("status")).toHaveText("Logged");
  await expect(page.getByRole("button", { name: "Edit 20 min" })).toBeVisible();

  // Longer than last time is a record.
  await page.getByRole("button", { name: "Log another" }).click();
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
