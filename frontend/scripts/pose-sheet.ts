// The exercise demo contact sheets: `npm run poses:sheet -- <batch>...` (all batches when none is
// named), then open pose-sheet-<batch>-light.png and -dark.png (git-ignored). A pair per batch in demos.ts's
// DEMO_BATCHES: every demo at the start, middle and end of its rep, light and dark, drawn by the
// real renderer (lib/mannequin.ts) in headless Chromium. Look at every new or changed pose here
// before it ships. `muscles` draws the muscle regions instead (lib/muscle-map.ts), one at a time.
// `--hips` draws the wider-hipped build (lib/body-build.ts) into pose-sheet-<batch>-hips-*.png.
// `--demo "Front Squat"` (again for more) draws a film strip of just that demo, seven moments of the
// rep instead of three, into pose-sheet-strip-light.png: for a new, changed or flagged demo.
// `--check` draws no sheets and only prints where equipment sinks into the body, which is quicker.
import { chromium } from "@playwright/test";
import { createServer } from "vite";
import { DEMO_BATCHES, DEMOS } from "../src/lib/demos.ts";

const hips = process.argv.includes("--hips");
const check = process.argv.includes("--check");
const args = process.argv.slice(2);
const strip = args.filter((_, i) => args[i - 1] === "--demo");
for (const d of strip) if (!DEMOS[d]) throw new Error(`No demo "${d}"`);
const named = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--demo");
const batches = strip.length ? ["strip"] : named.length ? named : Object.keys(DEMO_BATCHES);
for (const b of batches)
  if (!DEMO_BATCHES[b] && b !== "muscles" && b !== "strip")
    throw new Error(`No demo batch "${b}" (there are: ${Object.keys(DEMO_BATCHES).join(", ")}, or muscles)`);

const root = new URL("..", import.meta.url).pathname.replace(/^\/(\w:)/, "$1");
// Its own dependency cache: sharing the dev server's would re-optimize it under a running
// `npm run dev`, which then answers 504 (Outdated Optimize Dep) until restarted.
const server = await createServer({
  root,
  configFile: false,
  cacheDir: "node_modules/.vite-pose-sheet",
  logLevel: "error",
  server: { port: 5199, strictPort: true },
});
await server.listen();
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  const sheet = async (batch: string) => {
    const page = await browser.newPage({ viewport: { width: 2000, height: 900 } });
    await page.goto(`http://localhost:5199/scripts/pose-sheet/index.html?batch=${batch}${hips ? "&shape=hips" : ""}${check ? "&check=1" : ""}${strip.map((d) => `&demo=${encodeURIComponent(d)}`).join("")}`);
    await page.waitForSelector("body[data-ready]", { timeout: 180_000 });
    const error = await page.locator("pre").textContent({ timeout: 1000 }).catch(() => null);
    if (error) {
      console.log(`${batch} failed:\n${error}`);
      process.exitCode = 1;
    }
    for (const section of check ? [] : await page.locator("section").all()) {
      const theme = (await section.getAttribute("data-theme"))!;
      // Past this height Chromium repeats the top of the page instead of drawing the rest, which
      // hid the last machines in dark mode until 2026-12-22.
      const { height } = (await section.boundingBox())!;
      if (height > 8192) throw new Error(`${batch}'s ${theme} sheet is ${height} px tall, over the 8,192 a screenshot can hold: split the batch`);
      const file = `pose-sheet-${batch}${hips ? "-hips" : ""}-${theme}.png`;
      await section.screenshot({ path: `${root}/${file}` });
      console.log(`Wrote ${file}`);
    }
    for (const line of await page.locator(".overlap").allTextContents()) console.log(`  overlap: ${line}`);
    await page.close();
  };
  // A few at a time: each draws on the CPU.
  const queue = [...batches];
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let b = queue.shift(); b; b = queue.shift()) await sheet(b);
    }),
  );
} finally {
  await browser.close();
  await server.close();
}
