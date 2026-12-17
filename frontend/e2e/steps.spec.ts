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
