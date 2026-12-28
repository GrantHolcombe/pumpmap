import { readFileSync } from "node:fs";
import { expect, test } from "./fixtures";

// The 2nd of last month, so the test never depends on the day it runs.
const now = new Date();
const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 2, 12);
const lastMonthDay = `${lastMonth.getFullYear()}-${String(lastMonth.getMonth() + 1).padStart(2, "0")}-02`;
const lastMonthName = lastMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" });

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

  // A weigh-in from an earlier month brings that month into view.
  await page.getByLabel("Weight (lb)").fill("182.5");
  await page.getByLabel("Day").fill(lastMonthDay);
  await page.getByRole("button", { name: /^Save for / }).click();
  await expect(page.getByRole("status")).toHaveText("Saved");
  await expect(page.getByText(lastMonthName).first()).toBeVisible();
  await page.getByRole("button", { name: "Today" }).click();
  await page.getByLabel("Weight (lb)").fill("180");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Latest").locator("..")).toContainText("180 lb");
  const chart = page.getByRole("img", { name: "Weight chart" });
  await expect(chart).toBeVisible();

  // Pointing at the chart shows the nearest point's detail, without having to hit the point.
  const drawn = () => chart.evaluate((c: HTMLCanvasElement) => c.toDataURL());
  await expect
    .poll(async () => {
      const before = await drawn();
      await page.waitForTimeout(200);
      return before === (await drawn()); // the opening animation has finished
    })
    .toBe(true);
  const still = await drawn();
  await chart.hover({ position: { x: 80, y: 30 } });
  await expect.poll(drawn).not.toBe(still);

  // Each view's chart, numbers and history cover the same dates; › stops at the current one.
  const row = (value: string) => page.getByRole("button", { name: new RegExp(`^Edit ${value} lb`) });
  await expect(page.getByText("This month").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Next month" })).toBeDisabled();
  await expect(row("180")).toBeVisible();
  await expect(row("182.5")).toHaveCount(0);
  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(row("182.5")).toBeVisible();
  await expect(row("180")).toHaveCount(0);
  await expect(page.getByText("Entries").locator("..")).toContainText(`1${lastMonthName}`);
  await expect(page.getByText("Latest").locator("..")).toContainText("180 lb");
  await expect(page.getByRole("button", { name: "Previous month" })).toBeDisabled();
  await page.getByRole("button", { name: "Year", exact: true }).click();
  // A year's history is folded under its months.
  await expect(row("182.5")).toBeHidden();
  await page.locator("summary", { hasText: lastMonthName.split(" ")[0] }).click();
  await expect(row("182.5")).toBeVisible();
  await expect(page.getByText("Each point is a month's average.")).toBeVisible();
  await page.getByRole("button", { name: "Month", exact: true }).click();
  await expect(row("182.5")).toBeVisible();

  // An impossible value is caught before it's sent.
  await page.getByLabel("Weight (lb)").fill("1800");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText("Weight should be between 40 and 1000 lb.");

  // Height in feet and inches; its tab charts BMI for the same period, and lists every height.
  await page.getByRole("button", { name: "Height" }).click();
  await expect(page.getByText("Add your height above to see your BMI.")).toBeVisible();
  await page.getByLabel("Feet").fill("5");
  await page.getByLabel("Inches").fill("10");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Latest BMI").locator("..")).toContainText("25.8");
  await expect(page.getByRole("img", { name: "BMI chart" })).toBeVisible();
  await expect(page.getByText(lastMonthName).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /^Edit 5 ft 10 in/ })).toBeVisible();

  // Tap a row to edit it.
  await page.getByRole("button", { name: "Weight" }).click();
  await page.getByRole("button", { name: "Next month" }).click();
  await row("180").click();
  const dialog = page.getByRole("dialog", { name: "Edit weight" });
  await dialog.getByLabel("Weight (lb)").fill("179");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Latest").locator("..")).toContainText("179 lb");

  // × deletes one, after a confirm.
  await page.getByRole("button", { name: "Previous month" }).click();
  await page.getByRole("button", { name: /^Delete 182.5 lb/ }).click();
  await page.getByRole("dialog", { name: "Delete this measurement?" }).getByRole("button", { name: "Delete" }).click();
  await expect(row("182.5")).toHaveCount(0);
  await expect(page.getByText(`Nothing logged in ${lastMonthName}.`)).toBeVisible();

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
