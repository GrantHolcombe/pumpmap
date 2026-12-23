import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FIGURES, type Figure } from "../../src/lib/body-figures";
import { skin } from "../../src/lib/mannequin";
import { REGIONS, type Region } from "../../src/lib/muscles";
import { STANDING, trace } from "./trace";

/** The box round a path's points: it's one or more "M x y c ..." runs of offsets, six to a curve. */
function box(d: string): number[] {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const run of d.split("M").slice(1)) {
    const n = run.match(/-?(\d+\.?\d*|\.\d+)/g)!.map(Number);
    let [x, y] = [n[0]!, n[1]!];
    for (let i = 2; i < n.length; i += 6) {
      [x, y] = [x + n[i + 4]!, y + n[i + 5]!];
      [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
    }
  }
  return [x0, y0, x1, y1];
}

describe.each(["shoulders", "hips"] as const)("the body map's %s figure", (shape) => {
  const fig = FIGURES[shape];

  it("is one outline that fits the drawing and is the same both sides", () => {
    expect(fig.outline.split("M")).toHaveLength(2);
    const [x0, y0, x1, y1] = box(fig.outline) as [number, number, number, number];
    expect(x0).toBeGreaterThan(2);
    expect(x0 + x1).toBeCloseTo(200, 0);
    expect(y0).toBeGreaterThan(4);
    expect(y1).toBeLessThan(436); // the caption is below
  });

  it("draws every region, on the side of the body it's on", () => {
    expect(new Set([...fig.front, ...fig.back].map((r) => r.region))).toEqual(new Set(REGIONS));
    const on = (side: "front" | "back") => new Set(fig[side].map((r) => r.region));
    for (const r of ["chest", "abdominals", "biceps", "quadriceps", "shoulders", "forearms"] satisfies Region[]) expect(on("front"), r).toContain(r);
    for (const r of ["traps", "lats", "middle back", "lower back", "triceps", "glutes", "hamstrings", "calves"] satisfies Region[]) expect(on("back"), r).toContain(r);
    expect(on("back")).not.toContain("chest");
    expect(on("front")).not.toContain("hamstrings");
  });

  it("matches the 3D model: if not, run `npm run body:art -- --write`", async () => {
    const glb = readFileSync(new URL("../../src/assets/mannequin/mannequin.glb", import.meta.url));
    const now = trace(await skin(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer, STANDING, shape), shape);
    const shapes = (f: Figure) => [{ region: "outline", d: f.outline }, ...f.front, ...f.back];
    expect(shapes(now).map((s) => s.region)).toEqual(shapes(fig).map((s) => s.region));
    // Close, not equal: another machine's rounding may differ in the last digit.
    shapes(now).forEach((s, i) => box(s.d).forEach((v, k) => expect(Math.abs(v - box(shapes(fig)[i]!.d)[k]!), `${s.region}, shape ${i}`).toBeLessThan(0.5)));
  }, 20_000);
});
