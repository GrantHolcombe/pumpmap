import { execFileSync } from "node:child_process";
import { apiEnv, backend, python } from "../playwright.config";
import { expect, test } from "./fixtures";

/** Opts a user into beta with the real owner command (python -m app.beta add). */
function makeBeta(email: string) {
  execFileSync(python, ["-m", "app.beta", "add", email], { cwd: backend, env: { ...process.env, ...apiEnv } });
}

test("Beta is hidden while no experiment is running, even from beta testers", async ({ page, signIn }) => {
  const email = await signIn();
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByText("Body map figure")).toBeVisible();
  await expect(page.getByRole("heading", { name: /Beta/ })).toHaveCount(0);

  makeBeta(email);
  await page.reload(); // the app refreshes the account on start
  await expect(page.getByText("Body map figure")).toBeVisible();
  await expect(page.getByRole("heading", { name: /Beta/ })).toHaveCount(0);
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
