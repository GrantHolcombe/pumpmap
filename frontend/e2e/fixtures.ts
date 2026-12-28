// Shared test setup (pattern from Setups.Bike's e2e/fixtures.ts):
// - every test fails on a browser console error or warning, or an uncaught exception, so Vue
//   warnings and real bugs get fixed instead of piling up;
// - every test gets its own made-up client IP (the API's per-IP sign-in limit) and a
//   `signIn()` that signs in as a brand-new user, so tests never share data.
import { test as base, expect, type Locator, type Page } from "@playwright/test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { CODE_DIR } from "../playwright.config";

// Only noise we can't fix, each with a reason.
const IGNORED: RegExp[] = [
  // Chrome notes that we called preventDefault() on beforeinstallprompt: on purpose, so Settings
  // can offer its own Install button (src/lib/install.ts).
  /Banner not shown: beforeinstallpromptevent/,
  // The offline test cuts the network on purpose; the failed request is logged by the browser.
  /Failed to load resource: net::ERR_INTERNET_DISCONNECTED/,
];

// Per-test extra allowances (set through the allowConsole fixture).
const allowed: RegExp[] = [];

const randomIp = () => `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250) + 1).join(".")}`;

export const test = base.extend<{
  consoleProblems: string[];
  /** Expect a console message this test causes on purpose (e.g. the 401 for a wrong code). */
  allowConsole: (pattern: RegExp) => void;
  signIn: () => Promise<string>;
}>({
  allowConsole: async ({}, use) => {
    allowed.length = 0;
    await use((pattern) => allowed.push(pattern));
  },
  context: async ({ context }, use) => {
    await context.setExtraHTTPHeaders({ "x-e2e-client-ip": randomIp() });
    await use(context);
  },
  consoleProblems: [
    async ({ page }, use, testInfo) => {
      const problems: string[] = [];
      page.on("console", (msg) => {
        if (msg.type() !== "error" && msg.type() !== "warning") return;
        const text = msg.text();
        if ([...IGNORED, ...allowed].some((re) => re.test(text))) return;
        problems.push(`[console.${msg.type()}] ${text.split("\n")[0]!.slice(0, 300)}`);
      });
      page.on("pageerror", (err) => problems.push(`[uncaught] ${err.message.slice(0, 300)}`));
      await use(problems);
      if (problems.length) {
        await testInfo.attach("console-problems", { body: problems.join("\n"), contentType: "text/plain" });
      }
      expect(problems, "browser console errors/warnings during this test").toEqual([]);
    },
    { auto: true },
  ],
  signIn: async ({ page }, use) => {
    await use(() => signInAsNewUser(page));
  },
});

/** Pointing at a chart shows the nearest point's detail, without having to hit the point. */
export async function expectPointDetail(page: Page, chart: Locator) {
  const drawn = () => chart.evaluate((c: HTMLCanvasElement) => c.toDataURL());
  await expect
    .poll(async () => {
      const before = await drawn();
      await page.waitForTimeout(200);
      return before === (await drawn()); // the opening animation has finished
    })
    .toBe(true);
  const still = await drawn();
  await chart.hover({ position: { x: 80, y: 30 } });
  await expect.poll(drawn).not.toBe(still);
}

/** Signs in through the real screens as a new user; returns the email. */
export async function signInAsNewUser(page: Page): Promise<string> {
  return signInAs(page, `e2e-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`);
}

/** Signs in with a given address (a new account if it has none). `from: "here"` starts on the
 *  sign-in screen already open; `to` is where signing in should land. */
export async function signInAs(
  page: Page,
  email: string,
  { from, to = "/" }: { from?: "here"; to?: string | RegExp } = {},
): Promise<string> {
  // A code file left from an earlier sign-in with this address would be read before the new one.
  rmSync(resolve(CODE_DIR, `${email}.txt`), { force: true });
  if (from !== "here") await page.goto("/signin");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a code" }).click();
  const code = await readCode(email);
  // The six boxes advance as you type, like a person (or iOS's one-time-code fill) would.
  await page.getByLabel("Digit 1 of 6").click();
  await page.keyboard.type(code);
  await expect(page).toHaveURL(to);
  return email;
}

async function readCode(email: string): Promise<string> {
  const file = resolve(CODE_DIR, `${email}.txt`);
  for (let i = 0; i < 50; i++) {
    if (existsSync(file)) return readFileSync(file, "utf8").trim();
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`no sign-in code was written for ${email}`);
}

export { expect };
