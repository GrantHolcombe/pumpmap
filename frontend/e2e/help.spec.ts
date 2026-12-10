import { expect, test } from "./fixtures";

test("the knowledge base is public, and the app links into it", async ({ page, signIn }) => {
  // No sign-in needed, and an address without the final slash still works.
  await page.goto("/help/acute-load");
  await expect(page).toHaveURL(/\/help\/acute-load\/$/);
  await expect(page.getByRole("heading", { level: 1, name: "Acute load" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Freshness: recent days count more" })).toBeVisible();
  // Numbers come from the app's code.
  await expect(page.getByRole("row", { name: /Each set counts/ })).toHaveText(/1\s*0\.75\s*0\.56\s*0\.42\s*0\.32\s*0\.24\s*0\.18/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://pumpmap.app/help/acute-load/");

  // Pages link to each other, and back to the app.
  await page.getByRole("link", { name: "How PumpMap works" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "How PumpMap works" })).toBeVisible();
  await page.getByRole("main").getByRole("link", { name: /^Rest timer/ }).click();
  await expect(page.getByText("It starts at 2:00")).toBeVisible();

  // From the app: Settings > Help, and the Acute load note on the week summary.
  await signIn();
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("link", { name: "How PumpMap works" }).click();
  await expect(page).toHaveURL(/\/help\/$/);
  await expect(page.getByRole("main").getByRole("link", { name: /^Personal records/ })).toBeVisible();

  await page.goto("/");
  await page.getByLabel("Find an exercise").fill("Bench Press");
  await page.getByRole("link", { name: /^Bench Press/ }).first().click();
  await page.getByLabel("Weight (lb)", { exact: true }).fill("135");
  await page.getByRole("button", { name: "Log it" }).click();
  await expect(page.getByRole("status")).toHaveText("Logged");
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("link", { name: "Weekly summary" }).click();
  await page.getByRole("region", { name: "Acute load" }).getByRole("link", { name: "How it works" }).click();
  await expect(page).toHaveURL(/\/help\/acute-load\/#freshness$/);
  await expect(page.getByRole("heading", { name: "Freshness: recent days count more" })).toBeInViewport();
});

test("on a computer, help and legal use the width: a grid of pages, and an On this page list", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const columns = async () =>
    new Set(await page.locator(".index li").evaluateAll((els) => els.map((el) => el.getBoundingClientRect().x))).size;
  await page.goto("/legal/");
  expect(await columns()).toBe(2);
  await page.goto("/help/");
  expect(await columns()).toBe(3);

  await page.goto("/help/acute-load/");
  const toc = page.getByRole("navigation", { name: "On this page" });
  await toc.getByRole("link", { name: "The idea behind it" }).click();
  await expect(page).toHaveURL(/#background$/);
  await expect(page.getByRole("heading", { name: "The idea behind it" })).toBeInViewport();
  await expect(toc).toBeInViewport(); // it stays in view
  const line = (await page.getByRole("main").boundingBox())!.width;
  expect(line).toBeLessThanOrEqual(680);
});

test("on a tablet, the list of pages is a grid; on a phone, nothing changes", async ({ page }) => {
  for (const [width, columns] of [[768, 2], [390, 1]] as const) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/help/");
    const xs = await page.locator(".index li").evaluateAll((els) => els.map((el) => el.getBoundingClientRect().x));
    expect(new Set(xs).size).toBe(columns);
    await page.goto("/legal/privacy/");
    await expect(page.getByRole("navigation", { name: "On this page" })).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
});
