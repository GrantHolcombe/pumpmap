import { expect, test } from "./fixtures";

test("an exercise shows how to do it, collapsed until tapped", async ({ page, signIn }) => {
  await signIn();
  await page.getByLabel("Find an exercise").fill("Plank");
  await page.getByRole("link", { name: /^Plank/ }).first().click();
  await expect(page.getByRole("heading", { name: "Plank" })).toBeVisible();

  const steps = page.getByRole("group").filter({ hasText: "How to do it" });
  await expect(steps.getByRole("listitem").first()).toBeHidden();
  await page.getByText("How to do it").click();
  await expect(steps.getByRole("listitem").first()).toHaveText(/forearms and toes/);
});

test("steps that didn't load (an old offline copy) can be fetched again", async ({ page, signIn }) => {
  await signIn();
  // The first answer is an exercise saved before steps existed, as the offline cache may hold.
  let stale = true;
  await page.route(/\/api\/exercises\/\d+$/, async (route) => {
    if (!stale) return route.continue();
    const res = await route.fetch();
    const { steps: _steps, ...old } = await res.json();
    await route.fulfill({ response: res, json: old });
  });
  await page.getByLabel("Find an exercise").fill("Plank");
  await page.getByRole("link", { name: /^Plank/ }).first().click();
  await expect(page.getByRole("status").filter({ hasText: "didn't load" })).toBeVisible();

  stale = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("How to do it", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toBeHidden();
});

test("an exercise with pose data shows the demo on request, with views, and it pauses on a tap", async ({ page, signIn, allowConsole }) => {
  // CI's Chrome draws WebGL in software (SwiftShader), and says so; a real GPU doesn't.
  allowConsole(/GL Driver Message .*GPU stall due to ReadPixels/);
  await signIn();
  await page.getByLabel("Find an exercise").fill("Back Squat");
  await page.getByRole("link", { name: /^Back Squat/ }).first().click();
  await page.getByText("How to do it").click();
  // Read the steps first; the demo loads only when asked.
  await page.getByRole("button", { name: "Show the demo" }).click();
  const demo = page.getByRole("button", { name: "Pause the demo" });
  await expect(demo).toBeEnabled({ timeout: 20_000 });
  await page.getByRole("button", { name: "Side view" }).click();
  await expect(page.getByRole("button", { name: "Side view" })).toHaveAttribute("aria-pressed", "true");
  await demo.click();
  await expect(page.getByRole("button", { name: "Play the demo" })).toHaveAttribute("aria-pressed", "true");
  // The buttons line up with the views bar.
  const box = (role: "button" | "group", name: string) => page.getByRole(role, { name }).boundingBox();
  expect((await box("button", "Hide the demo"))!.width).toBeCloseTo((await box("group", "Demo view"))!.width, 0);
  await page.getByRole("button", { name: "Hide the demo" }).click();
  await expect(page.getByRole("button", { name: "Play the demo" })).toBeHidden();
  await expect(page.getByRole("button", { name: "Show the demo" })).toBeVisible();
});
