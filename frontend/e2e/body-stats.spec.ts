import { readFileSync } from "node:fs";
import { expect, test } from "./fixtures";

test("body stats: consent, log, chart, edit, download, then turn off", async ({ page, signIn }) => {
  await signIn();

  // Off by default: the Body screen is only the consent card, and Not now goes back home.
  await page.getByRole("link", { name: "Body stats" }).click();
  await expect(page).toHaveURL("/body");
  const consent = page.getByRole("region", { name: "Track your body stats?" });
  await expect(consent).toContainText("This is health information");
  await expect(consent.getByRole("link", { name: "Read the Health Data Notice" })).toHaveAttribute(
    "href",
    "/legal/health-data/",
  );
  await expect(page.getByLabel("Weight (lb)")).toHaveCount(0);
  await consent.getByRole("button", { name: "Not now" }).click();
  await expect(page).toHaveURL("/");

  // Settings' switch is off; turning it on goes to the consent card.
  await page.getByRole("link", { name: "Settings" }).click();
  const toggle = page.getByRole("switch", { name: /Body stats/ });
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await expect(page.getByRole("button", { name: "Download body stats" })).toHaveCount(0);
  await toggle.click();
  await expect(page).toHaveURL("/body");
  await page.getByRole("button", { name: "Turn on body stats" }).click();

  // Two weigh-ins on different days make a chart.
  await page.getByLabel("Weight (lb)").fill("182.5");
  await page.getByLabel("Day").fill("2026-12-01");
  await page.getByRole("button", { name: /^Save for / }).click();
  await expect(page.getByRole("status")).toHaveText("Saved");
  await page.getByRole("button", { name: "Today" }).click();
  await page.getByLabel("Weight (lb)").fill("180");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Latest").locator("..")).toContainText("180 lb");
  await expect(page.getByText("Since first").locator("..")).toContainText("−2.5 lb");
  await expect(page.getByRole("img", { name: "Weight chart" })).toBeVisible();

  // An impossible value is caught before it's sent.
  await page.getByLabel("Weight (lb)").fill("1800");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText("Weight should be between 40 and 1000 lb.");

  // Height in feet and inches; no chart for it.
  await page.getByRole("button", { name: "Height" }).click();
  await page.getByLabel("Feet").fill("5");
  await page.getByLabel("Inches").fill("10");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Latest").locator("..")).toContainText("5 ft 10 in");
  await expect(page.getByRole("img", { name: /chart/ })).toHaveCount(0);

  // Tap a row to edit it.
  await page.getByRole("button", { name: "Weight" }).click();
  await page.getByRole("button", { name: /^Edit 180 lb/ }).click();
  const dialog = page.getByRole("dialog", { name: "Edit weight" });
  await dialog.getByLabel("Weight (lb)").fill("179");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Latest").locator("..")).toContainText("179 lb");

  // × deletes one, after a confirm.
  await page.getByRole("button", { name: /^Delete 182.5 lb/ }).click();
  await page.getByRole("dialog", { name: "Delete this measurement?" }).getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("button", { name: /^Edit 182.5 lb/ })).toHaveCount(0);

  // Back returns to Settings (where it was turned on). Your data > Download body stats.
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page).toHaveURL("/settings");
  await expect(page.getByRole("switch", { name: /Body stats/ })).toHaveAttribute("aria-checked", "true");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download body stats" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^pumpmap-body-stats-\d{4}-\d{2}-\d{2}\.csv$/);
  const rows = readFileSync(await download.path(), "utf8").replace(/^﻿/, "").trim().split("\r\n");
  expect(rows[0]).toBe("Date,Time,Measurement,Value,Unit");
  expect(rows.slice(1).map((r) => r.split(",").slice(2).join(","))).toEqual(["Weight,179,lb", "Height,70,in"]);

  // Turning it off deletes everything, after a confirm; on again starts empty.
  await page.getByRole("switch", { name: /Body stats/ }).click();
  const off = page.getByRole("dialog", { name: "Turn off body stats?" });
  await expect(off).toContainText("can't be undone");
  await off.getByRole("button", { name: "Turn off and delete" }).click();
  await expect(page.getByRole("switch", { name: /Body stats/ })).toHaveAttribute("aria-checked", "false");
  await expect(page.getByRole("button", { name: "Download body stats" })).toHaveCount(0);
  await page.getByRole("switch", { name: /Body stats/ }).click();
  await page.getByRole("button", { name: "Turn on body stats" }).click();
  await expect(page.getByText("Nothing yet.")).toBeVisible();
});
