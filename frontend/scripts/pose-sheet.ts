// The exercise demo contact sheet: `npm run poses:sheet`, then open pose-sheet.png (git-ignored).
// Every demo at the start, middle and end of its rep, light and dark, drawn by the real renderer
// (lib/mannequin.ts) in headless Chromium. Look at every new or changed pose here before it ships.
import { chromium } from "@playwright/test";
import { createServer } from "vite";

const root = new URL("..", import.meta.url).pathname.replace(/^\/(\w:)/, "$1");
const server = await createServer({ root, configFile: false, logLevel: "error", server: { port: 5199, strictPort: true } });
await server.listen();
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await page.goto("http://localhost:5199/scripts/pose-sheet/index.html");
  await page.waitForSelector("body[data-ready]", { timeout: 60_000 });
  const error = await page.locator("pre").textContent().catch(() => null);
  await page.screenshot({ path: `${root}/pose-sheet.png`, fullPage: true });
  console.log(error ? `Failed:\n${error}` : "Wrote pose-sheet.png");
  if (error) process.exitCode = 1;
} finally {
  await browser.close();
  await server.close();
}
