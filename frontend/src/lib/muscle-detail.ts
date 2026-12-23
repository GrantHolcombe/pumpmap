// The mannequin's muscles (Grant, 2026-12-22, the stronger of two trialled looks): the body map's
// anatomy (lib/body-figures.ts) redrawn to the 3D model's proportions. Our own art. The same
// outlines do two jobs in the demo's shader (lib/mannequin.ts): a height map it lights, so a
// low-poly body shows grooves and muscle bellies, and the glow on the working muscles
// (lib/muscle-map.ts), so the highlight stops where the muscle does.
//
// Outlines are in centimetres on the model's rest pose (standing, arms out in an A): distance
// out from the midline, then height above the floor. Only one half is drawn; the shader mirrors
// it. The maps are fixed to the rest pose, so they move and bend with the skin. Front and back
// are separate drawings that meet on the flanks, so a muscle that wraps round the side is drawn
// on both, running past the body's edge. The wider-hips build has its own drawing (HIPS). Check a change with `npm run poses:sheet -- muscles`.
import type { Region } from "./muscles";
import type { BodyShape } from "./session";

export type Point = readonly [out: number, y: number];

export interface Belly {
  name: string;
  /** The body map region it lights with; none for the kneecap and shin, which only add shape. */
  region?: Region;
  side: "front" | "back";
  /** Points a smooth closed curve passes through. */
  outline: readonly Point[];
  /** How far it stands out, in centimetres. */
  rise: number;
  /** How far in from its edge it reaches full height, in centimetres: larger is rounder. */
  round: number;
  /** How dark the line round it is, from 0 to 1 (1 when not given). */
  crease?: number;
}

/** An outline drawn along a limb: how far down it (0 at the first joint, 1 at the next), then
 * centimetres to the outside of the line between them (negative: toward the body). */
const limb =
  (a: Point, b: Point) =>
  (...points: readonly (readonly [along: number, off: number])[]): Point[] => {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const len = Math.hypot(dx, dy);
    return points.map(([t, o]) => [a[0] + dx * t - (dy / len) * o, a[1] + dy * t + (dx / len) * o]);
  };
const upperArm = limb([17.3, 139.9], [32.9, 115.5]);
const forearm = limb([32.9, 115.5], [45.1, 98.4]);

const FOREARM_OUTER = forearm([0.02, 1], [0, 4], [0.2, 6], [0.5, 4.5], [0.78, 2], [0.6, 0.7], [0.3, 0.5]);
const FOREARM_INNER = forearm([0.05, -0.5], [0.3, -0.3], [0.6, 0], [0.82, 0.4], [0.85, -1.5], [0.55, -4.5], [0.25, -6], [0.08, -4]);

export const BELLIES: readonly Belly[] = [
  // Front of the torso.
  { name: "trap, front", region: "traps", side: "front", outline: [[3, 143.5], [4, 149], [7, 148], [13, 143.8], [11, 141.8], [6.5, 142]], rise: 0.8, round: 2.5 },
  { name: "pec", region: "chest", side: "front", outline: [[0.6, 138], [5, 140.5], [11, 140], [15.5, 136.5], [15, 131], [11.5, 126.5], [6.5, 124], [2, 124.3], [0.6, 127]], rise: 2.2, round: 6 },
  { name: "abs 1", region: "abdominals", side: "front", outline: [[0.5, 121], [3, 121.8], [6, 120.5], [6.8, 117.5], [6.2, 114.8], [3, 114], [0.5, 114.2]], rise: 1, round: 2.6 },
  { name: "abs 2", region: "abdominals", side: "front", outline: [[0.5, 113], [3, 113], [6.2, 113.6], [6.8, 110], [6.2, 106.6], [3, 106], [0.5, 106.2]], rise: 1, round: 2.6 },
  { name: "abs 3", region: "abdominals", side: "front", outline: [[0.5, 105], [3, 104.9], [6.2, 105.4], [6.6, 102], [6, 98.8], [3, 98.2], [0.5, 98.4]], rise: 0.9, round: 2.6 },
  { name: "abs 4", region: "abdominals", side: "front", outline: [[0.5, 97.2], [3, 97], [5.9, 97.6], [5.4, 92.5], [3.4, 87.5], [0.5, 84.5]], rise: 0.7, round: 2.6 },
  { name: "oblique, front", region: "abdominals", side: "front", outline: [[7.8, 120.5], [10.5, 121.5], [12.2, 118], [12.6, 112.5], [16, 109], [16.5, 100], [14.5, 94.5], [9.5, 92], [7, 94], [7.6, 101], [7.9, 110]], rise: 0.7, round: 4 },
  { name: "lat, front", region: "lats", side: "front", outline: [[14.6, 128.5], [18, 130], [19, 118], [15.5, 111], [13.4, 113.5], [13, 121]], rise: 1, round: 3 },
  // Back of the torso.
  { name: "trap, back", region: "traps", side: "back", outline: [[0.5, 152], [4, 152], [7, 147.5], [14, 144], [14.6, 140.6], [9, 137], [5, 130], [2.2, 122], [0.5, 118]], rise: 1.2, round: 4 },
  { name: "middle back", region: "middle back", side: "back", outline: [[3, 122.3], [6, 129.5], [9.8, 135.8], [14.5, 139.2], [17, 136.8], [16.5, 133.8], [11.5, 131], [6, 126]], rise: 1, round: 2.5 },
  { name: "lat, back", region: "lats", side: "back", outline: [[3.2, 119.5], [6, 124.5], [12, 130], [18, 133], [20, 124], [17, 113], [11, 105], [6.2, 100.8], [3.9, 102.5], [3.5, 111]], rise: 2, round: 5 },
  { name: "spinal column", region: "lower back", side: "back", outline: [[0.5, 115.5], [2.4, 118], [2.8, 110], [3.1, 101.5], [5.6, 98.8], [6, 96], [3, 93.5], [0.5, 93]], rise: 1, round: 2.4 },
  { name: "oblique, back", region: "abdominals", side: "back", outline: [[11.5, 104], [17, 111], [18, 100], [15, 95.5], [10.5, 97.2], [8.2, 100.6]], rise: 0.7, round: 3 },
  // Arms. The deltoid caps the shoulder, so front and back share its outer edge.
  { name: "delt, front", region: "shoulders", side: "front", outline: [[13.5, 141.5], [17, 144.5], [23, 142.5], [27, 135], [28, 129.5], [24.5, 129.8], [20.5, 132], [17, 135.5]], rise: 1.8, round: 5 },
  { name: "delt, back", region: "shoulders", side: "back", outline: [[15.6, 141.5], [18, 144.5], [23, 142.5], [27, 135], [28, 129.5], [24.5, 129.8], [20.5, 132], [17.9, 136.5]], rise: 1.8, round: 5 },
  { name: "biceps", region: "biceps", side: "front", outline: upperArm([0.36, -3.5], [0.5, 0], [0.6, 2.6], [0.75, 3.4], [0.9, 2], [0.97, 0], [0.9, -3], [0.7, -5.8], [0.5, -6]), rise: 1.5, round: 4 },
  { name: "triceps, outer", region: "triceps", side: "back", outline: upperArm([0.5, 0.6], [0.56, 3.4], [0.7, 6], [0.82, 5.5], [0.87, 2], [0.8, 0.4], [0.65, 0.4]), rise: 1.3, round: 3 },
  { name: "triceps, inner", region: "triceps", side: "back", outline: upperArm([0.38, -3.5], [0.48, -0.7], [0.7, -0.4], [0.85, -1], [0.86, -3.5], [0.7, -6], [0.5, -6.5]), rise: 1.3, round: 3 },
  ...(["front", "back"] as const).flatMap((side): Belly[] => [
    { name: `forearm, outer ${side}`, region: "forearms", side, outline: FOREARM_OUTER, rise: 1, round: 2.6 },
    { name: `forearm, inner ${side}`, region: "forearms", side, outline: FOREARM_INNER, rise: 1, round: 2.6 },
  ]),
  // Hips and thighs. The abductors, on the outer hip, are part of the glutes; the adductors, on
  // the inner thigh, of the quads (lib/muscles.ts).
  { name: "glute", region: "glutes", side: "back", outline: [[0.7, 91], [4, 95], [9, 96], [13.5, 94], [18, 88], [18, 79], [12, 75.5], [6, 76], [2, 79], [0.6, 83]], rise: 2, round: 6 },
  { name: "outer hip", region: "glutes", side: "front", outline: [[13.8, 93], [18, 93], [19, 80], [15, 80.5], [13.2, 87]], rise: 0.8, round: 3 },
  { name: "quad, middle", region: "quadriceps", side: "front", outline: [[6, 88], [8.5, 90], [10.5, 84], [10.8, 72], [9.5, 60], [8, 56.5], [6.5, 60], [5.5, 72], [5.2, 82]], rise: 1.3, round: 3 },
  { name: "quad, outer", region: "quadriceps", side: "front", outline: [[11.7, 85.5], [14.5, 78.5], [18, 77], [18, 64], [14.5, 55.5], [11.2, 54.8], [10.3, 59], [11.7, 72]], rise: 1.4, round: 3.5 },
  { name: "quad, inner", region: "quadriceps", side: "front", outline: [[4.8, 70], [5.8, 60], [7.2, 55.5], [6, 52.8], [2.5, 53], [0.5, 60], [2.4, 67.5]], rise: 1.3, round: 3 },
  { name: "adductors", region: "quadriceps", side: "front", outline: [[0.6, 80], [4.4, 84], [4.8, 77], [4.2, 71.5], [2, 68.6], [0.4, 67]], rise: 0.8, round: 2.5 },
  { name: "hamstring, outer", region: "hamstrings", side: "back", outline: [[7.9, 74.3], [12, 74], [18, 77], [18, 64], [13.5, 55], [11, 50.8], [9.2, 54], [8.1, 62]], rise: 1.3, round: 3.5 },
  { name: "hamstring, inner", region: "hamstrings", side: "back", outline: [[0.5, 77], [4, 74.8], [7.2, 74.3], [7.3, 62], [6.2, 54], [3.8, 50.5], [0.8, 55], [0.4, 65]], rise: 1.3, round: 3.5 },
  // Knees and lower legs.
  { name: "kneecap", side: "front", outline: [[5.6, 51.5], [8, 53.2], [10.2, 51], [9.6, 47], [7.7, 45.8], [5.8, 47.3]], rise: 0.7, round: 2 },
  { name: "shin", side: "front", outline: [[8, 44], [11, 43], [11.4, 37], [10.2, 27], [8.6, 19], [7.2, 22], [7.3, 35]], rise: 0.7, round: 2 },
  { name: "calf, front", region: "calves", side: "front", outline: [[0.5, 45], [3.6, 43], [4.4, 36], [3.7, 28.5], [0.8, 26]], rise: 0.8, round: 2.5 },
  { name: "calf, inner", region: "calves", side: "back", outline: [[3, 46.5], [6.4, 47.2], [7.2, 42], [7.1, 32.5], [5.5, 28], [0.8, 27], [0.4, 40]], rise: 1.6, round: 3.2 },
  { name: "calf, outer", region: "calves", side: "back", outline: [[8.4, 47.2], [11.5, 46.5], [15, 42], [14, 33], [9.8, 30], [8, 33], [8, 42]], rise: 1.6, round: 3.2 },
  { name: "calf, lower", region: "calves", side: "back", outline: [[2.6, 26.5], [5.8, 26.8], [7.5, 31], [9.6, 28.6], [11, 24], [8.4, 15], [6.2, 12.5], [4, 15]], rise: 0.8, round: 2.5 },
];

/** The wider-hips build's own drawing, as on its flat body map: a rounded chest set off the midline,
 * two lines across longer, softer abs, sides that follow the waist in, fuller glutes, and flatter
 * muscles on the shoulders, arms and legs. What each belly named here changes; null leaves it out.
 * Still in the unshaped model's centimetres: lib/body-build.ts then narrows these with the skin. */
const HIPS: Record<string, Partial<Belly> | null> = {
  "trap, front": { rise: 0.45, crease: 0.5 },
  pec: { outline: [[1, 135.5], [4.5, 138.6], [10, 138.6], [14.6, 135.4], [15.6, 130.5], [14, 125.8], [10.4, 122.8], [6.2, 122.4], [2.6, 124.6], [1, 129]], rise: 2.4, round: 7.5, crease: 0.8 },
  "abs 1": { outline: [[0.6, 119.6], [3, 120], [5.6, 118.6], [6, 114], [5.6, 109.6], [3, 108.9], [0.6, 109]], rise: 0.7, round: 3, crease: 0.6 },
  "abs 2": { outline: [[0.6, 107.8], [3, 107.8], [5.6, 108.3], [5.9, 103], [5.5, 98.2], [3, 97.6], [0.6, 97.8]], rise: 0.65, round: 3, crease: 0.6 },
  "abs 3": { outline: [[0.6, 96.6], [3, 96.4], [5.4, 96.9], [5, 92], [3.2, 87.5], [0.6, 85]], rise: 0.5, round: 3, crease: 0.5 },
  "abs 4": null,
  "oblique, front": { outline: [[7.4, 118.5], [10.5, 119.5], [13, 115], [13.5, 109], [16, 103], [16.5, 97], [13.5, 92.5], [9.2, 90.5], [6.8, 93.5], [7.3, 101], [7.4, 110]], rise: 0.6, round: 4.5, crease: 0.6 },
  "delt, front": { rise: 1.2, crease: 0.7 },
  "delt, back": { rise: 1.2, crease: 0.7 },
  glute: { outline: [[0.7, 91], [4, 95.5], [9, 97], [14, 95], [18.5, 88], [18.5, 78], [13, 74], [7, 73.6], [2.4, 76.5], [0.6, 82]], rise: 2.5, round: 7.5 },
};
/** The rest of that build's muscles, as a share of the first build's. */
const SOFTER = { rise: 0.65, crease: 0.6 } as const;

/** The muscles drawn on each build. */
export const BUILD_BELLIES: Record<BodyShape, readonly Belly[]> = {
  shoulders: BELLIES,
  hips: BELLIES.flatMap((b): Belly[] => {
    const own = HIPS[b.name];
    if (own === null) return [];
    return [own ? { ...b, ...own } : { ...b, rise: b.rise * SOFTER.rise, crease: SOFTER.crease }];
  }),
};

/** The map covers one half of the body, this many centimetres out and up, at this many texels a
 * centimetre; the front half is on the left of the texture and the back on the right. */
export const MAP = { out: 56, up: 172, perCm: 2 } as const;

/** A smooth closed curve through the points (Catmull-Rom), as a polygon. */
export function smooth(points: readonly Point[], steps = 4): Point[] {
  const n = points.length;
  return points.flatMap((p1, i) => {
    const p0 = points[(i + n - 1) % n]!;
    const p2 = points[(i + 1) % n]!;
    const p3 = points[(i + 2) % n]!;
    return Array.from({ length: steps }, (_, s): Point => {
      const t = s / steps;
      const c = (k: 0 | 1) =>
        0.5 * (2 * p1[k] + (p2[k] - p0[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t * t + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * t ** 3);
      return [c(0), c(1)];
    });
  });
}

/** How far a point is inside a polygon (negative: outside). */
export function inside(x: number, y: number, poly: readonly Point[]): number {
  let best = Infinity;
  let within = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[j]!;
    const [bx, by] = poly[i]!;
    const [dx, dy] = [bx - ax, by - ay];
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2);
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) within = !within;
  }
  return Math.sqrt(best) * (within ? 1 : -1);
}

/** Half the width of the crease drawn along a belly's edge, in centimetres. */
const CREASE = 0.9;
/** The glow fades in from just outside a belly's edge to this far inside it, in centimetres. */
const GLOW_FADE = [-0.3, 0.8] as const;

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const ease = (x: number) => x * x * (3 - 2 * x);

export interface DetailMap {
  width: number;
  height: number;
  /** Two numbers a texel: height in centimetres, and how much of a crease it is (0 to 1). Row 0
   * is the floor. */
  data: Float32Array;
}
/** Where a belly lights up: texel numbers in the map, and how strongly each glows (0 to 1). */
interface Lit {
  region: Region;
  texels: number[];
  glow: number[];
}

const cached: Partial<Record<BodyShape, { map: DetailMap; lit: Lit[] }>> = {};
/** Both maps come from how far each texel is inside each belly, worked out once per build and visit. */
function draw(shape: BodyShape) {
  const done = cached[shape];
  if (done) return done;
  const half = MAP.out * MAP.perCm;
  const [width, height] = [half * 2, MAP.up * MAP.perCm];
  const data = new Float32Array(width * height * 2);
  const lit: Lit[] = [];
  for (const b of BUILD_BELLIES[shape]) {
    const poly = smooth(b.outline);
    const xs = poly.map((p) => p[0]);
    const ys = poly.map((p) => p[1]);
    const col = (v: number) => Math.max(0, Math.min(half - 1, Math.round(v * MAP.perCm)));
    const row = (v: number) => Math.max(0, Math.min(height - 1, Math.round(v * MAP.perCm)));
    const texels: number[] = [];
    const glow: number[] = [];
    for (let r = row(Math.min(...ys) - CREASE); r <= row(Math.max(...ys) + CREASE); r++)
      for (let c = col(Math.min(...xs) - CREASE); c <= col(Math.max(...xs) + CREASE); c++) {
        const d = inside((c + 0.5) / MAP.perCm, (r + 0.5) / MAP.perCm, poly);
        if (d <= -CREASE) continue;
        const i = r * width + c + (b.side === "back" ? half : 0);
        data[2 * i] = Math.max(data[2 * i]!, b.rise * Math.sin((clamp(d / b.round) * Math.PI) / 2));
        data[2 * i + 1] = Math.max(data[2 * i + 1]!, (b.crease ?? 1) * ease(clamp(1 - Math.abs(d) / CREASE)));
        const g = ease(clamp((d - GLOW_FADE[0]) / (GLOW_FADE[1] - GLOW_FADE[0])));
        if (g > 0) {
          texels.push(i);
          glow.push(g);
        }
      }
    if (b.region) lit.push({ region: b.region, texels, glow });
  }
  return (cached[shape] = { map: { width, height, data }, lit });
}

/** The height map: the same for every demo on a build. */
export const detailMap = (shape: BodyShape = "shoulders"): DetailMap => draw(shape).map;

/** The glow for these regions (lib/muscle-map.ts's levels, 0 to 1), a byte a texel, laid out as
 * the height map is. */
export function glowMap(levels: Partial<Record<Region, number>>, shape: BodyShape = "shoulders"): Uint8Array {
  const { map, lit } = draw(shape);
  const out = new Uint8Array(map.width * map.height);
  for (const { region, texels, glow } of lit) {
    const level = levels[region];
    if (level) texels.forEach((t, k) => (out[t] = Math.max(out[t]!, Math.round(255 * level * glow[k]!))));
  }
  return out;
}
