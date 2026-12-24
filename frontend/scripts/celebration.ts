// The new-PR screen's mannequin (components/PrCelebration.vue), drawn ahead of time so phones need
// no 3D for it: `npm run celebration` draws the move (scripts/celebration/move.ts) with the demo
// renderer into pose-sheet-celebration.png (git-ignored), both builds on the screen's dark overlay.
// Look at it, then `npm run celebration -- --write` puts the sheets in src/assets/celebration/.
// Run it again after changing the move, the model, its muscles or a build.
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import sharp from "sharp";
import { createServer } from "vite";
import type { Box, Draw } from "./celebration/main.ts";

const root = new URL("..", import.meta.url).pathname.replace(/^\/(\w:)/, "$1");
const SHAPES = ["shoulders", "hips"] as const;
const server = await createServer({
  root,
  configFile: false,
  cacheDir: "node_modules/.vite-pose-sheet",
  logLevel: "error",
  optimizeDeps: { entries: ["scripts/celebration/index.html"] },
  // Not watching: writing a sheet would reload the page that's drawing the next one.
  server: { port: 5199, strictPort: true, hmr: false, watch: null },
});
await server.listen();
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.error(String(e)));
  await page.goto("http://localhost:5199/scripts/celebration/index.html");
  await page.waitForSelector("body[data-ready]", { state: "attached" });
  const run = (o: Parameters<Draw>[0]) => page.evaluate((o) => (window as unknown as { draw: Draw }).draw(o), o);
  // Both builds share one crop, so one set of numbers (SHEET) fits either.
  const boxes: Box[] = [];
  for (const shape of SHAPES) boxes.push((await run({ shape })).tight);
  const edge = (i: 0 | 1, pick: (...n: number[]) => number, far: boolean) => pick(...boxes.map((b) => b[i] + (far ? b[(i + 2) as 2 | 3] : 0)));
  const [x, y] = [edge(0, Math.min, false), edge(1, Math.min, false)];
  const box: Box = [x, y, edge(0, Math.max, true) - x, edge(1, Math.max, true) - y];
  const drawn: Buffer[] = [];
  for (const shape of SHAPES) {
    const png = Buffer.from((await run({ shape, box })).sheet!.split(",")[1]!, "base64");
    const webp = await sharp(png).webp({ quality: 60, alphaQuality: 50, effort: 6 }).toBuffer();
    console.log(`${shape}: ${(webp.length / 1024).toFixed(0)} KB`);
    drawn.push(await sharp(webp).flatten({ background: "#22252b" }).png().toBuffer());
    if (process.argv.includes("--write")) {
      mkdirSync(`${root}/src/assets/celebration`, { recursive: true });
      writeFileSync(`${root}/src/assets/celebration/pr-move-${shape}.webp`, webp);
      console.log(`Wrote src/assets/celebration/pr-move-${shape}.webp`);
    }
  }
  const { width, height } = await sharp(drawn[0]).metadata();
  await sharp({ create: { width: width! * 2, height: height!, channels: 3, background: "#22252b" } })
    .composite(drawn.map((input, i) => ({ input, left: i * width!, top: 0 })))
    .png()
    .toFile(`${root}/pose-sheet-celebration.png`);
  console.log("Wrote pose-sheet-celebration.png");
} finally {
  await browser.close();
  await server.close();
}
