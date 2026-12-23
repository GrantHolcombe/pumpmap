// The flat body map's art, generated from the demo mannequin (Grant, 2026-12-17: one source for
// the figure): `npm run body:art` traces both builds (scripts/body-art/trace.ts) and draws them
// beside the art the app has now, light and dark, in pose-sheet-body-map.png (git-ignored). Look
// at it, then `npm run body:art -- --write` puts the new art in src/lib/body-art.json. Run it after
// changing a muscle's outline or a build; trace.test.ts fails until the two match again.
import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { chromium } from "@playwright/test";
import { createServer } from "vite";
import type { Figure } from "../src/lib/body-figures.ts";
import type { BodyShape } from "../src/lib/session.ts";

const root = new URL("..", import.meta.url).pathname.replace(/^\/(\w:)/, "$1");
const server = await createServer({ root, configFile: false, cacheDir: "node_modules/.vite-pose-sheet", logLevel: "error", server: { middlewareMode: true }, appType: "custom" });
const SHAPES: readonly BodyShape[] = ["shoulders", "hips"];
const made = {} as Record<BodyShape, Figure>;
let current: Record<BodyShape, Figure>;
try {
  const { skin } = (await server.ssrLoadModule("/src/lib/mannequin.ts")) as typeof import("../src/lib/mannequin.ts");
  const { trace, STANDING } = (await server.ssrLoadModule("/scripts/body-art/trace.ts")) as typeof import("./body-art/trace.ts");
  current = ((await server.ssrLoadModule("/src/lib/body-figures.ts")) as typeof import("../src/lib/body-figures.ts")).FIGURES;
  const glb = readFileSync(`${root}/src/assets/mannequin/mannequin.glb`);
  const bytes = glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer;
  for (const shape of SHAPES) made[shape] = trace(await skin(bytes, STANDING, shape), shape);
} finally {
  await server.close();
}
const kb = (f: unknown) => `${(JSON.stringify(f).length / 1024).toFixed(1)} KB (${(gzipSync(JSON.stringify(f)).length / 1024).toFixed(1)} gzipped)`;
console.log(`Current art ${kb(current)}, generated ${kb(made)}`);

if (process.argv.includes("--write")) {
  // A shape a line, so a change reads as the muscles it moved.
  const text = JSON.stringify(made, null, 1).replace(/\{\s+"region": (.*),\s+"d": (.*)\s+\}/g, '{ "region": $1, "d": $2 }');
  writeFileSync(`${root}/src/lib/body-art.json`, `${text}\n`);
  console.log("Wrote src/lib/body-art.json");
}

/** A made-up week, as the Acute load card would shade it. */
const HEAT: Record<string, number> = { chest: 1, shoulders: 0.6, triceps: 0.55, quadriceps: 0.8, glutes: 0.6, hamstrings: 0.35, lats: 0.7, "middle back": 0.45, biceps: 0.4, abdominals: 0.25 };
let uid = 0;
// As components/BodyMap.vue draws it.
const svg = (f: Figure, side: "front" | "back", width: number) => {
  const id = `c${uid++}`;
  const half = f[side]
    .map((r) => `<path d="${r.d}" class="region" style="--o:${HEAT[r.region] ? 0.25 + 0.75 * HEAT[r.region]! : 0}"/>`)
    .join("");
  return `<svg viewBox="0 0 200 440" width="${width}"><defs><clipPath id="${id}"><path d="${f.outline}"/></clipPath></defs><path d="${f.outline}" class="body"/><g clip-path="url(#${id})"><g>${half}</g><g transform="translate(200 0) scale(-1 1)">${half}</g></g><path d="${f.outline}" class="outline"/></svg>`;
};
const THEMES = {
  light: "--surface:#fff;--surface-2:#eef0f3;--muted:#5d6573;--accent:#e85f00;--text:#15171b",
  dark: "--surface:#1e2127;--surface-2:#272b33;--muted:#9aa1ad;--accent:#ff7a1a;--text:#f2f3f5",
};
const NAMES = { shoulders: "Broader shoulders", hips: "Wider hips" };
const cell = (f: Figure, label: string) =>
  `<div class="cell"><h3>${label}</h3>${svg(f, "front", 215)}${svg(f, "back", 215)}<span class="small">${svg(f, "front", 85)}${svg(f, "back", 85)}</span></div>`;
const html = `<style>body{margin:0;font:15px system-ui,sans-serif}section{padding:12px 20px;background:var(--surface);color:var(--text)}
.row{display:flex;gap:28px}.cell{white-space:nowrap}h3{margin:8px 0;font-size:16px}.small{margin-left:8px}
.body{fill:var(--surface-2)}.region{fill:color-mix(in srgb,var(--accent) calc(var(--o)*100%),var(--surface-2));stroke:var(--surface);stroke-width:1.5}
.outline{fill:none;stroke:var(--muted);stroke-width:1.6;stroke-linejoin:round}</style>${Object.values(THEMES)
  .map((t) => `<section style="${t}">${SHAPES.map((s) => `<div class="row">${cell(current[s], `${NAMES[s]}: now`)}${cell(made[s], `${NAMES[s]}: from the 3D model`)}</div>`).join("")}</section>`)
  .join("")}`;
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1340, height: 800 } });
  await page.setContent(html);
  await page.screenshot({ path: `${root}/pose-sheet-body-map.png`, fullPage: true });
  console.log("Wrote pose-sheet-body-map.png");
} finally {
  await browser.close();
}
