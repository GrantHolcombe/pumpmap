// The mannequin's victory move on the new-PR screen: our own choreography (a jump with a fist
// thrown up, a fist pump, both arms up), never a game's or anyone else's named dance. It's drawn
// once by scripts/celebration.ts, so nothing here ships with the app.
import { type Demo } from "../../src/lib/demos";
import { BODY, ease, lerpV, mix, type ArmPlace, type Pose, type V } from "../../src/lib/pose3d";
import { MOVE_MS } from "../../src/lib/pr-move";

const MOVE_S = MOVE_MS / 1000;

/** A number through the move: eased from each [second, value] to the next. */
const through = (keys: [number, number][]) => (s: number) =>
  keys.reduce((v, [at, to], i) => {
    if (!i) return to;
    const [from, was] = keys[i - 1]!;
    return v + (to - was) * ease((s - from) / (at - from));
  }, 0);

interface ArmKey extends ArmPlace {
  at: number;
  palm: V;
}
/** An arm through the move: the hand swings round the shoulder from each key to the next. */
const armThrough = (keys: ArmKey[]) => (s: number): { arm: ArmPlace; palm: V } => {
  const i = Math.max(0, Math.min(keys.length - 2, keys.findLastIndex((k) => k.at <= s)));
  const [a, b] = [keys[i]!, keys[i + 1]!];
  const k = ease((s - a.at) / (b.at - a.at));
  const pose = (arm: ArmPlace): Pose => ({ torso: 0, head: 0, arms: { hand: arm.hand, pole: arm.pole }, legs: { flex: 0, abd: 0, knee: 0, ankle: 0 } });
  return { arm: mix(pose(a), pose(b), k).arms as ArmPlace, palm: lerpV(a.palm, b.palm, k) };
};

// Hands in the chest's frame, x out to their own side.
const GUARD = { hand: [15, 36, 27] as V, pole: [0.7, -1, 0] as V, palm: [-1, 0, 0.2] as V };
const BACK = { hand: [29, -6, -20] as V, pole: [0.4, 0, -1] as V, palm: [-1, 0, 0] as V };
/** On the way from behind to overhead, so the arm comes up in front. */
const SWUNG = { hand: [22, 26, 44] as V, pole: [0.7, -0.6, -0.4] as V, palm: [-1, 0, 0.2] as V };
const PUNCH = { hand: [20, 102, 10] as V, pole: [1, 0, 0.4] as V, palm: [-1, 0, 0.3] as V };
const PULLED = { hand: [27, 24, 22] as V, pole: [0.5, -0.5, -1] as V, palm: [-1, 0.2, 0] as V };
const RAISED = { hand: [53, 90, 6] as V, pole: [1, -0.6, 0.2] as V, palm: [-0.5, 0, 1] as V };

/** In the air from and to, in seconds, and how high: as long as a real jump that high takes. */
const AIR = [0.56, 0.98] as const;
const JUMP_CM = 22;

const right = armThrough([
  { at: 0, ...GUARD },
  { at: 0.34, ...BACK },
  { at: 0.52, ...SWUNG },
  { at: 0.72, ...PUNCH },
  { at: 0.9, ...PUNCH },
  { at: 1.14, ...PULLED },
  { at: 1.24, ...PULLED },
  { at: 1.46, ...PUNCH },
  { at: 1.68, ...PULLED },
  { at: 1.76, ...PULLED },
  { at: 2.08, ...RAISED },
  { at: MOVE_S, ...RAISED },
]);
const left = armThrough([
  { at: 0, ...GUARD },
  { at: 0.34, ...BACK },
  { at: 0.72, ...GUARD },
  { at: 1.76, ...GUARD },
  { at: 2.08, ...RAISED },
  { at: MOVE_S, ...RAISED },
]);
/** How deep the knees bend: 0 standing. */
const dip = through([[0, 0.12], [0.34, 0.62], [0.56, 0], [0.96, 0.12], [1.14, 0.5], [1.44, 0.08], [1.68, 0.36], [2.08, 0], [MOVE_S, 0]]);
const toes = through([[0, 0], [0.4, 0], [0.56, 45], [0.72, 55], [0.98, 25], [1.08, 0], [MOVE_S, 0]]);
/** The heels come up behind at the top of the jump. */
const tuck = through([[0.56, 0], [0.76, 1], [0.96, 0]]);
const twist = through([[0, 0], [0.34, -8], [0.72, 14], [1.14, -14], [1.46, 10], [1.68, -14], [2.08, 0], [MOVE_S, 0]]);
const chestUp = through([[0, 0], [1.76, 0], [2.08, 1], [MOVE_S, 1]]);

function poseAtSecond(s: number): Pose {
  const air = (s - AIR[0]) / (AIR[1] - AIR[0]);
  const up = air <= 0 || air >= 1 ? 0 : JUMP_CM * 4 * air * (1 - air);
  const k = dip(s);
  const pitch = toes(s);
  const a = (pitch * Math.PI) / 180;
  const t = tuck(s);
  const foot = {
    ankle: [15, BODY.ankle + up + BODY.ball * Math.sin(a) + 12 * t, BODY.ball * (1 - Math.cos(a)) - 14 * t] as V,
    pole: [0.2, 0, 1] as V,
    pitch,
  };
  return {
    torso: 3 + 26 * k - 6 * chestUp(s),
    head: -3 - 14 * k - 8 * chestUp(s),
    hip: [0, BODY.ankle + up + BODY.ball * Math.sin(a) + 82.5 - 42 * k, -16 * k],
    wring: twist(s),
    legs: foot,
    arms: left(s).arm,
    armsR: right(s).arm,
  };
}

const STEPS = 96;
const poses = Array.from({ length: STEPS + 1 }, (_, i) => poseAtSecond((i / STEPS) * MOVE_S));
const palms = (arm: typeof left) => Array.from({ length: STEPS + 1 }, (_, i) => arm((i / STEPS) * MOVE_S).palm) as unknown as Demo["palm"];

/** The move as a demo the renderer can draw: t runs 0 to 1 over MOVE_S seconds. */
export const CELEBRATION: Demo = {
  start: poses[0]!,
  via: poses.slice(1, -1),
  end: poses.at(-1)!,
  frame: "pose",
  prop: "none",
  alsoFit: [(AIR[0] + AIR[1]) / 2 / MOVE_S],
  palm: palms(left),
  palmR: palms(right),
  cues: [],
};
