// The exercise demo figure: one articulated figure in the body map's style, posed by joint
// angles (Grant, 2026-12-16: our own drawing driven by per-exercise pose data; no photos, no
// tracing). Pure functions, so the Vue component, the tests and the contact sheet script
// (scripts/pose-sheet.ts) draw exactly the same thing.
//
// Angles are degrees. A direction is measured from straight up, positive toward the way the
// figure faces (screen right in the side view), so 90 is forward and 180 is down. Each joint is
// relative to its parent, as the body moves:
//   torso     the hip-to-shoulder line: 0 standing, 90 face down, -90 lying on the back
//   head      neck tilt from the torso line, forward positive
//   shoulder  0 arm hanging along the torso, 90 reaching forward (front view: out to the side),
//             180 overhead; negative reaches back
//   elbow     0 straight, bends the forearm toward the front (a curl). Front view only, a
//             negative elbow tips the forearm down: a slightly bent elbow pointing back, seen
//             from the front (the top of a lateral raise, elbow above the hand)
//   hip       0 in line with the torso, 90 thigh forward (seated); negative is behind
//   knee      0 straight, bends the shin back
//   ankle     0 foot at a right angle to the shin, positive points the toes down
// Side view: "near" limbs face the viewer and are drawn over the body, "far" ones behind it.
// Front view: near is the figure's left (screen right), far its right, mirrored.
import type { BodyShape } from "./session";

export type View = "side" | "front";

export interface Arm {
  shoulder: number;
  elbow: number;
}
export interface Leg {
  hip: number;
  knee: number;
  ankle: number;
}
export interface Pose {
  torso: number;
  head: number;
  armNear: Arm;
  armFar: Arm;
  legNear: Leg;
  legFar: Leg;
}

export type Joint = "torso" | "head" | "shoulder" | "elbow" | "hip" | "knee" | "ankle";

/** What a body can do (and a little slack). Pose data outside these fails the tests. The
 * front view's elbow may also tip the forearm down, to FRONT_ELBOW_DOWN. */
export const LIMITS: Record<Joint, [number, number]> = {
  torso: [-180, 180],
  head: [-45, 60],
  shoulder: [-70, 185],
  elbow: [0, 155],
  hip: [-40, 150],
  knee: [0, 155],
  ankle: [-35, 60],
};
export const FRONT_ELBOW_DOWN = -30;

/** Body points a keyframe can pin to a spot in the scene. */
export type BodyPoint =
  | "hip"
  | "shoulder"
  | "head"
  | "handNear"
  | "handFar"
  | "elbowNear"
  | "kneeNear"
  | "ankleNear"
  | "ankleFar"
  | "toeNear"
  | "heelNear";

export interface Anchor {
  point: BodyPoint;
  x: number;
  y: number;
}

export interface Keyframe {
  pose: Pose;
  /** Where the figure is pinned; feet stay planted as the angles ease between keyframes. */
  anchor: Anchor;
}

export type Prop =
  | { kind: "barbell"; on?: "back" } // plates on the bar at the hands, or across the upper back
  | { kind: "dumbbell" } // one in each hand
  | { kind: "kettlebell"; hands?: "one" | "both" }
  | { kind: "handle"; from: [number, number] } // a cable from a pulley to the near hand
  | { kind: "stack"; x: number } // the cable machine's weight stack and post
  | { kind: "bench"; x: number; y: number; length: number; incline?: number }
  | { kind: "seat"; x: number; y: number; back?: number } // machine seat, back pad at an angle
  | { kind: "bar"; x: number; y: number } // pull-up bar, rack or dip bar end-on
  | { kind: "box"; x: number; y: number; w: number; h: number }
  | { kind: "pad"; at: BodyPoint } // a machine's roller pad on a limb
  | { kind: "mat" }
  | { kind: "wall"; x: number };

export interface Demo {
  view: View;
  start: Keyframe;
  end: Keyframe;
  /** Optional middle keyframe (a clean's pull, a get-up's half-way point). */
  mid?: Keyframe;
  props: Prop[];
}

// --- The scene ------------------------------------------------------------------------------

export const SIZE = 200;
export const FLOOR = 192;

interface Build {
  headR: number;
  neck: number;
  torso: number;
  upperArm: number;
  forearm: number;
  hand: number;
  thigh: number;
  shin: number;
  heel: number;
  toe: number;
  /** Half-widths: side view depth, front view width. */
  chest: { side: number; front: number };
  hips: { side: number; front: number };
  /** Where the arms hang from and the legs start, off the midline, in the front view. */
  shoulderSpan: number;
  /** Front view: how far below the top of the torso line the arms attach. Set so the top of
   * the arm sits inside the torso's rounded shoulder, and collarbone to shoulder reads as one
   * smooth slope (not a peak at the arm). */
  shoulderDrop: number;
  hipSpan: number;
}

const BASE = {
  headR: 10.5,
  neck: 7,
  torso: 56,
  upperArm: 31,
  forearm: 27,
  hand: 8,
  thigh: 44,
  shin: 42,
  heel: 5,
  toe: 16,
};

/** The two figures from Settings > Body map figure: a display choice, never a gender. */
export const BUILDS: Record<BodyShape, Build> = {
  shoulders: {
    ...BASE,
    chest: { side: 14.5, front: 21 },
    hips: { side: 10, front: 15 },
    shoulderSpan: 19,
    shoulderDrop: 8,
    hipSpan: 9,
  },
  hips: {
    ...BASE,
    chest: { side: 13, front: 17 },
    hips: { side: 11.5, front: 18.5 },
    shoulderSpan: 15,
    shoulderDrop: 8,
    hipSpan: 11,
  },
};

// Limb thickness (radius at each end).
const R = {
  upperArm: [5.5, 4.3],
  forearm: [4.3, 3.4],
  hand: [3.4, 3],
  thigh: [7.6, 5.8],
  shin: [5.8, 3.8],
  foot: 2.8,
  neck: 4.2,
} as const;

type Pt = [number, number];

const rad = (deg: number) => (deg * Math.PI) / 180;
/** The direction from a to b, in this file's convention (0 up, 90 the figure's front). */
const angleOf = (a: Pt, b: Pt) => (Math.atan2(b[0] - a[0], -(b[1] - a[1])) * 180) / Math.PI;
const step = (p: Pt, dir: number, len: number): Pt => [
  p[0] + Math.sin(rad(dir)) * len,
  p[1] - Math.cos(rad(dir)) * len,
];

export interface Skeleton {
  hip: Pt;
  shoulder: Pt;
  neck: Pt;
  head: Pt;
  arms: { side: "near" | "far"; shoulder: Pt; elbow: Pt; wrist: Pt; hand: Pt }[];
  legs: { side: "near" | "far"; hip: Pt; knee: Pt; ankle: Pt; heel: Pt; toe: Pt }[];
}

/** Joint positions, with the hip (pelvis centre) at the origin. */
function skeleton(pose: Pose, view: View, b: Build): Skeleton {
  const hip: Pt = [0, 0];
  const t = pose.torso;
  const shoulder = step(hip, t, b.torso);
  const neck = step(shoulder, t + pose.head, b.neck);
  const head = step(neck, t + pose.head, b.headR);
  // Front view: limbs hang from points out to each side, across the torso line.
  const across = (p: Pt, d: number, mirror: number): Pt =>
    view === "front" ? step(p, t + 90 * mirror, d) : p;
  const arms = (["near", "far"] as const).map((side) => {
    const a = side === "near" ? pose.armNear : pose.armFar;
    const m = view === "front" && side === "far" ? -1 : 1;
    const from =
      view === "front"
        ? step(across(shoulder, b.shoulderSpan, m), t + 180, b.shoulderDrop)
        : shoulder;
    const upper = t + m * (180 - a.shoulder);
    const lower = upper - m * a.elbow;
    const elbow = step(from, upper, b.upperArm);
    const wrist = step(elbow, lower, b.forearm);
    return { side, shoulder: from, elbow, wrist, hand: step(wrist, lower, b.hand / 2) };
  });
  const legs = (["near", "far"] as const).map((side) => {
    const l = side === "near" ? pose.legNear : pose.legFar;
    const m = view === "front" && side === "far" ? -1 : 1;
    const from = across(hip, b.hipSpan, m);
    const thigh = t + m * (180 - l.hip);
    const shin = thigh + m * l.knee;
    const foot = shin - m * (90 - l.ankle);
    const knee = step(from, thigh, b.thigh);
    const ankle = step(knee, shin, b.shin);
    // The front view sees the foot end-on: a short stub under the ankle.
    const heel = view === "front" ? step(ankle, shin, 3) : step(ankle, foot + 180, b.heel);
    const toe = view === "front" ? step(ankle, shin + m * 25, 6) : step(ankle, foot, b.toe);
    return { side, hip: from, knee, ankle, heel, toe };
  });
  return { hip, shoulder, neck, head, arms, legs };
}

function point(s: Skeleton, p: BodyPoint): Pt {
  const arm = (side: "near" | "far") => s.arms.find((a) => a.side === side)!;
  const leg = (side: "near" | "far") => s.legs.find((l) => l.side === side)!;
  switch (p) {
    case "hip":
      return s.hip;
    case "shoulder":
      return s.shoulder;
    case "head":
      return s.head;
    case "handNear":
      return arm("near").hand;
    case "handFar":
      return arm("far").hand;
    case "elbowNear":
      return arm("near").elbow;
    case "kneeNear":
      return leg("near").knee;
    case "ankleNear":
      return leg("near").ankle;
    case "ankleFar":
      return leg("far").ankle;
    case "toeNear":
      return leg("near").toe;
    case "heelNear":
      return leg("near").heel;
  }
}

/** The skeleton moved so the keyframe's anchor point sits where it says. */
export function place(pose: Pose, anchor: Anchor, view: View, shape: BodyShape): Skeleton {
  const s = skeleton(pose, view, BUILDS[shape]);
  const at = point(s, anchor.point);
  const dx = anchor.x - at[0];
  const dy = anchor.y - at[1];
  const move = (p: Pt): Pt => [p[0] + dx, p[1] + dy];
  return {
    hip: move(s.hip),
    shoulder: move(s.shoulder),
    neck: move(s.neck),
    head: move(s.head),
    arms: s.arms.map((a) => ({
      side: a.side,
      shoulder: move(a.shoulder),
      elbow: move(a.elbow),
      wrist: move(a.wrist),
      hand: move(a.hand),
    })),
    legs: s.legs.map((l) => ({
      side: l.side,
      hip: move(l.hip),
      knee: move(l.knee),
      ankle: move(l.ankle),
      heel: move(l.heel),
      toe: move(l.toe),
    })),
  };
}

// --- Easing between keyframes ---------------------------------------------------------------

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mixArm = (a: Arm, b: Arm, t: number): Arm => ({
  shoulder: lerp(a.shoulder, b.shoulder, t),
  elbow: lerp(a.elbow, b.elbow, t),
});
const mixLeg = (a: Leg, b: Leg, t: number): Leg => ({
  hip: lerp(a.hip, b.hip, t),
  knee: lerp(a.knee, b.knee, t),
  ankle: lerp(a.ankle, b.ankle, t),
});

export function mixPose(a: Pose, b: Pose, t: number): Pose {
  return {
    torso: lerp(a.torso, b.torso, t),
    head: lerp(a.head, b.head, t),
    armNear: mixArm(a.armNear, b.armNear, t),
    armFar: mixArm(a.armFar, b.armFar, t),
    legNear: mixLeg(a.legNear, b.legNear, t),
    legFar: mixLeg(a.legFar, b.legFar, t),
  };
}

/** Slow out of one keyframe and into the next. */
export const ease = (t: number) => 0.5 - Math.cos(Math.PI * Math.min(1, Math.max(0, t))) / 2;

/** One loop: hold the start, move to the end (through mid), hold, and come back. */
export const LOOP_MS = 3200;
const HOLD = 0.12; // share of the loop held at each end

/**
 * The skeleton at a point in the loop (phase 0 to 1). The anchor eases too, as a point in the
 * scene, so a figure pinned by its feet keeps them still while the rest moves.
 */
export function frame(demo: Demo, phase: number, shape: BodyShape): Skeleton {
  const p = ((phase % 1) + 1) % 1;
  const move = (1 - 2 * HOLD) / 2;
  let t: number; // 0 = start keyframe, 1 = end
  if (p < HOLD) t = 0;
  else if (p < HOLD + move) t = ease((p - HOLD) / move);
  else if (p < 2 * HOLD + move) t = 1;
  else t = 1 - ease((p - 2 * HOLD - move) / move);
  return at(demo, t, shape);
}

/** The skeleton part-way from start (0) to end (1), through mid at 0.5 when there is one. */
export function at(demo: Demo, t: number, shape: BodyShape): Skeleton {
  let a = demo.start;
  let b = demo.end;
  let u = t;
  if (demo.mid) {
    if (t < 0.5) {
      b = demo.mid;
      u = t * 2;
    } else {
      a = demo.mid;
      u = (t - 0.5) * 2;
    }
  }
  if (a.anchor.point !== b.anchor.point) {
    throw new Error(`keyframes pin different points (${a.anchor.point}, ${b.anchor.point})`);
  }
  const anchor = {
    point: a.anchor.point,
    x: lerp(a.anchor.x, b.anchor.x, u),
    y: lerp(a.anchor.y, b.anchor.y, u),
  };
  return place(mixPose(a.pose, b.pose, u), anchor, demo.view, shape);
}

// --- Drawing --------------------------------------------------------------------------------

/** A shape to draw: layer says how (ExerciseDemo.vue and the contact sheet style each). */
export interface Shape {
  layer:
    | "far"
    | "body"
    // An arm's edge, drawn again where it lies over the body ("over") but not at the
    // shoulder ("joint"), so arm and torso stay one silhouette that blends at the armpit.
    | "arm"
    | "over"
    | "joint"
    | "prop"
    | "prop-line"
    | "prop-back"
    | "floor";
  d: string;
}

const f = (n: number) => Math.round(n * 10) / 10;

/** A limb segment: two circles joined by their outer tangents (thicker end at a). */
export function capsule(a: Pt, b: Pt, ra: number, rb: number): string {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const d = Math.hypot(dx, dy);
  if (d < Math.abs(ra - rb) + 0.01) return circle(d < 0.01 || ra >= rb ? a : b, Math.max(ra, rb));
  const theta = Math.atan2(dy, dx);
  const phi = Math.acos((ra - rb) / d);
  const pa1: Pt = [a[0] + ra * Math.cos(theta + phi), a[1] + ra * Math.sin(theta + phi)];
  const pa2: Pt = [a[0] + ra * Math.cos(theta - phi), a[1] + ra * Math.sin(theta - phi)];
  const pb1: Pt = [b[0] + rb * Math.cos(theta + phi), b[1] + rb * Math.sin(theta + phi)];
  const pb2: Pt = [b[0] + rb * Math.cos(theta - phi), b[1] + rb * Math.sin(theta - phi)];
  return (
    `M${f(pa1[0])} ${f(pa1[1])} L${f(pb1[0])} ${f(pb1[1])} ` +
    `A${f(rb)} ${f(rb)} 0 0 0 ${f(pb2[0])} ${f(pb2[1])} ` +
    `L${f(pa2[0])} ${f(pa2[1])} A${f(ra)} ${f(ra)} 0 1 0 ${f(pa1[0])} ${f(pa1[1])}Z`
  );
}

export function circle(c: Pt, r: number): string {
  return (
    `M${f(c[0] - r)} ${f(c[1])} A${f(r)} ${f(r)} 0 1 0 ${f(c[0] + r)} ${f(c[1])} ` +
    `A${f(r)} ${f(r)} 0 1 0 ${f(c[0] - r)} ${f(c[1])}Z`
  );
}

function rect(x: number, y: number, w: number, h: number, r = 2): string {
  return (
    `M${f(x + r)} ${f(y)} H${f(x + w - r)} Q${f(x + w)} ${f(y)} ${f(x + w)} ${f(y + r)} ` +
    `V${f(y + h - r)} Q${f(x + w)} ${f(y + h)} ${f(x + w - r)} ${f(y + h)} H${f(x + r)} ` +
    `Q${f(x)} ${f(y + h)} ${f(x)} ${f(y + h - r)} V${f(y + r)} Q${f(x)} ${f(y)} ${f(x + r)} ${f(y)}Z`
  );
}

/** A rectangle along a line from a to b, `w` thick (a bench pad at an angle). */
function slab(a: Pt, b: Pt, w: number): string {
  return capsule(a, b, w / 2, w / 2);
}

function legs(s: Skeleton, side: "near" | "far", view: View): string[] {
  return s.legs
    .filter((x) => x.side === side)
    .flatMap((l) => [
      capsule(l.hip, l.knee, R.thigh[0], R.thigh[1]),
      capsule(l.knee, l.ankle, R.shin[0], R.shin[1]),
      capsule(l.heel, l.toe, R.foot, view === "front" ? R.foot + 0.6 : R.foot - 0.6),
    ]);
}

function arms(s: Skeleton, side: "near" | "far"): string[] {
  return s.arms
    .filter((x) => x.side === side)
    .flatMap((a) => [
      capsule(a.shoulder, a.elbow, R.upperArm[0], R.upperArm[1]),
      capsule(a.elbow, a.wrist, R.forearm[0], R.forearm[1]),
      capsule(a.wrist, a.hand, R.hand[0], R.hand[1] + 0.4),
    ]);
}

function trunk(s: Skeleton, view: View, b: Build): string[] {
  const chest = view === "side" ? b.chest.side : b.chest.front;
  const hips = view === "side" ? b.hips.side : b.hips.front;
  // The chest sits a little below the shoulder joint, so the arm's top blends into it.
  const dx = s.shoulder[0] - s.hip[0];
  const dy = s.shoulder[1] - s.hip[1];
  const len = Math.hypot(dx, dy);
  const chestAt: Pt = [s.hip[0] + (dx * (len - 6)) / len, s.hip[1] + (dy * (len - 6)) / len];
  return [
    capsule(s.hip, chestAt, hips, chest),
    capsule(s.shoulder, s.neck, R.neck, R.neck),
    circle(s.head, b.headR),
  ];
}

const PLATE = 22; // a full-size plate's radius, about 45 cm across at this scale

function attached(props: Prop[], s: Skeleton, view: View, side: "near" | "far"): Shape[] {
  const out: Shape[] = [];
  const hand = s.arms.find((a) => a.side === side)!.hand;
  const otherHand = s.arms.find((a) => a.side !== side)!.hand;
  for (const p of props) {
    if (p.kind === "barbell" && p.on === "back") {
      // Resting behind the neck on the upper back: just behind the shoulder joint.
      if (side === "near") {
        const c = step(s.shoulder, angleOf(s.hip, s.shoulder) - 90, 9);
        out.push({ layer: "prop", d: circle(c, PLATE) });
      }
    } else if (p.kind === "barbell") {
      if (view === "side") {
        if (side === "near") out.push({ layer: "prop", d: circle(hand, PLATE) });
        else out.push({ layer: "prop-back", d: circle(hand, PLATE) });
      } else if (side === "near") {
        // Front view: the bar runs through both hands, plates past each side.
        const [l, r] = hand[0] < otherHand[0] ? [hand, otherHand] : [otherHand, hand];
        const y = (l[1] + r[1]) / 2;
        out.push({ layer: "prop-line", d: `M${f(l[0] - 46)} ${f(y)} H${f(r[0] + 46)}` });
        out.push({ layer: "prop", d: rect(l[0] - 44, y - PLATE, 8, PLATE * 2, 2) });
        out.push({ layer: "prop", d: rect(r[0] + 36, y - PLATE, 8, PLATE * 2, 2) });
      }
    } else if (p.kind === "dumbbell") {
      const layer = side === "near" ? "prop" : "prop-back";
      // Handle pointing away from the viewer in both views (a neutral grip from the front,
      // Grant 2026-12-17): only the end plate shows, a circle at the fist.
      out.push({ layer, d: circle(hand, 7.5) });
    } else if (p.kind === "kettlebell" && side === "near") {
      // Held in the near hand, or by both (a swing, a goblet squat): the bell hangs below.
      const grip: Pt =
        p.hands === "both" ? [(hand[0] + otherHand[0]) / 2, (hand[1] + otherHand[1]) / 2] : hand;
      const c: Pt = [grip[0], grip[1] + 10];
      out.push({ layer: "prop", d: circle(c, 9) });
      out.push({
        layer: "prop-line",
        d: `M${f(c[0] - 5)} ${f(c[1] - 7)} Q${f(grip[0])} ${f(grip[1] - 6)} ${f(c[0] + 5)} ${f(c[1] - 7)}`,
      });
    } else if (p.kind === "handle" && side === "near") {
      out.push({ layer: "prop-line", d: `M${f(p.from[0])} ${f(p.from[1])} L${f(hand[0])} ${f(hand[1])}` });
      out.push({ layer: "prop", d: circle(hand, 3.2) });
    } else if (p.kind === "pad" && side === "near") {
      out.push({ layer: "prop", d: circle(point(s, p.at), 6) });
    }
  }
  return out;
}

function fixed(props: Prop[]): Shape[] {
  const out: Shape[] = [];
  for (const p of props) {
    if (p.kind === "bench") {
      const incline = p.incline ?? 0;
      if (incline === 0) {
        out.push({ layer: "prop-back", d: rect(p.x, p.y, p.length, 6, 2.5) });
      } else {
        // The seat stays flat; the back pad rises (or for a decline, falls) toward the head end.
        const seat = Math.min(26, p.length / 3);
        out.push({ layer: "prop-back", d: rect(p.x + p.length - seat, p.y, seat, 6, 2.5) });
        const back = step([p.x + p.length - seat, p.y + 3], -90 + incline, p.length - seat);
        out.push({ layer: "prop-back", d: slab([p.x + p.length - seat, p.y + 3], back, 6) });
      }
      out.push({ layer: "prop-line", d: `M${f(p.x + 10)} ${f(p.y + 6)} V${FLOOR} M${f(p.x + p.length - 10)} ${f(p.y + 6)} V${FLOOR}` });
    } else if (p.kind === "seat") {
      out.push({ layer: "prop-back", d: rect(p.x - 14, p.y, 28, 6, 2.5) });
      out.push({ layer: "prop-line", d: `M${f(p.x)} ${f(p.y + 6)} V${FLOOR}` });
      if (p.back !== undefined) {
        const top = step([p.x - 14, p.y], p.back, 52);
        out.push({ layer: "prop-back", d: slab([p.x - 14, p.y + 2], top, 6) });
      }
    } else if (p.kind === "bar") {
      // End-on: the bar, and its bracket rising to the frame so it doesn't cross the body.
      out.push({ layer: "prop-line", d: `M${f(p.x)} ${f(p.y)} V4` });
      out.push({ layer: "prop", d: circle([p.x, p.y], 2.6) });
    } else if (p.kind === "box") {
      out.push({ layer: "prop-back", d: rect(p.x, p.y, p.w, p.h, 3) });
    } else if (p.kind === "stack") {
      out.push({ layer: "prop-back", d: rect(p.x - 7, 20, 14, FLOOR - 20, 3) });
      out.push({ layer: "prop-back", d: rect(p.x - 5, FLOOR - 50, 10, 46, 1.5) });
    } else if (p.kind === "mat") {
      out.push({ layer: "prop-back", d: rect(16, FLOOR - 3, SIZE - 32, 3, 1.5) });
    } else if (p.kind === "wall") {
      out.push({ layer: "prop-back", d: rect(p.x, 8, 6, FLOOR - 8, 1) });
    }
  }
  return out;
}

/**
 * Everything to draw for one skeleton, back to front: fixed props, the far limbs and what they
 * hold, the body, the near limbs and what they hold. Body shapes are drawn twice by the
 * renderer (outline, then fill) so the parts merge into one smooth silhouette.
 */
export function shapes(demo: Demo, s: Skeleton, shape: BodyShape): Shape[] {
  const b = BUILDS[shape];
  const side = demo.view === "side";
  const as = (layer: Shape["layer"]) => (d: string) => ({ layer, d });
  const front = side ? arms(s, "near") : [...arms(s, "near"), ...arms(s, "far")];
  const roots = s.arms.filter((a) => !side || a.side === "near").map((a) => a.shoulder);
  return [
    { layer: "floor", d: `M-200 ${FLOOR + 1} H${SIZE + 200}` }, // the view box trims it
    ...fixed(demo.props),
    ...attached(demo.props, s, demo.view, "far"),
    // Side view: the far limbs, shaded, behind the body. Facing the viewer, both sides are
    // part of the body.
    ...(side ? [...legs(s, "far", "side"), ...arms(s, "far")].map(as("far")) : []),
    ...[
      ...trunk(s, demo.view, b),
      ...legs(s, "near", demo.view),
      ...(side ? [] : legs(s, "far", "front")),
      ...front,
    ].map(as("body")),
    ...front.map(as("arm")),
    ...[...trunk(s, demo.view, b), ...legs(s, "near", demo.view)].map(as("over")),
    ...roots.map((r) => ({ layer: "joint" as const, d: circle(r, R.upperArm[0] + 5) })),
    ...attached(demo.props, s, demo.view, "near"),
  ];
}

/**
 * The SVG view box: the 200 x 200 scene, or a larger square when the demo reaches outside it
 * (arms overhead, hanging from a bar), so every frame fits. The floor stays at the bottom, and
 * the figure gets smaller rather than cut off.
 */
export function viewBox(demo: Demo, shape: BodyShape): [number, number, number, number] {
  const plates = demo.props.some((p) => p.kind === "barbell") && demo.view === "side";
  const handRoom = (plates ? PLATE : 10) + 3;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  const take = ([x, y]: Pt, room: number) => {
    minX = Math.min(minX, x - room);
    maxX = Math.max(maxX, x + room);
    minY = Math.min(minY, y - room);
  };
  for (const t of [0, 0.25, 0.5, 0.75, 1]) {
    const k = at(demo, t, shape);
    take(k.head, BUILDS[shape].headR + 4);
    for (const a of k.arms) take(a.hand, handRoom);
    for (const p of [...k.arms.map((a) => a.elbow), ...k.legs.flatMap((l) => [l.knee, l.heel, l.toe])]) {
      take(p, 10);
    }
  }
  const bottom = FLOOR + 6;
  const side = Math.max(bottom - minY, maxX - minX);
  if (side <= SIZE && minX >= 0 && maxX <= SIZE) return [0, 0, SIZE, SIZE];
  const big = Math.max(side, SIZE);
  // Keep the scene centred unless the figure itself is off to one side.
  const cx = minX >= SIZE / 2 - big / 2 && maxX <= SIZE / 2 + big / 2 ? SIZE / 2 : (minX + maxX) / 2;
  return [f(cx - big / 2), f(bottom - big), f(big), f(big)];
}

/** Angles outside LIMITS, as "where: joint value" messages (for tests). */
export function outOfLimits(pose: Pose, view: View = "side"): string[] {
  const bad: string[] = [];
  const check = (where: string, joint: Joint, v: number) => {
    const [min, hi] = LIMITS[joint];
    const lo = joint === "elbow" && view === "front" ? FRONT_ELBOW_DOWN : min;
    if (!(v >= lo && v <= hi)) bad.push(`${where} ${joint} ${v}`);
  };
  check("", "torso", pose.torso);
  check("", "head", pose.head);
  for (const [k, a] of [["armNear", pose.armNear], ["armFar", pose.armFar]] as const) {
    check(k, "shoulder", a.shoulder);
    check(k, "elbow", a.elbow);
  }
  for (const [k, l] of [["legNear", pose.legNear], ["legFar", pose.legFar]] as const) {
    check(k, "hip", l.hip);
    check(k, "knee", l.knee);
    check(k, "ankle", l.ankle);
  }
  return bad;
}
