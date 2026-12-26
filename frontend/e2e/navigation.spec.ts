import { expect, test } from "./fixtures";

// The progress chart and the log both have a Back button. The chart's used to open the log as a
// new page, so the log's Back returned to the chart and the two looped with no way home.
test("Back from the progress chart and then the log goes home", async ({ page, signIn }) => {
  await signIn();
  const home = page.getByLabel("Find an exercise");
  const openTreadmill = async () => {
    await home.fill("Treadmill");
    await page.getByRole("link", { name: /^Treadmill/ }).first().click();
    await expect(page.getByLabel("Minutes", { exact: true })).toBeVisible();
    return new URL(page.url()).pathname;
  };
  await openTreadmill();
  await page.getByLabel("Minutes", { exact: true }).fill("20");
  await page.getByRole("button", { name: "Log it" }).click();
  await expect(page.getByRole("status")).toHaveText("Logged");

  // Back and forth a couple of times, then home.
  for (let i = 0; i < 2; i++) {
    await page.getByRole("link", { name: "View progress chart" }).click();
    await expect(page.getByText("Minutes logged that day.")).toBeVisible();
    await page.getByRole("button", { name: "Back to logging" }).click();
    await expect(page.getByLabel("Minutes", { exact: true })).toBeVisible();
  }
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(home).toBeVisible();

  // The chart opened directly (a shared link, a reload): Back goes to the log, then home.
  const log = await openTreadmill();
  await page.goto(`${log}/progress`);
  await page.getByRole("button", { name: "Back to logging" }).click();
  await expect(page).toHaveURL(new RegExp(`${log}$`));
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(home).toBeVisible();
});

// On iPhone, Back could leave Home blank until you scrolled (lib/leave-screen.ts). Chrome paints it
// fine either way, so these check what causes it: the page moving while the screens swap.
test("Back to a Home left far down opens at the top, with the browser restoring nothing", async ({ page, signIn }) => {
  await page.setViewportSize({ width: 402, height: 874 });
  await signIn();
  await page.locator("summary", { hasText: /^Legs/ }).click();
  await page.getByRole("link", { name: /^Hip Thrust/ }).click();
  await page.getByText("How to do it").click();
  expect(await page.evaluate(() => history.scrollRestoration)).toBe("manual");
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.getByRole("link", { name: /^Hip Thrust/ })).toBeAttached();
  expect(await page.evaluate(() => scrollY)).toBe(0);
});

test("Back from a scrolled exercise goes to the top before the screens swap", async ({ page, signIn }) => {
  await page.setViewportSize({ width: 402, height: 700 });
  await signIn();
  await page.getByLabel("Find an exercise").fill("Medicine Ball Crunch");
  await page.getByRole("link", { name: /^Medicine Ball Crunch/ }).first().click();
  await page.getByText("How to do it").click();
  await expect(page.getByRole("button", { name: "Request a demo" })).toBeVisible();
  await page.evaluate(() => {
    window.scrollTo(0, 400);
    const seen: string[] = [];
    Object.assign(window, { seen });
    addEventListener("scroll", () => {
      const screen = document.querySelector("#app h1")?.textContent;
      if (scrollY === 0) seen.push(screen ?? "");
    });
  });
  expect(await page.evaluate(() => scrollY)).toBe(400);
  // Not Playwright's click, which scrolls to the button first.
  await page.getByRole("button", { name: "Back", exact: true }).evaluate((b: HTMLElement) => b.click());
  await expect(page.getByLabel("Find an exercise")).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual(["Medicine Ball Crunch"]);
});
