import type { Page } from "@playwright/test";
import { expect, signInAs, test } from "./fixtures";

// Sharing a routine by link: someone Pro sends it, anyone can add it.

const newEmail = () => `e2e-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;

async function makeRoutine(page: Page, name: string) {
  await page.goto("/routines/new");
  await page.getByLabel("Name").fill(name);
  const search = page.getByLabel("Add an exercise");
  for (const exercise of ["Back Squat", "Bench Press"]) {
    await search.fill(exercise);
    await search.press("Enter");
  }
  await page.getByRole("button", { name: "Save routine" }).click();
  await expect(page).toHaveURL("/routines");
}

/** Makes a link to the one routine on the Routines screen; returns its path. */
async function shareIt(page: Page): Promise<string> {
  await page.getByRole("link", { name: "Edit" }).click();
  await page.getByRole("button", { name: "Share routine" }).click();
  const dialog = page.getByRole("dialog", { name: "Share routine" });
  await dialog.getByRole("button", { name: "Create link" }).click();
  const url = await dialog.getByText(/\/r\/[\w-]+$/).textContent();
  return new URL(url!).pathname;
}

async function signOut(page: Page) {
  await page.evaluate(() => localStorage.clear());
}

test("share a routine, and a signed-out friend adds it by signing up", async ({ page, signIn }) => {
  await signIn();
  await makeRoutine(page, "Leg and chest day");
  const link = await shareIt(page);

  // Their own link: they already have it.
  await page.goto(link);
  await page.getByRole("button", { name: "Add to my routines" }).click();
  await expect(page.getByText("You already have this routine.")).toBeVisible();

  // Signed out: the routine is there to see.
  await signOut(page);
  await page.goto(link);
  await expect(page.getByRole("heading", { name: "Leg and chest day" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Exercises" }).getByRole("listitem")).toHaveCount(2);
  await page.getByRole("button", { name: "Add to my routines" }).click();
  await expect(page).toHaveURL("/signin");
  await expect(page.getByText("Sign in to add the routine")).toBeVisible();

  // Signing up adds it and lands on it.
  await signInAs(page, newEmail(), { from: "here", to: /\/routines\/\d+\?added=1$/ });
  await expect(page.getByText("Added from a shared link.")).toBeVisible();
  await expect(page.getByLabel("Name")).toHaveValue("Leg and chest day");

  // The same link again finds the copy instead of making another.
  await page.goto(link);
  await page.getByRole("button", { name: "Add to my routines" }).click();
  await page.getByRole("link", { name: "Open it" }).click();
  await expect(page).toHaveURL(/\/routines\/\d+$/);
  await page.goto("/routines");
  await expect(page.getByText("Leg and chest day")).toHaveCount(1);
});

test("a turned-off link says so", async ({ page, signIn, allowConsole }) => {
  allowConsole(/status of 404/);
  await signIn();
  await makeRoutine(page, "Day 1");
  const link = await shareIt(page);
  const dialog = page.getByRole("dialog", { name: "Share routine" });
  await dialog.getByRole("button", { name: "Turn off link" }).click();
  await dialog.getByRole("button", { name: "Turn off", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Create link" })).toBeVisible();

  await signOut(page);
  await page.goto(link);
  await expect(page.getByRole("heading", { name: "This link isn't active" })).toBeVisible();
  await page.getByRole("link", { name: "Get started" }).click();
  await expect(page).toHaveURL("/signin");
});

test("a free account can start a received routine, but not edit or share it", async ({ page, signIn }) => {
  await signIn();
  await makeRoutine(page, "Free taste");
  const link = await shareIt(page);

  await signOut(page);
  await signInAs(page, newEmail());
  await page.route("**/api/me", async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), plan: "free", pro: false, billing_enabled: true } });
  });
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("pumpmap.session")!).user.pro))
    .toBe(false);

  await page.goto(link);
  await page.getByRole("button", { name: "Add to my routines" }).click();
  await expect(page.getByText("Added from a shared link.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save routine" })).toHaveCount(0);
  await expect(page.getByLabel("Add an exercise")).toHaveCount(0);
  await page.getByRole("button", { name: "Share routine" }).click();
  await expect(page.getByRole("dialog", { name: "Part of Pro" })).toContainText("Sharing a routine is part of");
  await page.getByRole("button", { name: "Not now" }).click();

  await page.getByRole("button", { name: "Start routine" }).click();
  await expect(page).toHaveURL(/\/\?day=/);
  await expect(page.getByRole("link", { name: "Next: Back Squat" })).toBeVisible();
  await page.unrouteAll({ behavior: "ignoreErrors" });
});
