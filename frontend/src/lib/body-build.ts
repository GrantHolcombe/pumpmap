// The demo mannequin's two builds, following Settings > Body map figure as the flat body map does
// (lib/body-figures.ts): "shoulders" is the model as it comes, "hips" reshapes its skin to
// narrower shoulders, ribcage and waist, slimmer arms and legs, and wider hips.
//
// Only the skin moves, never a joint, so both builds share every pose: hands stay on the bar, feet
// stay flat, and the form cues checked in demos.test.ts hold for both. The muscles
// (lib/muscle-detail.ts, which draws some differently for each build) are looked up by where each
// spot was before the reshaping, so their outlines are all in the unshaped model's centimetres.
//
// Everything is in centimetres on the rest pose (standing, arms out in an A): out from the midline,
// up from the floor, and forward of the hip joints' line.
import type { V } from "./pose3d";
import { add, dot, lerpV, mul, norm, sub } from "./pose3d";
import type { BodyShape } from "./session";

/** At a height: how many times as wide the body is, and as deep in front of and behind its middle.
 * The legs have their own thickness on top (Build.leg). */
type Ring = readonly [y: number, wide: number, front: number, back: number];

export interface Build {
  /** Lowest first. Between rings the numbers blend; past the ends they hold. */
  rings: readonly Ring[];
  /** The leg's thickness at a height, around its own line, lowest first. */
  leg: readonly (readonly [y: number, thick: number])[];
  /** The arm's thickness at the shoulder, elbow and wrist. */
  arm: readonly [number, number, number];
  /** How far the shoulder's skin sits in toward the body, square to the arm; none by the elbow. */
  tuck: number;
}

/** The left arm's joints on the model. */
export const ARM: readonly [V, V, V] = [
  [17.3, 139.9, -3.7],
  [32.9, 115.5, -2.1],
  [45.1, 98.4, 1.4],
];

/** The left leg's joints on the model, from the ankle up. */
const LEG: readonly [V, V, V] = [
  [6, 7.3, -2.7],
  [7.8, 51.7, -1.4],
  [8.7, 86.6, 0.3],
];

export const BUILDS: Record<BodyShape, Build | undefined> = {
  shoulders: undefined,
  hips: {
    rings: [
      [62, 1, 1, 1],
      [72, 1.05, 1, 1.01],
      [81, 1.14, 1, 1.06],
      [90, 1.21, 0.97, 1.09],
      [97, 1.07, 0.92, 1],
      [105, 0.86, 0.87, 0.92],
      [113, 0.79, 0.86, 0.88],
      [122, 0.8, 0.89, 0.88],
      [137, 0.83, 0.9, 0.88],
      [146, 0.84, 0.88, 0.88],
      [152, 0.88, 0.92, 0.92],
      [158, 1, 1, 1],
    ],
    leg: [
      [7, 1],
      [16, 0.93],
      [34, 0.87],
      [50, 0.9],
      [64, 0.88],
      [74, 0.92],
      [84, 1],
    ],
    arm: [0.72, 0.78, 1],
    tuck: 1.5,
  },
};

/** Square to the upper arm, toward the body. */
const INWARD: V = norm([ARM[1][1] - ARM[0][1], ARM[0][0] - ARM[1][0], 0]);

const ease = (t: number) => t * t * (3 - 2 * t);

function ringAt(rings: readonly Ring[], y: number): Ring {
  const i = rings.findIndex((r) => r[0] > y);
  if (i === 0) return rings[0]!;
  if (i < 0) return rings[rings.length - 1]!;
  const [a, b] = [rings[i - 1]!, rings[i]!];
  const t = ease((y - a[0]) / (b[0] - a[0]));
  return [y, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t];
}

/** Thinned around the leg's line, level by level (the legs stand nearly upright at rest). */
function onLeg(leg: Build["leg"], p: V): V {
  const y = p[1];
  const i = leg.findIndex((l) => l[0] > y);
  if (i <= 0) return p; // the foot, or above the legs: both ends are 1
  const [a, b] = [leg[i - 1]!, leg[i]!];
  const thick = a[1] + (b[1] - a[1]) * ease((y - a[0]) / (b[0] - a[0]));
  const [lo, hi] = y < LEG[1][1] ? [LEG[0], LEG[1]] : [LEG[1], LEG[2]];
  const at = lerpV(lo, hi, (y - lo[1]) / (hi[1] - lo[1]));
  return [at[0] + (p[0] - at[0]) * thick, y, at[2] + (p[2] - at[2]) * thick];
}

/** The nearest point on the arm's line, and how far down it: 0 the shoulder, 1 the elbow, 2 the wrist. */
function onArm(p: V): { at: V; along: number } {
  const [a, b] = [0, 1].map((i) => {
    const d = sub(ARM[i + 1]!, ARM[i]!);
    // Past the shoulder and the wrist the line runs on, so their ends keep their length.
    const raw = dot(sub(p, ARM[i]!), d) / dot(d, d);
    const t = i === 0 ? Math.min(1, raw) : Math.max(0, raw);
    const at = add(ARM[i]!, mul(d, t));
    return { at, along: i + t, off: dot(sub(p, at), sub(p, at)) };
  });
  return a!.off < b!.off ? a! : b!;
}

/** Where a spot on the rest pose's skin goes. `arm` is how much of it hangs on the arm's bones (0
 * the body, 1 the arm); between the two, at the shoulder, it blends. */
export function reshape(build: Build, p: V, arm: number): V {
  const side = p[0] < 0 ? -1 : 1;
  const q: V = [p[0] * side, p[1], p[2]];
  const [, wide, front, back] = ringAt(build.rings, q[1]);
  const l = onLeg(build.leg, q);
  const body: V = [l[0] * wide, l[1], l[2] * (l[2] > 0 ? front : back)];
  let out = body;
  if (arm > 0) {
    const { at, along } = onArm(q);
    const [shoulder, elbow, wrist] = build.arm;
    const t = Math.min(2, Math.max(0, along));
    const thick = t < 1 ? shoulder + (elbow - shoulder) * t : elbow + (wrist - elbow) * (t - 1);
    const slim = add(at, mul(sub(q, at), thick));
    out = lerpV(body, add(slim, mul(INWARD, build.tuck * (1 - ease(Math.min(1, t))))), arm);
  }
  return [out[0] * side, out[1], out[2]];
}
