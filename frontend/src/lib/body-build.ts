// The demo mannequin's two builds, following Settings > Body map figure as the flat body map does
// (lib/body-figures.ts): "shoulders" is the model as it comes, "hips" reshapes its skin to
// narrower shoulders, ribcage and waist, slimmer arms, and wider hips and thighs.
//
// Only the skin moves, never a joint, so both builds share every pose: hands stay on the bar, feet
// stay flat, and the form cues checked in demos.test.ts hold for both. The muscles
// (lib/muscle-detail.ts) are looked up by where each spot was before the reshaping, so one set of
// outlines fits both.
//
// Everything is in centimetres on the rest pose (standing, arms out in an A): out from the midline,
// up from the floor, and forward of the hip joints' line.
import type { V } from "./pose3d";
import { add, dot, lerpV, mul, sub } from "./pose3d";
import type { BodyShape } from "./session";

/** At a height: how many times as wide the body is, and as deep in front of and behind its middle. */
type Ring = readonly [y: number, wide: number, front: number, back: number];

export interface Build {
  /** Lowest first. Between rings the numbers blend; past the ends they hold. */
  rings: readonly Ring[];
  /** The arm's thickness at the shoulder, elbow and wrist. */
  arm: readonly [number, number, number];
}

/** The left arm's joints on the model. */
export const ARM: readonly [V, V, V] = [
  [17.3, 139.9, -3.7],
  [32.9, 115.5, -2.1],
  [45.1, 98.4, 1.4],
];

export const BUILDS: Record<BodyShape, Build | undefined> = {
  shoulders: undefined,
  hips: {
    rings: [
      [46, 1, 1, 1],
      [60, 1.04, 1, 1],
      [72, 1.08, 1, 1.02],
      [81, 1.13, 1, 1.06],
      [90, 1.15, 0.98, 1.07],
      [97, 1.04, 0.94, 1],
      [105, 0.9, 0.9, 0.95],
      [113, 0.86, 0.9, 0.92],
      [122, 0.87, 0.93, 0.92],
      [137, 0.9, 0.94, 0.92],
      [146, 0.9, 0.93, 0.93],
      [152, 0.92, 0.95, 0.95],
      [158, 1, 1, 1],
    ],
    arm: [0.84, 0.86, 1],
  },
};

const ease = (t: number) => t * t * (3 - 2 * t);

function ringAt(rings: readonly Ring[], y: number): Ring {
  const i = rings.findIndex((r) => r[0] > y);
  if (i === 0) return rings[0]!;
  if (i < 0) return rings[rings.length - 1]!;
  const [a, b] = [rings[i - 1]!, rings[i]!];
  const t = ease((y - a[0]) / (b[0] - a[0]));
  return [y, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t];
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
  const body: V = [q[0] * wide, q[1], q[2] * (q[2] > 0 ? front : back)];
  let out = body;
  if (arm > 0) {
    const { at, along } = onArm(q);
    const [shoulder, elbow, wrist] = build.arm;
    const t = Math.min(2, Math.max(0, along));
    const thick = t < 1 ? shoulder + (elbow - shoulder) * t : elbow + (wrist - elbow) * (t - 1);
    out = lerpV(body, add(at, mul(sub(q, at), thick)), arm);
  }
  return [out[0] * side, out[1], out[2]];
}
