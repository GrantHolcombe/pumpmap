import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// Supersets (2026-12-22): a routine's exercises done in turns, each round adding a set to one entry.

const weight = (page: Page) => page.getByLabel("Weight (lb)", { exact: true });

async function logRound(page: Page, exercise: string, lb: string) {
  await expect(page.getByRole("heading", { name: exercise, level: 1 })).toBeVisible();
  await expect(page.getByLabel("Sets", { exact: true })).toHaveValue("1");
  await weight(page).fill(lb);
  await page.getByRole("button", { name: "Log it" }).click();
  await expect(page.getByRole("region", { name: "Just logged" })).toBeVisible();
}
const next = (page: Page, name: string) =>
  page.getByRole("region", { name: "Just logged" }).getByRole("link", { name: `Next: ${name}` });

/** A routine of Bench Press + Barbell Row for two rounds, then Back Squat, started. */
async function startSuperset(page: Page) {
  await page.goto("/routines/new");
  await page.getByLabel("Name").fill("Upper");
  const search = page.getByLabel("Add an exercise");
  for (const name of ["Bench Press", "Barbell Row", "Back Squat"]) {
    await search.fill(name);
    await search.press("Enter");
  }
  await page.getByRole("button", { name: "Superset Bench Press with Barbell Row" }).click();
  const rounds = page.getByRole("group", { name: "Superset A rounds" });
  await expect(rounds).toContainText("3 rounds");
  await rounds.getByRole("button", { name: "Fewer rounds" }).click();
  await expect(rounds).toContainText("2 rounds");
  await page.getByRole("button", { name: "Save routine" }).click();
  await expect(page.getByText("Bench Press + Barbell Row · Back Squat")).toBeVisible();
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page).toHaveURL(/\/\?day=/);
}

test("group exercises, then alternate between them round by round", async ({ page, signIn }) => {
  await signIn();
  await startSuperset(page);
  await page.getByRole("link", { name: "Next: Bench Press" }).click();

  await expect(page.getByText("A1, round 1 of 2")).toBeVisible();
  await logRound(page, "Bench Press", "135");
  // Straight to the second exercise: no rest until the round is done.
  await expect(page.getByText("Rest after A2, when the round is done.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Rest \d/ })).toHaveCount(0);
  await next(page, "Barbell Row").click();
  await logRound(page, "Barbell Row", "95");
  await expect(page.getByRole("button", { name: /^Rest \d/ })).toBeVisible();

  // Round 2 opens with the set just done, and joins the same entry.
  await next(page, "Bench Press").click();
  await expect(page.getByText("A1, round 2 of 2")).toBeVisible();
  await expect(weight(page)).toHaveValue("135");
  await logRound(page, "Bench Press", "140");
  await expect(page.getByRole("button", { name: /^Edit 2 sets/ })).toHaveCount(1);
  await next(page, "Barbell Row").click();
  await logRound(page, "Barbell Row", "95");
  await expect(next(page, "Back Squat")).toBeVisible();

  await page.getByRole("button", { name: "Back" }).click();
  const progress = page.getByRole("region", { name: "Routine: Upper" });
  await expect(progress).toContainText("2 of 3");
  await expect(progress).toContainText("2 of 2 rounds");
});

test("a round logged offline still takes turns, and joins its entry when it syncs", async ({ page, context, signIn }) => {
  await signIn();
  await startSuperset(page);
  await page.getByRole("link", { name: "Next: Bench Press" }).click();
  await logRound(page, "Bench Press", "135");

  // Round 2 without signal ("Log another" skips the row, as anyone can).
  await context.setOffline(true);
  await page.getByRole("button", { name: "Log another" }).click();
  await logRound(page, "Bench Press", "140");
  await expect(page.getByText("waiting to sync")).toBeVisible();
  await expect(page.getByText("A1, round 2 of 2")).toBeVisible();
  await expect(next(page, "Barbell Row")).toBeVisible();

  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.getByRole("button", { name: /^Edit 2 sets/ })).toHaveCount(1);
  await expect(page.getByText("waiting to sync")).toHaveCount(0);
});
