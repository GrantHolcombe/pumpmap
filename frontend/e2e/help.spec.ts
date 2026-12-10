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
