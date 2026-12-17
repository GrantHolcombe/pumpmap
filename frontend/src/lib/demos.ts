// Pose data for the exercise demos (lib/mannequin.ts draws them, on lib/pose3d.ts's skeleton),
// keyed by catalog exercise name as in backend/catalog/exercises.csv. Exercises without an
// entry show their steps only.
//
// Each demo lists the coaching cues its poses follow, with a source, and every cue that a
// skeleton can show is a check: demos.test.ts runs it on every frame of the rep. Every demo is
// still looked at on the contact sheet (`npm run poses:sheet`) before it ships.
import { BODY, add, dot, len, lerpV, mul, norm, rot, sub, type Pose, type Skeleton, type V } from "./pose3d.ts";

export type Prop =
  | "barbell-back" // a barbell across the upper back, in both hands
  | "barbell" // a barbell in both hands
  | "dumbbells"; // one in each hand

export interface Cue {
  /** The cue, in our words. */
  says: string;
  source: string;
  /** Run on the skeleton at each point t (0 start, 1 end) of the rep: a problem, or nothing
   * when the pose follows the cue. Cues a skeleton can't show (breathing, bracing) have none. */
  check?: (s: Skeleton, t: number) => string | undefined;
}

export interface Demo {
  start: Pose;
  end: Pose;
  prop: Prop;
  /** Which way the left palm faces at the start and end, in the figure's frame (X its left,
   * Y up, Z forward); the right hand mirrors it. Fingers close around the bar or handle. */
  palm: [V, V];
  cues: Cue[];
}

// --- Helpers for cue checks -------------------------------------------------------------------

/** Where the bar runs: between the two grips. */
export const barAt = (s: Skeleton): V => lerpV(s.arms[0]!.tip, s.arms[1]!.tip, 0.5);
const midFoot = (s: Skeleton): V => lerpV(s.legs[0]!.heel!, s.legs[0]!.tip, 0.5);
const deg = (a: V, b: V) => (Math.acos(Math.max(-1, Math.min(1, dot(norm(a), norm(b))))) * 180) / Math.PI;
const flat = (v: V): V => [v[0], 0, v[2]];
const f1 = (n: number) => n.toFixed(1);
/** How far the elbow bends: 0 straight. */
const elbowBend = (s: Skeleton) => {
  const a = s.arms[0]!;
  return deg(sub(a.mid, a.root), sub(a.end, a.mid));
};

/** A point on the torso: k of the way up the spine, `depth` in front of it (negative: behind). */
const onTorso = (s: Skeleton, k: number, depth: number): V =>
  add(add(s.hip, mul(s.axes.y, BODY.torso * k)), mul(s.axes.z, depth));

// --- Sources ----------------------------------------------------------------------------------

const STRONGLIFTS_SQUAT = "StrongLifts, How to Squat with Proper Form: https://stronglifts.com/squat/";
const EXRX_SQUAT = "ExRx, Barbell Squat: https://exrx.net/WeightExercises/Quadriceps/BBSquat";
const EXRX_ROW = "ExRx, Barbell Bent-over Row: https://exrx.net/WeightExercises/BackGeneral/BBBentOverRow";
const UNMC_RAISE =
  "UNMC Center for Healthy Living, Dumbbell Lateral Raise: https://www.unmc.edu/cfhl/_documents/dumbbell_lateral_raise_transcript.txt";
const LIFE_RAISE =
  "Experience Life, Break It Down: The Lateral Raise: https://experiencelife.lifetime.life/article/break-it-down-the-lateral-raise/";

// --- Back squat -------------------------------------------------------------------------------

/** Where a back squat's bar rests: just below the top of the shoulders, behind them. */
const upperBack = (s: Skeleton) => onTorso(s, 0.94, -9);
// Hands on the bar a fist outside the shoulders; elbows point down and back.
const SQUAT_GRIP = { hand: [38, 47, -9] as V, pole: [0.3, -1, -0.7] as V };
// Feet a little wider than the hips, knees pushed out over the toes.
const SQUAT_STANCE = { ankle: [16, BODY.ankle, 0] as V, pole: [0.26, 0, 0.97] as V };

// Hip position and lean solved so the bar sits over mid-foot (the cue checks below).
const backSquat: Demo = {
  start: { torso: 9, head: -4, hip: [0, 89, 4.5], arms: SQUAT_GRIP, legs: SQUAT_STANCE },
  end: { torso: 36, head: -20, hip: [0, 40, -17], arms: SQUAT_GRIP, legs: SQUAT_STANCE },
  prop: "barbell-back",
  palm: [
    [0, 0.3, 1],
    [0, 0.3, 1],
  ],
  cues: [
    {
      says: "Rest the bar on your upper back and hold it there with both hands.",
      source: EXRX_SQUAT,
      check: (s) => {
        const d = len(sub(barAt(s), upperBack(s)));
        return d > 4 ? `bar ${f1(d)} from the upper back` : undefined;
      },
    },
    {
      says: "Keep the bar over the middle of your foot the whole way down and up.",
      source: STRONGLIFTS_SQUAT,
      check: (s) => {
        const off = barAt(s)[2] - midFoot(s)[2];
        return Math.abs(off) > 6 ? `bar ${f1(off)} in front of mid-foot` : undefined;
      },
    },
    {
      says: "Point your knees the same way as your toes.",
      source: EXRX_SQUAT,
      check: (s, t) => {
        if (t < 0.3) return undefined; // standing tall, the thigh points nowhere in particular
        const l = s.legs[0]!;
        const a = deg(flat(sub(l.mid, l.root)), flat(sub(l.tip, l.heel!)));
        return a > 15 ? `knee ${f1(a)}° off the toes` : undefined;
      },
    },
    {
      says: "Squat until your thighs are just past parallel to the floor.",
      source: EXRX_SQUAT,
      check: (s, t) => {
        const l = s.legs[0]!;
        return t === 1 && l.root[1] > l.mid[1] ? "hips above the knees at the bottom" : undefined;
      },
    },
  ],
};

// --- Barbell row ------------------------------------------------------------------------------

const ROW_LEAN = 62;
// Feet under the hips, knees soft, hips back.
const ROW_LEGS = { ankle: [12, BODY.ankle, 0] as V, pole: [0.15, 0, 1] as V };
const ROW_HIP: V = [0, 88, -14];
/** In the torso's frame: `down` straight below the left shoulder (a hand hanging there). */
function belowShoulder(lean: number, down: number): V {
  const v = rot([0, -down, 0], [1, 0, 0], -lean);
  return [BODY.shoulderSpan + 4, BODY.torso - BODY.shoulderDrop + v[1], v[2]];
}

const barbellRow: Demo = {
  start: {
    torso: ROW_LEAN,
    head: -40,
    hip: ROW_HIP,
    arms: { hand: belowShoulder(ROW_LEAN, 61), pole: [0.4, 0, -1] },
    legs: ROW_LEGS,
  },
  end: {
    torso: ROW_LEAN,
    head: -40,
    hip: ROW_HIP,
    arms: { hand: [24, 24, 13], pole: [0.5, -0.3, -1] },
    legs: ROW_LEGS,
  },
  prop: "barbell",
  palm: [
    [0, 0, -1],
    [0, -0.7, -1],
  ],
  cues: [
    {
      says: "Bend your knees and lean forward toward level, keeping your back straight.",
      source: EXRX_ROW,
      check: (s) => {
        const lean = deg(s.axes.y, [0, 1, 0]);
        return lean < 45 ? `torso only ${f1(lean)}° from upright` : undefined;
      },
    },
    {
      says: "Start with your arms straight, hanging from your shoulders.",
      source: EXRX_ROW,
      check: (s, t) => {
        const bend = elbowBend(s);
        return t === 0 && bend > 15 ? `elbow bent ${f1(bend)}° at the start` : undefined;
      },
    },
    {
      says: "Pull the bar to your upper waist.",
      source: EXRX_ROW,
      check: (s, t) => {
        if (t !== 1) return undefined;
        const d = len(sub(barAt(s), onTorso(s, 0.45, 11)));
        return d > 6 ? `bar ${f1(d)} from the upper waist at the top` : undefined;
      },
    },
  ],
};

// --- Lateral raise ----------------------------------------------------------------------------

const STAND = { flex: 0, abd: 4, knee: 0, ankle: 0 };
const lateralRaise: Demo = {
  start: { torso: 4, head: -4, arms: { abd: 12, flex: 6, turn: 0, elbow: 12 }, legs: STAND },
  end: { torso: 4, head: -4, arms: { abd: 86, flex: 14, turn: -70, elbow: 16 }, legs: STAND },
  prop: "dumbbells",
  palm: [
    [-1, 0, 0],
    [0, -1, 0],
  ],
  cues: [
    {
      says: "Keep your elbows soft (slightly bent), rising together with your upper arms.",
      source: UNMC_RAISE,
      check: (s) => {
        const bend = elbowBend(s);
        return bend < 5 || bend > 30 ? `elbow bent ${f1(bend)}°` : undefined;
      },
    },
    {
      says: "Raise your arms out to the sides until your elbows and wrists reach shoulder height, palms facing the floor.",
      source: LIFE_RAISE,
      check: (s, t) => {
        if (t !== 1) return undefined;
        const a = s.arms[0]!;
        const e = a.mid[1] - a.root[1];
        const w = a.end[1] - a.root[1];
        if (Math.abs(e) > 5) return `elbow ${f1(e)} from shoulder height at the top`;
        if (Math.abs(w) > 6) return `wrist ${f1(w)} from shoulder height at the top`;
        return undefined;
      },
    },
  ],
};

export const DEMOS: Record<string, Demo> = {
  "Back Squat": backSquat,
  "Barbell Row": barbellRow,
  "Lateral Raise": lateralRaise,
};
