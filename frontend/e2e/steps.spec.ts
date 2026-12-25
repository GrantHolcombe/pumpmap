import { execFileSync } from "node:child_process";
import { apiEnv, backend, python } from "../playwright.config";
import { expect, test } from "./fixtures";

/** One of the owner's commands (python -m app.<name>), against the test database. */
const command = (...args: string[]) =>
  execFileSync(python, ["-m", ...args], { cwd: backend, env: { ...process.env, ...apiEnv }, encoding: "utf8" });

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

test("a browser with 3D off gets the muscles instead of the demo, and it's reported", async ({ page, signIn }) => {
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      return type.startsWith("webgl") ? null : real.call(this, type as "2d", ...(rest as []));
    } as typeof real;
  });
  await signIn();
  await page.getByLabel("Find an exercise").fill("Back Squat");
  await page.getByRole("link", { name: /^Back Squat/ }).first().click();
  await page.getByText("How to do it").click();
  const reported = page.waitForResponse((r) => r.url().endsWith("/api/demos/report"));
  await page.getByRole("button", { name: "Show the demo" }).click();
  await expect(page.getByRole("status").filter({ hasText: "can't show the 3D demo" })).toBeVisible();
  await expect(page.getByRole("figure")).toContainText("Works: Quads");
  const response = await reported;
  expect(response.status()).toBe(204);
  expect(response.request().postDataJSON()).toMatchObject({ outcome: "no-3d", webgl2: false });
});

test("a demo that didn't download can be tried again", async ({ page, signIn, allowConsole }) => {
  allowConsole(/GL Driver Message .*GPU stall due to ReadPixels/);
  allowConsole(/Failed to load resource: net::ERR_FAILED/); // the download blocked on purpose
  await signIn();
  await page.getByLabel("Find an exercise").fill("Back Squat");
  await page.getByRole("link", { name: /^Back Squat/ }).first().click();
  await page.getByText("How to do it").click();
  await page.route(/mannequin\.glb/, (route) => route.abort());
  await page.getByRole("button", { name: "Show the demo" }).click();
  await expect(page.getByRole("status").filter({ hasText: "didn't download" })).toBeVisible({ timeout: 20_000 });
  await page.unroute(/mannequin\.glb/);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("button", { name: "Pause the demo" })).toBeEnabled({ timeout: 20_000 });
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

test("the demo is drawn on the figure picked in Settings > Body map figure", async ({ page, signIn, allowConsole }) => {
  allowConsole(/GL Driver Message .*GPU stall due to ReadPixels/);
  await page.emulateMedia({ reducedMotion: "reduce" }); // stills: the same picture every time
  await signIn();
  const still = async () => {
    await page.goto("/");
    await page.getByLabel("Find an exercise").fill("Back Squat");
    await page.getByRole("link", { name: /^Back Squat/ }).first().click();
    await page.getByText("How to do it").click();
    await page.getByRole("button", { name: "Show the demo" }).click();
    const img = page.getByTestId("demo-still").locator("img").first();
    await expect(img).toBeVisible({ timeout: 20_000 });
    return img.getAttribute("src");
  };
  const shoulders = await still();
  expect(await still()).toBe(shoulders);

  await page.goto("/settings");
  const wider = page.getByRole("group", { name: "Body map figure" }).getByRole("button", { name: "Wider hips" });
  await wider.click();
  await expect(wider).toHaveAttribute("aria-pressed", "true");
  expect(await still()).not.toBe(shoulders);
});

test("a beta tester flags a demo with a note, it's still there later, and resolving clears it", async ({ page, signIn, allowConsole }) => {
  allowConsole(/GL Driver Message .*GPU stall due to ReadPixels/);
  const email = await signIn();
  // An exercise no other test flags, since resolving closes everyone's.
  const openDemo = async () => {
    await page.goto("/");
    await page.getByLabel("Find an exercise").fill("Trap Bar Deadlift");
    await page.getByRole("link", { name: /^Trap Bar Deadlift/ }).first().click();
    await page.getByText("How to do it").click();
    await page.getByRole("button", { name: "Show the demo" }).click();
    await expect(page.getByRole("button", { name: "Pause the demo" })).toBeEnabled({ timeout: 20_000 });
  };
  const box = page.getByRole("checkbox", { name: "This animation needs review" });
  await openDemo();
  await expect(box).toHaveCount(0); // not a tester yet

  command("app.beta", "add", email);
  await openDemo();
  await page.getByRole("button", { name: "Back view" }).click();
  await box.check();
  await expect(page.getByText("Flagged. Thanks!")).toBeVisible();
  await page.getByLabel(/What looks wrong/).fill("back bends at the top");
  await page.getByLabel(/What looks wrong/).press("Enter");
  await expect(page.getByText("Note saved.")).toBeVisible();

  await openDemo();
  await expect(box).toBeChecked();
  await expect(page.getByLabel(/What looks wrong/)).toHaveValue("back bends at the top");
  const report = command("app.demo_flags");
  expect(report).toContain("back view: back bends at the top");
  expect(report).not.toContain(email);

  command("app.demo_flags", "resolve", "Trap Bar Deadlift");
  await openDemo();
  await expect(box).not.toBeChecked();
  await box.check();
  await expect(page.getByText("Flagged. Thanks!")).toBeVisible();
  await box.uncheck();
  await expect(page.getByText("Flag removed.")).toBeVisible();
});

test("someone asks for a demo on an exercise without one, and it stays asked until it's cleared", async ({ page, signIn }) => {
  const email = await signIn();
  // An exercise no other test asks about, since clearing removes everyone's.
  const openSteps = async (name: string) => {
    await page.goto("/");
    await page.getByLabel("Find an exercise").fill(name);
    await page.getByRole("link", { name }).first().click();
    await page.getByText("How to do it").click();
  };
  const ask = page.getByRole("button", { name: "Request a demo" });
  await openSteps("Kickboard Swimming");
  expect((await ask.boundingBox())!.width).toBe(240); // as wide as "Show the demo"
  await ask.click();
  await expect(page.getByText("Demo requested. Thanks!")).toBeVisible();

  await openSteps("Kickboard Swimming");
  await expect(page.getByText("Demo requested. Thanks!")).toBeVisible();
  await expect(ask).toHaveCount(0);
  const report = command("app.demo_requests");
  expect(report).toContain("Kickboard Swimming: 1 person");
  expect(report).not.toContain(email);

  command("app.demo_requests", "clear", "Kickboard Swimming");
  await openSteps("Kickboard Swimming");
  await expect(ask).toBeVisible();
});
