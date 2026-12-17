// The exercise demo contact sheets: `npm run poses:sheet -- <batch>...` (all batches when none is
// named), then open pose-sheet-<batch>.png (git-ignored). One sheet per batch in demos.ts's
// DEMO_BATCHES: every demo at the start, middle and end of its rep, light and dark, drawn by the
// real renderer (lib/mannequin.ts) in headless Chromium. Look at every new or changed pose here
// before it ships.
import { chromium } from "@playwright/test";
import { createServer } from "vite";
import { DEMO_BATCHES } from "../src/lib/demos.ts";

const batches = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(DEMO_BATCHES);
for (const b of batches)
  if (!DEMO_BATCHES[b]) throw new Error(`No demo batch "${b}" (there are: ${Object.keys(DEMO_BATCHES).join(", ")})`);

const root = new URL("..", import.meta.url).pathname.replace(/^\/(\w:)/, "$1");
const server = await createServer({ root, configFile: false, logLevel: "error", server: { port: 5199, strictPort: true } });
await server.listen();
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  for (const batch of batches) {
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    await page.goto(`http://localhost:5199/scripts/pose-sheet/index.html?batch=${batch}`);
    await page.waitForSelector("body[data-ready]", { timeout: 60_000 });
    const error = await page.locator("pre").textContent({ timeout: 1000 }).catch(() => null);
    const file = `pose-sheet-${batch}.png`;
    await page.screenshot({ path: `${root}/${file}`, fullPage: true });
    console.log(error ? `${file} failed:\n${error}` : `Wrote ${file}`);
    if (error) process.exitCode = 1;
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
