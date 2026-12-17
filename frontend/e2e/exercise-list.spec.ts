import { expect, test } from "./fixtures";

// The exercise list that scales to ~800 (components/ExerciseBrowser.vue): closed muscle-group
// sections, a flat ranked search, Your exercises.

test("open a section, log from it, and come back to it still open", async ({ page, signIn }) => {
  await signIn();
  const legs = page.locator("details").filter({ has: page.locator("summary", { hasText: /^Legs/ }) });
  await expect(legs).not.toHaveAttribute("open");
  await expect(page.getByRole("link", { name: /^Hip Thrust/ })).toHaveCount(0);

  await legs.locator("summary").click();
  await expect(legs).toHaveAttribute("open", "");
  // Our own first, then the imported ones: Back Squat opens the section.
  await expect(legs.getByRole("link").first()).toHaveAccessibleName(/^Back Squat/);
  await legs.getByRole("link", { name: /^Hip Thrust/ }).click();
  await expect(page.getByRole("heading", { name: "Hip Thrust" })).toBeVisible();
  await page.getByLabel("Weight (lb)", { exact: true }).fill("135");
  await page.getByRole("button", { name: "Log it" }).click();
  await expect(page.getByRole("status")).toHaveText("Logged");

  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByRole("heading", { name: "Recent" })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Hip Thrust/ }).first()).toBeVisible();
  await expect(legs).toHaveAttribute("open", "");
});

test("search finds an exercise in a closed section, ranked first", async ({ page, signIn }) => {
  await signIn();
  await expect(page.locator("details[open]")).toHaveCount(0);
  await page.getByLabel("Find an exercise").fill("romanian deadlift");
  const results = page.getByRole("list", { name: "Search results" });
  // Starts with beats contains: Romanian Deadlift before Dumbbell Romanian Deadlift.
  await expect(results.getByRole("link").first()).toHaveAccessibleName(/^Romanian Deadlift/);
  await expect(results.getByRole("link", { name: /^Dumbbell Romanian Deadlift/ })).toBeVisible();
  await results.getByRole("link").first().click();
  await expect(page.getByRole("heading", { name: "Romanian Deadlift" })).toBeVisible();
});

test("search knows gym shorthand: RDL, OHP, db", async ({ page, signIn }) => {
  await signIn();
  const search = page.getByLabel("Find an exercise");
  const results = page.getByRole("list", { name: "Search results" });
  await search.fill("RDL");
  await expect(results.getByRole("link").first()).toHaveAccessibleName(/^Romanian Deadlift/);
  await expect(results.getByRole("link", { name: /^Dumbbell Romanian Deadlift/ })).toBeVisible();
  await search.fill("ohp");
  await expect(results.getByRole("link").first()).toHaveAccessibleName(/^Overhead Press/);
  await search.fill("db bench");
  await expect(results.getByRole("link").first()).toHaveAccessibleName(/^Dumbbell Bench Press/);
});

test("search finds an imported exercise, after our own on the same match", async ({ page, signIn }) => {
  await signIn();
  const search = page.getByLabel("Find an exercise");
  const results = page.getByRole("list", { name: "Search results" });
  // "curl" is in Barbell Curl (ours) and Zottman Curl (imported from free-exercise-db).
  await search.fill("curl");
  await expect(results.getByRole("link").first()).toHaveAccessibleName(/^Barbell Curl/);
  await search.fill("zottman");
  await results.getByRole("link", { name: /^Zottman Curl/ }).click();
  await expect(page.getByRole("heading", { name: "Zottman Curl" })).toBeVisible();
  await page.getByLabel("Weight (lb)", { exact: true }).fill("25");
  await page.getByRole("button", { name: "Log it" }).click();
  await expect(page.getByRole("status")).toHaveText("Logged");
});

test("the routine editor picks from the same sections", async ({ page, signIn }) => {
  await signIn();
  await page.goto("/routines/new");
  await page.getByLabel("Name").fill("Core day");
  await page.locator("summary", { hasText: /^Core/ }).click();
  await page.getByRole("button", { name: /^Plank/ }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Plank" }).first()).toBeVisible();
  await page.getByRole("button", { name: "Save routine" }).click();
  await expect(page).toHaveURL("/routines");
  await expect(page.getByText("Plank")).toBeVisible();
});
