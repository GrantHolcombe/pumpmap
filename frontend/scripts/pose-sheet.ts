// The demo contact sheet: every pose in src/lib/demos.ts on one page, start / half-way / end,
// in both figures and both themes, for checking by eye before a pose ships.
//
//   npm run poses:sheet            writes pose-sheet.html (git-ignored) in frontend/
//   npm run poses:sheet -- Squat   only demos whose name contains "Squat"
import fs from "node:fs";
import path from "node:path";
import { DEMOS } from "../src/lib/demos.ts";
import { at, shapes, viewBox, type Demo, type Shape } from "../src/lib/pose.ts";
import type { BodyShape } from "../src/lib/session.ts";

const frontend = path.join(import.meta.dirname, "..");

// The same colors as src/style.css (dark first, then the light overrides).
const THEMES = {
  light: { bg: "#f5f6f8", surface: "#ffffff", surface2: "#eef0f3", muted: "#5d6573", border: "#d9dde3", text: "#15171b" },
  dark: { bg: "#14161a", surface: "#1e2127", surface2: "#272b33", muted: "#9aa1ad", border: "#343944", text: "#f2f3f5" },
};

let masks = 0;

/** One frame as SVG, styled the way ExerciseDemo.vue styles it. */
export function svg(demo: Demo, t: number, shape: BodyShape): string {
  const list: Shape[] = shapes(demo, at(demo, t, shape), shape);
  const paths = (layer: Shape["layer"], cls: string) =>
    list
      .filter((s) => s.layer === layer)
      .map((s) => `<path class="${cls}" d="${s.d}"/>`)
      .join("");
  return (
    `<svg viewBox="${viewBox(demo, shape).join(" ")}" width="112" height="112">` +
    paths("floor", "floor") +
    paths("prop-back", "prop") +
    paths("prop-line", "line") +
    paths("far", "far-o") +
    paths("far", "far") +
    paths("body", "body-o") +
    paths("body", "body") +
    `<mask id="m${++masks}" maskUnits="userSpaceOnUse" x="-500" y="-500" width="1200" height="1200">` +
    paths("over", "mask-in") +
    paths("joint", "mask-out") +
    `</mask><g mask="url(#m${masks})">` +
    paths("arm", "edge") +
    paths("arm", "body") +
    `</g>` +
    paths("prop", "prop") +
    `</svg>`
  );
}

export function sheet(filter = ""): string {
  const names = Object.keys(DEMOS).filter((n) => n.toLowerCase().includes(filter.toLowerCase()));
  const section = (theme: keyof typeof THEMES) => {
    const c = THEMES[theme];
    const rows = names
      .map((name) => {
        const d = DEMOS[name]!;
        const cells = (["shoulders", "hips"] as const)
          .flatMap((shape) => [0, 0.5, 1].map((t) => svg(d, t, shape)))
          .join("");
        return `<div class="row"><h3>${name} <small>${d.view}</small></h3><div class="cells">${cells}</div></div>`;
      })
      .join("");
    return `<section style="--bg:${c.bg};--surface:${c.surface};--surface-2:${c.surface2};--text-muted:${c.muted};--border:${c.border};--text:${c.text}">
      <h2>${theme}</h2>${rows}</section>`;
  };
  return `<!doctype html><meta charset="utf-8"><title>Demo poses</title>
<style>
body { margin: 0; font: 14px system-ui, sans-serif; }
section { background: var(--bg); color: var(--text); padding: 16px; }
.row { margin-bottom: 12px; }
h3 { margin: 0 0 4px; font-size: 14px; } small { color: var(--text-muted); font-weight: 400; }
.cells { display: flex; gap: 6px; flex-wrap: wrap; }
svg { background: var(--surface); border-radius: 10px; }
${STYLE}
</style>
${section("light")}${section("dark")}`;
}

/** The figure's look; ExerciseDemo.vue has the same rules. */
export const STYLE = `
.floor { stroke: var(--border); stroke-width: 2; stroke-linecap: round; fill: none; }
.line { stroke: var(--text-muted); stroke-width: 2; stroke-linecap: round; fill: none; }
.prop { fill: color-mix(in srgb, var(--border) 60%, transparent); stroke: var(--text-muted); stroke-width: 1.2; }
.far-o, .body-o { fill: var(--text-muted); stroke: var(--text-muted); stroke-width: 3.2; stroke-linejoin: round; }
.far { fill: color-mix(in srgb, var(--surface-2) 70%, var(--text-muted)); }
.body { fill: var(--surface-2); }
.edge { fill: none; stroke: var(--text-muted); stroke-width: 3.2; }
.mask-in { fill: #fff; }
.mask-out { fill: #000; }
`;

if (import.meta.main) {
  const out = path.join(frontend, "pose-sheet.html");
  fs.writeFileSync(out, sheet(process.argv[2] ?? ""));
  console.log(`Wrote ${out}`);
}
