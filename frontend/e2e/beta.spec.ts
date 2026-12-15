import { execFileSync } from "node:child_process";
import type { Page } from "@playwright/test";
import { apiEnv, backend, python } from "../playwright.config";
import { expect, test } from "./fixtures";

/** Opts a user into beta with the real owner command (python -m app.beta add). */
function makeBeta(email: string) {
  execFileSync(python, ["-m", "app.beta", "add", email], { cwd: backend, env: { ...process.env, ...apiEnv } });
}

async function chooseVariant(page: Page, experiment: string, variant: string) {
  await page.goto("/settings");
  const group = page.getByRole("group", { name: experiment });
  // Wait for the choice to be saved on the account before moving on.
  const saved = page.waitForResponse((r) => r.url().endsWith("/api/me") && r.request().method() === "PATCH");
  await group.getByRole("radio", { name: new RegExp(`^${variant}`) }).check();
  await saved;
  await expect(group.getByRole("radio", { name: new RegExp(`^${variant}`) })).toBeChecked();
}

async function openExercise(page: Page, name: string) {
  await page.goto("/");
  await page.getByLabel("Find an exercise").fill(name);
  await page.getByRole("link", { name: new RegExp(`^${name}`) }).first().click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
}

test("only beta testers see the Beta section, with the defaults chosen", async ({ page, signIn }) => {
  const email = await signIn();
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByText("Body map figure")).toBeVisible();
  await expect(page.getByRole("heading", { name: /Beta/ })).toHaveCount(0);

  makeBeta(email);
  await page.reload(); // the app refreshes the account on start
  await expect(page.getByRole("heading", { name: /Beta/ })).toBeVisible();
  await expect(page.getByRole("group", { name: "Plate calculator" }).getByRole("radio", { checked: true })).toHaveAccessibleName(/Under the weight/);
  await expect(page.getByRole("group", { name: "Warm-up suggestions" }).getByRole("radio", { checked: true })).toHaveAccessibleName(/One tap adds them/);
});

test("plate calculator behind a button, warm-ups as a guide only", async ({ page, signIn }) => {
  makeBeta(await signIn());
  await chooseVariant(page, "Plate calculator", "Plates button");
  await chooseVariant(page, "Warm-up suggestions", "Guide only");

  await openExercise(page, "Back Squat");
  await page.getByLabel("Weight (lb)", { exact: true }).fill("225");
  await expect(page.getByRole("button", { name: /^Plates:/ })).toHaveCount(0); // no live line
  await page.getByRole("button", { name: "Plates and warm-ups" }).click();
  const dialog = page.getByRole("dialog", { name: "Plates" });
  await expect(dialog.getByText("45 × 2", { exact: true })).toBeVisible();
  await expect(dialog.getByRole("list", { name: "Suggested warm-up sets" }).getByRole("listitem")).toHaveCount(5);
  await expect(dialog.getByRole("button", { name: "Add warm-ups" })).toHaveCount(0);
});

test("a slow page load shows the full-screen loader, then the page", async ({ page, signIn }) => {
  await signIn();
  // Hold the routines list for a second: longer than the loader's 300 ms threshold.
  await page.route("**/api/routines", async (route) => {
    await new Promise((r) => setTimeout(r, 1000));
    await route.continue();
  });
  await page.getByRole("link", { name: "Routines" }).click();
  await expect(page.getByRole("status", { name: "Loading" })).toBeVisible();
  await expect(page.getByRole("status", { name: "Loading" })).toBeHidden();
  await expect(page.getByRole("link", { name: "+ New routine" })).toBeVisible();
});
