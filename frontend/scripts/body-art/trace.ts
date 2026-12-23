// Turns the posed 3D body into the flat body map's SVG paths: projects the skin straight on from
// the front or behind, looks up which muscle each spot is on (src/lib/muscle-detail.ts), and
// traces the edges as smooth curves. Only the figure's left half is worked out; the map mirrors it.
import type { Figure, RegionShape } from "../../src/lib/body-figures";
import type { Demo } from "../../src/lib/demos";
import type { Skin } from "../../src/lib/mannequin";
import { BUILD_BELLIES, inside, smooth, type Point } from "../../src/lib/muscle-detail";
import type { V } from "../../src/lib/pose3d";
import type { BodyShape } from "../../src/lib/session";

/** Standing with the arms a little out, so nothing hides the hips; palms facing the thighs, so
 * the hands are narrow and simple. */
const LEGS = { flex: 0, abd: 3, knee: 0, ankle: 0 };
const POSE = { torso: 0, head: 0, arms: { abd: 13, flex: 0, turn: 0, elbow: 4 }, legs: LEGS };
export const STANDING: Demo = { start: POSE, end: POSE, prop: "none", palm: [[-1, 0, 0], [-1, 0, 0]], cues: [] };

/** Pixels a centimetre while tracing, and the traced area: one half, with room round the edge. */
const PX = 6;
const [W, H] = [50 * PX, 180 * PX];
/** The drawing's scale: the body map's figures stand 424 high from y 8, centred on x 100. */
const SCALE = 424 / 172;
const toMap = (out: number, up: number): Point => [100 + out * SCALE, 8 + (172 - up) * SCALE];
/** Pieces smaller than this are slivers of a muscle that belongs to the other view, in cm². */
const SLIVER = 4;

interface Grid {
  body: Float32Array;
  /** Rest spot under each pixel: out, up, facing. */
  spot: (readonly [number, number, number] | undefined)[];
}

/** The body as seen from one side, a pixel at a time, nearest skin first. */
function project(skin: Skin, side: "front" | "back"): Grid {
  const near = new Float32Array(W * H).fill(-Infinity);
  const body = new Float32Array(W * H);
  const spot: Grid["spot"] = Array.from({ length: W * H });
  const toward = side === "front" ? 1 : -1;
  for (const t of skin.triangles) {
    const [a, b, c] = [skin.at[t[0]]!, skin.at[t[1]]!, skin.at[t[2]]!];
    const [ra, rb, rc] = [skin.rest[t[0]]!, skin.rest[t[1]]!, skin.rest[t[2]]!];
    const xs = [a[0]!, b[0]!, c[0]!];
    const ys = [a[1]!, b[1]!, c[1]!];
    const area = (xs[1]! - xs[0]!) * (ys[2]! - ys[0]!) - (xs[2]! - xs[0]!) * (ys[1]! - ys[0]!);
    if (Math.abs(area) < 1e-9 || Math.max(...xs) < 0) continue;
    for (let r = Math.max(0, Math.floor(Math.min(...ys) * PX)); r <= Math.min(H - 1, Math.ceil(Math.max(...ys) * PX)); r++)
      for (let q = Math.max(0, Math.floor(Math.min(...xs) * PX)); q <= Math.min(W - 1, Math.ceil(Math.max(...xs) * PX)); q++) {
        const [x, y] = [(q + 0.5) / PX, (r + 0.5) / PX];
        const wb = ((x - xs[0]!) * (ys[2]! - ys[0]!) - (xs[2]! - xs[0]!) * (y - ys[0]!)) / area;
        const wc = ((xs[1]! - xs[0]!) * (y - ys[0]!) - (x - xs[0]!) * (ys[1]! - ys[0]!)) / area;
        const wa = 1 - wb - wc;
        if (wa < -1e-6 || wb < -1e-6 || wc < -1e-6) continue;
        const at = (k: 0 | 1 | 2, p: V, s: V, u: V) => p[k] * wa + s[k] * wb + u[k] * wc;
        const z = at(2, a, b, c) * toward;
        const i = r * W + q;
        if (z <= near[i]!) continue;
        near[i] = z;
        body[i] = 1;
        spot[i] = [Math.abs(at(0, ra, rb, rc)), at(1, ra, rb, rc), at(2, ra, rb, rc)];
      }
  }
  // Carry the skin's edge outward, so muscles that wrap round the side run past the outline (which
  // clips them) instead of rounding off just inside it.
  let edge = [...body.keys()].filter((i) => body[i]);
  for (let step = 0; step < 1.5 * PX; step++) {
    const next: number[] = [];
    for (const i of edge)
      for (const j of [i % W ? i - 1 : -1, i % W < W - 1 ? i + 1 : -1, i - W, i + W])
        if (j >= 0 && j < W * H && !spot[j]) {
          spot[j] = spot[i];
          next.push(j);
        }
    edge = next;
  }
  return { body, spot };
}

/** Soften a mask by about this many centimetres, mirrored across the midline. */
function blur(mask: Float32Array, cm: number): Float32Array {
  const r = Math.ceil(cm * PX * 2.5);
  const k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-(((i - r) / (cm * PX)) ** 2) / 2));
  const sum = k.reduce((x, y) => x + y);
  // Only round the mask: most muscles are a small part of the body.
  let [x0, x1, y0, y1] = [W, 0, H, 0];
  mask.forEach((m, i) => {
    if (m) [x0, x1, y0, y1] = [Math.min(x0, i % W), Math.max(x1, i % W), Math.min(y0, Math.floor(i / W)), Math.max(y1, Math.floor(i / W))];
  });
  const pass = (src: Float32Array, across: boolean) => {
    const out = new Float32Array(src.length);
    for (let y = Math.max(0, y0 - r); y <= Math.min(H - 1, y1 + r); y++)
      for (let x = Math.max(0, x0 - r); x <= Math.min(W - 1, x1 + r); x++) {
        let v = 0;
        for (let d = -r; d <= r; d++) {
          let [cx, cy] = across ? [x + d, y] : [x, y + d];
          if (cx < 0) cx = -1 - cx;
          if (cx < W && cy >= 0 && cy < H) v += src[cy * W + cx]! * k[d + r]!;
        }
        out[y * W + x] = v / sum;
      }
    return out;
  };
  return pass(pass(mask, true), false);
}

/** The closed edges of a soft mask at half strength, in centimetres (marching squares). `mirror`
 * fills in the other half of the body first; otherwise the midline is an edge. */
function edges(mask: Float32Array, mirror: boolean): Point[][] {
  const lo = mirror ? -W - 1 : -1;
  const v = (x: number, y: number) => {
    const c = mirror && x < 0 ? -1 - x : x;
    return c < 0 || c >= W || y < 0 || y >= H ? 0 : mask[y * W + c]!;
  };
  const next = new Map<string, { to: string; at: Point }>();
  for (let y = -1; y < H; y++)
    for (let x = lo; x < W; x++) {
      const c = [v(x, y), v(x + 1, y), v(x + 1, y + 1), v(x, y + 1)];
      const code = c.reduce((n, k, i) => n + (k >= 0.5 ? 1 << i : 0), 0);
      if (code === 0 || code === 15) continue;
      const cut = (e: number): { id: string; at: Point } => {
        const [i, j] = [e, (e + 1) % 4];
        const corner = [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]] as const;
        const t = (0.5 - c[i]!) / (c[j]! - c[i]!);
        const [p, q] = [corner[i]!, corner[j]!];
        const id = e % 2 ? `v${e === 1 ? x + 1 : x},${y}` : `h${x},${e === 0 ? y : y + 1}`;
        return { id, at: [(p[0] + (q[0] - p[0]) * t + 0.5) / PX, (p[1] + (q[1] - p[1]) * t + 0.5) / PX] };
      };
      // Inside is kept on one hand all the way round, so the cuts chain up: each run of inside
      // corners is entered by one side of the square and left by another.
      for (let e = 0; e < 4; e++)
        if (c[e]! < 0.5 && c[(e + 1) % 4]! >= 0.5) {
          let f = (e + 1) % 4;
          while (c[(f + 1) % 4]! >= 0.5) f = (f + 1) % 4;
          const [from, to] = [cut(e), cut(f)];
          next.set(from.id, { to: to.id, at: from.at });
        }
    }
  const loops: Point[][] = [];
  while (next.size) {
    const loop: Point[] = [];
    let id = next.keys().next().value as string;
    for (let n = next.get(id); n; n = next.get(id)) {
      loop.push(n.at);
      next.delete(id);
      id = n.to;
    }
    loops.push(loop);
  }
  return loops;
}

const areaOf = (p: readonly Point[]) => Math.abs(p.reduce((s, [x, y], i) => s + x * p[(i + 1) % p.length]![1] - p[(i + 1) % p.length]![0] * y, 0)) / 2;

/** Drop points that sit within `off` centimetres of the line between those kept (Douglas-Peucker). */
function thin(points: Point[], off: number): Point[] {
  const keep = new Set<number>();
  const far = points.reduce((b, p, i) => (Math.hypot(p[0] - points[0]![0], p[1] - points[0]![1]) > Math.hypot(points[b]![0] - points[0]![0], points[b]![1] - points[0]![1]) ? i : b), 0);
  const ring = [...points, points[0]!];
  const split = (a: number, b: number) => {
    let [worst, at] = [off, -1];
    const [dx, dy] = [ring[b]![0] - ring[a]![0], ring[b]![1] - ring[a]![1]];
    const l = Math.hypot(dx, dy) || 1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((ring[i]![0] - ring[a]![0]) * dy - (ring[i]![1] - ring[a]![1]) * dx) / l;
      if (d > worst) [worst, at] = [d, i];
    }
    if (at < 0) return;
    keep.add(at);
    split(a, at);
    split(at, b);
  };
  keep.add(0).add(far);
  split(0, far);
  split(far, points.length);
  return [...keep].sort((a, b) => a - b).map((i) => points[i]!);
}

/** A smooth closed SVG path through the points (Catmull-Rom as cubic curves). The handles are kept
 * to a third of their own stretch, so uneven spacing doesn't make it loop or bulge. */
function path(points: Point[]): string {
  const n = points.length;
  const p = (i: number) => points[(i + n) % n]!;
  const handle = (i: number, sign: 1 | -1): Point => {
    const [a, b] = [p(i - 1), p(i + 1)];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const own = Math.hypot(p(i + sign)[0] - p(i)[0], p(i + sign)[1] - p(i)[1]) / 3;
    return [p(i)[0] + (sign * own * (b[0] - a[0])) / l, p(i)[1] + (sign * own * (b[1] - a[1])) / l];
  };
  // Offsets from the last point, in tenths: about a third shorter than absolute positions. Each
  // starts from the rounded point before it, so the rounding never adds up.
  const round = (q: Point): Point => [Math.round(q[0] * 10), Math.round(q[1] * 10)];
  const by = (q: Point, from: Point) => q.map((x, k) => String((x - from[k as 0 | 1]) / 10).replace(/^(-?)0\./, "$1.")).join(" ");
  const curve = points.map((_, i) => {
    const from = round(p(i));
    return [handle(i, 1), handle(i + 1, -1), p(i + 1)].map((q) => by(round(q), from)).join(" ");
  });
  return `M${by(round(p(0)), [0, 0])}c${curve.join(" ")}Z`.replace(/ -/g, "-");
}

const draw = (loop: Point[], off: number) => path(thin(loop, off).map(([x, y]) => toMap(x, y)));

/** One build's figure: its outline, and each muscle on the front and back. */
export function trace(skin: Skin, shape: BodyShape): Figure {
  const views = { front: project(skin, "front"), back: project(skin, "back") };
  // Seen straight on, front and behind have the same outline.
  // The model's head and hands are the coarsest parts of it, so they're smoothed most.
  const [fine, soft] = [blur(views.front.body, 0.7), blur(views.front.body, 1.8)];
  const body = fine.map((v, i) => {
    const up = i / W / PX;
    const out = (i % W) / PX;
    const k = Math.max(Math.min(1, Math.max(0, (up - 152) / 6)), out > 28 ? Math.min(0.6, Math.max(0, (90 - up) / 5)) : 0);
    return v + (soft[i]! - v) * k;
  });
  const outline = edges(body, true).filter((l) => areaOf(l) > 50);
  const muscles = (side: "front" | "back"): RegionShape[] =>
    BUILD_BELLIES[shape].flatMap((b): RegionShape[] => {
      if (!b.region) return [];
      const poly = smooth(b.outline);
      const { spot } = views[side];
      const mask = Float32Array.from(spot, (s) => {
        if (!s) return 0;
        const facing = side === "front" ? s[2] > -0.35 : s[2] >= 0.35;
        return (facing ? "front" : "back") === b.side && inside(s[0], s[1], poly) > 0 ? 1 : 0;
      });
      if (!mask.includes(1)) return [];
      return edges(blur(mask, 0.35), false)
        .filter((l) => areaOf(l) > SLIVER)
        .map((l) => ({ region: b.region!, d: draw(l, 0.25) }));
    });
  return { outline: outline.map((l) => draw(l, 0.2)).join(" "), front: muscles("front"), back: muscles("back") };
}
