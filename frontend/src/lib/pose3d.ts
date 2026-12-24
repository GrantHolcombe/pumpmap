// The exercise demo skeleton (Grant, 2026-12-17): joint positions in 3D from a pose, with no
// drawing in it. lib/mannequin.ts points a rigged 3D model's bones along it; demos.ts holds
// the poses; the tests check form cues against it.
//
// Units are about a centimetre. Axes: X is the figure's left, Y up, Z the way it faces. The
// hip (pelvis centre) is the origin unless a keyframe pins a foot. Angles are degrees.
//
//   torso   lean forward from upright (0 standing, 90 face down)
//   head    nod forward from the torso line
//   legs    either angles (flex: thigh forward; abd: thigh out to the side; knee: bend; ankle:
//           + points the toes down), or planted: where the ankle stands on the floor and which
//           way the knee points (pole), with `hip` saying where the pelvis is. Planted feet stay
//           put through the rep, flat, toes turned out a little (or by toeOut).
//   arms    either angles (abd: raise to the side; flex: raise forward, negative behind;
//           turn: rotate the upper arm, moving which way the elbow bends; elbow: bend), or a hand
//           placement: where the hand goes, in the torso's frame from the hip, and which way the
//           elbow points (pole). A coach's cue reads as a placement ("hands on the bar").
//
// Both sides mirror: a placement's x is the left side's. With planted feet the origin is the
// floor below the middle of the stance; otherwise it's the hip.

export type V = [number, number, number];
export const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V, b: V): V => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const len = (a: V) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: V): V => mul(a, 1 / (len(a) || 1));
export const lerpV = (a: V, b: V, k: number): V => add(a, mul(sub(b, a), k));
const rad = (d: number) => (d * Math.PI) / 180;
/** Rotate v about the unit axis k by deg (right-handed). */
export function rot(v: V, k: V, deg: number): V {
  const c = Math.cos(rad(deg));
  const s = Math.sin(rad(deg));
  return add(add(mul(v, c), mul(cross(k, v), s)), mul(k, dot(k, v) * (1 - c)));
}

export interface ArmAngles {
  abd: number;
  flex: number;
  turn: number;
  elbow: number;
}
export interface ArmPlace {
  hand: V;
  pole: V;
}
export interface LegAngles {
  flex: number;
  abd: number;
  knee: number;
  ankle: number;
}
export interface LegPlant {
  /** The left ankle, on the floor frame (its y is BODY.ankle for a flat foot). */
  ankle: V;
  pole: V;
  /** How far the toes turn out, in degrees (default TOE_OUT; a sumo stance turns them more). */
  toeOut?: number;
  /** How far the foot tips forward from flat, in degrees: up on the toes (heel lifted) below
   * 90, toes pointing back past it (180 is a foot lying laces-down, pointing back). Negative
   * tips the toes up about the ankle (heels below a step, a foot on a leg press's platform). */
  pitch?: number;
  /** The foot hooks over a round pad this many cm in radius: `ankle` is the pad's middle, held in
   * the crook between the front of the shin and the top of the foot. The toes are pulled up
   * (BODY.hooked) so those two make a right angle, which turns about the pad. */
  over?: number;
}
export interface Pose {
  torso: number;
  head: number;
  arms: ArmAngles | ArmPlace;
  legs: LegAngles | LegPlant;
  /** The right leg, when it isn't the left's mirror image (a lunge, a split squat). Given
   * the same way as `legs`: x out to its own side. */
  legsR?: LegAngles | LegPlant;
  /** The right arm, when it isn't the left's mirror image (a one-arm press). Given the same way
   * as `arms`: x out to its own side. */
  armsR?: ArmAngles | ArmPlace;
  /** Where the pelvis is, for planted legs (floor frame). */
  hip?: V;
  /** How far both shoulders rise toward the ears (a shrug), along the spine. */
  shrug?: number;
  /** The torso tipped onto its side, in degrees after the lean: positive drops the left
   * shoulder toward the floor (a side plank on the left forearm at 90). */
  roll?: number;
  /** The torso turned about the vertical, in degrees after the lean and roll: positive turns
   * the chest to the figure's left. Arms and angle-set legs turn with it; planted feet stay. */
  twist?: number;
  /** The spine's own bend, from none at the pelvis to all of it at the shoulders, in degrees. `torso`,
   * `roll` and `twist` then place the pelvis, and hands placed in the torso's frame go with the
   * chest. `curl` rounds it forward (a crunch), `bend` tips the chest to the figure's left (a side
   * bend) and `wring` turns it to the left (a Russian twist). */
  curl?: number;
  bend?: number;
  wring?: number;
}
/** The model's spine bones from the pelvis up: how long each is, as a share of the torso, and how
 * much of the spine's bend it takes. */
const SPINE = [
  { long: 0.2, bent: 0 },
  { long: 0.31, bent: 1 / 3 },
  { long: 0.235, bent: 2 / 3 },
  { long: 0.255, bent: 1 },
];
/** How far the toes turn out. */
export const TOE_OUT = 8;

/** Segment lengths: Winter's anthropometric table (after Drillis & Contini) for a figure about
 * 172 tall. The model has its own lengths; these place hands and check cues. */
export const BODY = {
  torso: 50,
  neck: 9,
  head: 11.5,
  shoulderSpan: 18,
  shoulderDrop: 6,
  hipSpan: 9,
  upperArm: 31,
  forearm: 25.5,
  hand: 10,
  thigh: 42.5,
  shin: 42,
  heel: 5,
  toe: 19,
  /** Ankle to the ball of the foot, where the toes bend when the heel lifts. */
  ball: 13,
  /** The ankle's height above the floor with the foot flat. */
  ankle: 7,
  /** From the ankle's middle to the skin on the front of the shin, and (hooked) on top of the foot. */
  shinFront: 5,
  footTop: 0,
  /** How far a hooked foot's sole tips up from square to the shin, in degrees: its top slopes. */
  hooked: 15,
};

export interface Limb {
  side: 1 | -1;
  root: V;
  mid: V; // elbow or knee
  end: V; // wrist or ankle
  /** The middle of the hand (a grip) or the toes. */
  tip: V;
  heel?: V;
  /** A planted foot's tilt (LegPlant.pitch). */
  pitch?: number;
  /** Placed on the floor (LegPlant), rather than set by angles. */
  planted?: boolean;
  /** Which way a planted foot faces over the floor, before any tilt. */
  ahead?: V;
}
export interface Skeleton {
  hip: V;
  /** The top of the torso line, between the shoulders. */
  chest: V;
  neck: V;
  head: V;
  /** The torso's own axes: across (to the figure's left), up the spine, and forward. With a bent
   * spine, the chest's. */
  axes: { x: V; y: V; z: V };
  /** A bent spine's bones from the pelvis up: which way each runs and faces. */
  spine?: { y: V; z: V }[];
  arms: Limb[]; // left, right
  legs: Limb[]; // left, right
  /** Bone directions for the model, by its bone names. */
  dirs: Record<string, V>;
  /** How far the shoulders are raised (Pose.shrug). */
  shrug: number;
}

const X: V = [1, 0, 0];

/** Two-bone reach from `root` toward `target`: the middle joint (elbow, knee) bends toward
 * `pole`. If the target is out of reach, the chain points at it as far as it goes. */
function reach(root: V, target: V, pole: V, l1: number, l2: number): { mid: V; end: V } {
  const to = sub(target, root);
  const d = Math.min(l1 + l2 - 0.01, Math.max(Math.abs(l1 - l2) + 0.01, len(to)));
  const dir = norm(to);
  const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  const perp = norm(sub(pole, mul(dir, dot(pole, dir))));
  return { mid: add(add(root, mul(dir, x)), mul(perp, h)), end: add(root, mul(dir, d)) };
}

export function skeleton(p: Pose): Skeleton {
  const B = BODY;
  const hip: V = p.hip ?? [0, 0, 0];
  // A torso-frame direction in the figure's frame: the lean, then the roll, then the twist.
  const turn = (v: V) => rot(rot(rot(v, X, p.torso), [0, 0, 1], -(p.roll ?? 0)), [0, 1, 0], p.twist ?? 0);
  const tilt = (v: V) => add(hip, turn(v)); // a torso-frame point in the figure's frame
  // The same for the part of the spine that takes `k` of its bend.
  const spineTurn = (v: V, k: number) =>
    turn(rot(rot(rot(v, [0, 1, 0], (p.wring ?? 0) * k), [0, 0, 1], -(p.bend ?? 0) * k), X, (p.curl ?? 0) * k));
  const chestTurn = (v: V) => spineTurn(v, 1);
  const axes = { x: chestTurn(X), y: chestTurn([0, 1, 0]), z: chestTurn([0, 0, 1]) };
  const bent = !!(p.curl || p.bend || p.wring);
  const chest = bent ? SPINE.reduce((at, b) => add(at, mul(spineTurn([0, 1, 0], b.bent), B.torso * b.long)), hip) : add(hip, mul(axes.y, B.torso));
  // Where the hip would be if the spine were straight below the chest: what hands are placed from.
  const chestTilt = (v: V) => add(add(chest, mul(axes.y, -B.torso)), chestTurn(v));
  const headDir = rot(axes.y, axes.x, p.head);
  const neck = add(chest, mul(headDir, B.neck));
  const head = add(neck, mul(headDir, B.head));
  const dirs: Record<string, V> = { spine: axes.y, head: headDir };

  const arms = ([1, -1] as const).map((s): Limb => {
    const k = s === 1 ? "L" : "R";
    const root = chestTilt([s * B.shoulderSpan, B.torso - B.shoulderDrop + (p.shrug ?? 0), 0]);
    let U: V;
    let F: V;
    const spec = s === 1 ? p.arms : (p.armsR ?? p.arms);
    if ("hand" in spec) {
      // Two-bone reach: the hand goes to the placement (or as near as the arm reaches), the
      // elbow bends toward the pole.
      const a = spec;
      const target = chestTilt([s * a.hand[0], a.hand[1], a.hand[2]]);
      const pole = chestTurn([s * a.pole[0], a.pole[1], a.pole[2]]);
      const r = reach(root, target, pole, B.upperArm, B.forearm + B.hand / 2);
      U = norm(sub(r.mid, root));
      F = norm(sub(r.end, r.mid));
    } else {
      const a = spec;
      let up: V = [0, -1, 0];
      let hinge: V = [-1, 0, 0]; // the elbow folds the forearm forward when the arm hangs
      const out: V = [0, 0, s];
      up = rot(up, out, a.abd);
      hinge = rot(hinge, out, a.abd);
      up = rot(up, [-1, 0, 0], a.flex);
      hinge = rot(hinge, [-1, 0, 0], a.flex);
      hinge = rot(hinge, up, s * a.turn);
      U = chestTurn(up);
      F = chestTurn(rot(up, hinge, a.elbow));
    }
    dirs[`upper_arm.${k}`] = U;
    dirs[`forearm.${k}`] = F;
    const mid = add(root, mul(U, B.upperArm));
    const end = add(mid, mul(F, B.forearm));
    return { side: s, root, mid, end, tip: add(end, mul(F, B.hand / 2)) };
  });

  const legs = ([1, -1] as const).map((s): Limb => {
    const k = s === 1 ? "L" : "R";
    const root = tilt([s * B.hipSpan, 0, 0]);
    const spec = s === 1 ? p.legs : (p.legsR ?? p.legs);
    let T: V;
    let S: V;
    let Fo: V;
    let pitch: number | undefined;
    let flatFoot: V | undefined;
    if ("ankle" in spec && Array.isArray(spec.ankle)) {
      const l = spec as LegPlant;
      const at: V = [s * l.ankle[0], l.ankle[1], l.ankle[2]];
      const bend = (to: V) => reach(root, to, [s * l.pole[0], l.pole[1], l.pole[2]], B.thigh, B.shin);
      let r = bend(at);
      // The front of a shin, seen from the side: the way its foot points when square to it.
      const front = (of: { mid: V; end: V }) => norm(cross(sub(of.end, of.mid), X));
      if (l.over) {
        // The shin's angle depends on where the ankle is, and the ankle on the shin's angle.
        for (let i = 0; i < 30; i++) {
          const down = norm(sub(r.end, r.mid));
          r = bend(add(sub(at, mul(front(r), l.over + B.shinFront)), mul(down, l.over + B.footTop)));
        }
      }
      T = norm(sub(r.mid, root));
      S = norm(sub(r.end, r.mid));
      Fo = rot([0, 0, 1], [0, 1, 0], s * (l.toeOut ?? TOE_OUT)); // flat on the floor
      flatFoot = Fo;
      if (l.pitch) Fo = rot(Fo, norm(cross([0, 1, 0], Fo)), l.pitch); // tipped toes-down
      if (l.over) Fo = rot(front(r), X, -B.hooked);
      pitch = l.pitch;
    } else {
      const l = spec as LegAngles;
      let th: V = [0, -1, 0];
      let hinge: V = [1, 0, 0]; // the knee folds the shin back
      const out: V = [0, 0, s];
      th = rot(th, out, l.abd);
      hinge = rot(hinge, out, l.abd);
      th = rot(th, [-1, 0, 0], l.flex);
      hinge = rot(hinge, [-1, 0, 0], l.flex);
      const shin = rot(th, hinge, l.knee);
      // The foot points where the knee does (toes a little out), flat unless the ankle says not.
      let foot = rot(shin, mul(hinge, -1), 90 - l.ankle);
      foot = rot(foot, [0, 1, 0], s * TOE_OUT);
      T = turn(th);
      S = turn(shin);
      Fo = turn(foot);
    }
    dirs[`thigh.${k}`] = T;
    dirs[`shin.${k}`] = S;
    dirs[`foot.${k}`] = Fo;
    const mid = add(root, mul(T, B.thigh));
    const end = add(mid, mul(S, B.shin));
    // Up on the toes, the foot bends at the ball and the toes stay flat on the floor.
    const tip =
      flatFoot && pitch && pitch > 0 && pitch < 90
        ? add(add(end, mul(Fo, B.ball)), mul(flatFoot, B.toe - B.ball))
        : add(end, mul(Fo, B.toe));
    return { side: s, root, mid, end, tip, heel: add(end, mul(Fo, -B.heel)), pitch, planted: flatFoot !== undefined, ahead: flatFoot };
  });

  const spine = bent ? SPINE.map((b) => ({ y: spineTurn([0, 1, 0], b.bent), z: spineTurn([0, 0, 1], b.bent) })) : undefined;
  return { hip, chest, neck, head, axes, ...(spine ? { spine } : {}), arms, legs, dirs, shrug: p.shrug ?? 0 };
}

/** The same skeleton moved so its left ankle stands at the ankle's height over the origin
 * (planted feet already stand there; only the stance's offset moves). */
export function standing(s: Skeleton): Skeleton {
  const left = s.legs[0]!.end;
  const d: V = [-left[0], BODY.ankle - left[1], -left[2]];
  const m = (v: V) => add(v, d);
  const limb = (l: Limb): Limb => ({
    ...l,
    root: m(l.root),
    mid: m(l.mid),
    end: m(l.end),
    tip: m(l.tip),
    heel: l.heel && m(l.heel),
  });
  return {
    ...s,
    hip: m(s.hip),
    chest: m(s.chest),
    neck: m(s.neck),
    head: m(s.head),
    arms: s.arms.map(limb),
    legs: s.legs.map(limb),
  };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
function mixRecord<T extends object>(a: T, b: T, t: number): T {
  const out: Record<string, unknown> = {};
  for (const [k, va] of Object.entries(a)) {
    const vb = (b as Record<string, unknown>)[k];
    out[k] = Array.isArray(va)
      ? va.map((x: number, i) => lerp(x, (vb as number[])[i]!, t))
      : lerp(va as number, vb as number, t);
  }
  return out as T;
}
/** Between two hand placements: the hand swings around the shoulder, its distance from it
 * blending on its own, so a straight arm stays straight (a straight-line blend would pull the
 * hand in toward the shoulder and bend the elbow). */
function mixPlace(a: ArmPlace, b: ArmPlace, t: number): ArmPlace {
  const shoulder: V = [BODY.shoulderSpan, BODY.torso - BODY.shoulderDrop, 0];
  const va = sub(a.hand, shoulder);
  const vb = sub(b.hand, shoulder);
  const angle = Math.acos(Math.max(-1, Math.min(1, dot(norm(va), norm(vb)))));
  const axis = cross(va, vb);
  const dir = len(axis) < 1e-9 ? norm(va) : rot(norm(va), norm(axis), (angle * t * 180) / Math.PI);
  return {
    hand: add(shoulder, mul(dir, lerp(len(va), len(vb), t))),
    pole: lerpV(a.pole, b.pole, t),
  };
}

const mixArm = (a: ArmAngles | ArmPlace, b: ArmAngles | ArmPlace, t: number) =>
  "hand" in a && "hand" in b ? mixPlace(a, b, t) : mixRecord(a, b, t);

/** Between two poses. Both must place the arms (and legs) the same way. */
export function mix(a: Pose, b: Pose, t: number): Pose {
  return {
    torso: lerp(a.torso, b.torso, t),
    head: lerp(a.head, b.head, t),
    arms: mixArm(a.arms, b.arms, t),
    ...(a.armsR && b.armsR ? { armsR: mixArm(a.armsR, b.armsR, t) } : {}),
    legs: mixRecord(a.legs, b.legs, t),
    ...(a.legsR && b.legsR ? { legsR: mixRecord(a.legsR, b.legsR, t) } : {}),
    ...(a.hip && b.hip ? { hip: a.hip.map((x, i) => lerp(x, b.hip![i]!, t)) as V } : {}),
    ...(a.shrug !== undefined || b.shrug !== undefined ? { shrug: lerp(a.shrug ?? 0, b.shrug ?? 0, t) } : {}),
    ...(a.roll !== undefined || b.roll !== undefined ? { roll: lerp(a.roll ?? 0, b.roll ?? 0, t) } : {}),
    ...(a.twist !== undefined || b.twist !== undefined ? { twist: lerp(a.twist ?? 0, b.twist ?? 0, t) } : {}),
    ...(a.curl !== undefined || b.curl !== undefined ? { curl: lerp(a.curl ?? 0, b.curl ?? 0, t) } : {}),
    ...(a.bend !== undefined || b.bend !== undefined ? { bend: lerp(a.bend ?? 0, b.bend ?? 0, t) } : {}),
    ...(a.wring !== undefined || b.wring !== undefined ? { wring: lerp(a.wring ?? 0, b.wring ?? 0, t) } : {}),
  };
}

/** Slow out of one keyframe and into the next. */
export const ease = (t: number) => 0.5 - Math.cos(Math.PI * Math.min(1, Math.max(0, t))) / 2;

/** One rep, in ms: hold the start, move, hold the end, come back. */
export const LOOP_MS = 3200;
const HOLD = 0.12; // share of the loop held at each end
/** How far from start (0) to end (1) the loop is at phase 0..1. */
export function progress(phase: number, cycle = false): number {
  const go = 0.5 - HOLD;
  const p = ((phase % 1) + 1) % 1;
  if (cycle) return p; // round and round, no holds (a walk)
  if (p < HOLD) return 0;
  if (p < HOLD + go) return ease((p - HOLD) / go);
  if (p < 2 * HOLD + go) return 1;
  return 1 - ease((p - 2 * HOLD - go) / go);
}

/** How strongly the working muscles show at a phase of the loop (lib/muscle-map.ts): brightest
 * halfway through each movement, lowering and lifting alike, and down to HELD at the holds. */
export const HELD = 0.35;
export function effort(phase: number, cycle = false): number {
  const go = 0.5 - HOLD;
  const p = ((phase % 1) + 1) % 1;
  if (cycle) return 1; // working the whole way (a carry)
  const moving = (u: number) => HELD + (1 - HELD) * Math.sin(Math.PI * u);
  if (p < HOLD) return HELD;
  if (p < HOLD + go) return moving((p - HOLD) / go);
  if (p < 2 * HOLD + go) return HELD;
  return moving((p - 2 * HOLD - go) / go);
}

/** The demo's views (Grant, 2026-12-17), in the order its buttons show them. Side and the
 * three-quarter view look from the figure's right, so it faces screen right. Back is Front from the
 * other side (Grant, 2026-12-23), for muscles that face away in the rest. */
export const VIEWS = {
  front: { label: "Front", yaw: 0, elev: 8 },
  side: { label: "Side", yaw: -90, elev: 8 },
  back: { label: "Back", yaw: 180, elev: 8 },
  threeQuarter: { label: "¾", yaw: -50, elev: 12 },
} as const;
export type View = keyof typeof VIEWS;
export const DEFAULT_VIEW: View = "threeQuarter";

/** The camera, in the figure's frame: by default a three-quarter view from the front and the
 * figure's right (it faces screen right), a little above. `c` points toward the camera. */
export function camera(yaw = -50, elev = 12): { c: V; right: V; up: V } {
  const c: V = [
    Math.sin(rad(yaw)) * Math.cos(rad(elev)),
    Math.sin(rad(elev)),
    Math.cos(rad(yaw)) * Math.cos(rad(elev)),
  ];
  const right = norm(cross([0, 1, 0], c));
  return { c, right, up: cross(c, right) };
}
