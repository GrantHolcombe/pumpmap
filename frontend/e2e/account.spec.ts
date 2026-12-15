import { readFileSync } from "node:fs";
import { expect, signInAs, test } from "./fixtures";

test("download the log as a CSV, then delete the account", async ({ page, signIn }) => {
  const email = await signIn();

  // Something to export: a quick 2 x 8 of bench.
  await page.getByLabel("Find an exercise").fill("Bench Press");
  await page.getByRole("link", { name: /^Bench Press/ }).first().click();
  await page.getByLabel("Weight (lb)", { exact: true }).fill("135");
  await page.getByLabel("Sets", { exact: true }).fill("2");
  await page.getByRole("button", { name: "Log it" }).click();
  await expect(page.getByRole("status")).toHaveText("Logged");
  await page.getByRole("button", { name: "Back" }).click();

  // Settings > Your data > Download my log: one row per set.
  await page.getByRole("link", { name: "Settings" }).click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download my log" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^pumpmap-log-\d{4}-\d{2}-\d{2}\.csv$/);
  const rows = readFileSync(await download.path(), "utf8").replace(/^﻿/, "").trim().split("\r\n");
  expect(rows[0]).toBe("Date,Time,Exercise,Muscle group,Equipment,Workout,Set,Weight,Unit,Reps,Duration (seconds),Set type,RPE,Note,Hold (seconds),Distance,Distance unit");
  expect(rows.slice(1).map((r) => r.split(",").slice(2, 10).join(","))).toEqual([
    "Bench Press,Chest,Barbell,,1,135,lb,8",
    "Bench Press,Chest,Barbell,,2,135,lb,8",
  ]);

  // Delete account: the button waits for the email to be typed.
  await page.getByRole("button", { name: "Delete account…" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete your account?" });
  await expect(dialog).toContainText("It can't be undone.");
  const confirm = dialog.getByRole("button", { name: "Delete account" });
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel(/to confirm/).fill(email.toUpperCase());
  await confirm.click();

  await expect(page).toHaveURL(/\/signin\?deleted=1$/);
  await expect(page.getByRole("status")).toHaveText("Your account and everything in it are deleted.");

  // The same address later is a brand-new, empty account.
  await signInAs(page, email);
  await page.getByLabel("Find an exercise").fill("Bench Press");
  await page.getByRole("link", { name: /^Bench Press/ }).first().click();
  await expect(page.getByText("135 lb")).toHaveCount(0);
});
