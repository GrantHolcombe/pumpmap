// Pose data for the exercise demos (lib/mannequin.ts draws them, on lib/pose3d.ts's skeleton),
// keyed by catalog exercise name as in backend/catalog/exercises.csv. Exercises without an
// entry show their steps only.
//
// Each demo lists the coaching cues its poses follow, with a source, and every cue that a
// skeleton can show is a check: demos.test.ts runs it on every frame of the rep. Every demo is
// still looked at on the contact sheet (`npm run poses:sheet`) before it ships.
import { BODY, add, dot, len, lerpV, mix, mul, norm, rot, sub, type LegPlant, type Pose, type Skeleton, type V } from "./pose3d.ts";

export type Prop =
  | "barbell-back" // a barbell across the upper back, in both hands
  | "barbell" // a barbell in both hands
  | "dumbbells" // one in each hand
  | "trap-bar" // a hexagonal bar around the body, a handle at each side
  | "kettlebell-swing" // one kettlebell by its handle in both hands, the bell along the arms
  | "goblet-dumbbell" // one dumbbell held upright at the chest, both hands under its top plate
  | "kettlebell" // one kettlebell held by its horns at the chest
  | "none"; // nothing in the hands

/** Equipment that stays put through the rep, in the floor frame the cue checks see (the left
 * ankle stands at x 0, z 0; X the figure's left, Z forward; y 0 the floor, even when the
 * figure is raised). */
export type Gear =
  | { kind: "bench"; top: V; size?: [number, number] } // the middle of a bench's top; width (x) and depth (z), default 28 × 40
  | { kind: "block"; at: V; size: V; tilt?: number } // a pad or plate: its middle, size, and how far its top tips forward (degrees)
  | { kind: "cable"; pulley: V } // a cable column behind a pulley; the cable runs to a rope in the hands
  | { kind: "wall"; z: number } // a wall behind the figure, its face at z
  | { kind: "smith" }; // a Smith machine's rails at the bar's ends: the bar rides up and down them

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
  /** Poses on the way from start to end, evenly spaced, for reps that don't move in a
   * straight blend (a deadlift straightens the knees before the hips come through). Every
   * keyframe places arms and legs the same way. */
  via?: Pose[];
  end: Pose;
  prop: Prop;
  gear?: Gear[];
  /** How far above the floor the figure is, on a machine (its feet on a footplate). */
  raise?: number;
  /** Which way the left palm faces at the start and end, in the figure's frame (X its left,
   * Y up, Z forward); the right hand mirrors it. Fingers close around the bar or handle. */
  palm: [V, V];
  cues: Cue[];
}

/** The demo's pose at t (0 start, 1 end), through its in-between keyframes. */
export function poseAt(demo: Demo, t: number): Pose {
  const keys = [demo.start, ...(demo.via ?? []), demo.end];
  const n = keys.length - 1;
  const i = Math.min(n - 1, Math.max(0, Math.floor(t * n)));
  return mix(keys[i]!, keys[i + 1]!, t * n - i);
}

/** Every keyframe of a demo, start to end. */
export const keyframes = (demo: Demo): Pose[] => [demo.start, ...(demo.via ?? []), demo.end];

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
/** How far the knee bends: 0 straight. */
const kneeBend = (s: Skeleton) => {
  const l = s.legs[0]!;
  return deg(sub(l.mid, l.root), sub(l.end, l.mid));
};
/** How far the torso leans from upright. */
const leanOf = (s: Skeleton) => deg(s.axes.y, [0, 1, 0]);
/** How far the bar is in front of the leg's centre line, at the bar's height. */
const barToLeg = (s: Skeleton) => {
  const bar = barAt(s);
  const l = s.legs[0]!;
  const [lo, hi] = bar[1] < l.mid[1] ? [l.end, l.mid] : [l.mid, l.root];
  return bar[2] - lerpV(lo, hi, (bar[1] - lo[1]) / (hi[1] - lo[1]))[2];
};

// --- Straight-arm pulls -----------------------------------------------------------------------

/** Shoulder to grip with straight arms, a little short of full reach so the elbow stays soft. */
const HANG = 61.15;
/** A keyframe with straight arms hanging to a grip at `grip` (the left hand, floor frame) and the
 * shoulders `ahead` in front of it. Give hipY to set the hip's height (the grip's height
 * follows), or leave it out to keep the grip's height (the hip's follows). */
function hang(o: { lean: number; head: number; grip: V; ahead: number; hipY?: number; legs: LegPlant }): Pose {
  const r = (o.lean * Math.PI) / 180;
  const up = BODY.torso - BODY.shoulderDrop;
  const dx = o.grip[0] - BODY.shoulderSpan;
  const down = Math.sqrt(HANG * HANG - o.ahead * o.ahead - dx * dx);
  const hipY = o.hipY ?? o.grip[1] + down - up * Math.cos(r);
  const grip: V = [o.grip[0], hipY + up * Math.cos(r) - down, o.grip[2]];
  const hip: V = [0, hipY, o.grip[2] + o.ahead - up * Math.sin(r)];
  return {
    torso: o.lean,
    head: o.head,
    hip,
    arms: { hand: rot(sub(grip, hip), [1, 0, 0], -o.lean), pole: [0.3, 0, -1] },
    legs: o.legs,
  };
}

// --- Sources ----------------------------------------------------------------------------------

const STRONGLIFTS_SQUAT = "StrongLifts, How to Squat with Proper Form: https://stronglifts.com/squat/";
const EXRX_SQUAT = "ExRx, Barbell Squat: https://exrx.net/WeightExercises/Quadriceps/BBSquat";
const EXRX_ROW = "ExRx, Barbell Bent-over Row: https://exrx.net/WeightExercises/BackGeneral/BBBentOverRow";
const UNMC_RAISE =
  "UNMC Center for Healthy Living, Dumbbell Lateral Raise: https://www.unmc.edu/cfhl/_documents/dumbbell_lateral_raise_transcript.txt";
const LIFE_RAISE =
  "Experience Life, Break It Down: The Lateral Raise: https://experiencelife.lifetime.life/article/break-it-down-the-lateral-raise/";

const STRONGLIFTS_DEADLIFT = "StrongLifts, How to Deadlift with Proper Form: https://stronglifts.com/deadlift/";
const BARBELL_LOGIC_SUMO = "Barbell Logic, How to Sumo Deadlift: https://barbell-logic.com/how-to-sumo-deadlift/";
const ACE_RDL =
  "ACE, Technique Series: Romanian Deadlift: https://www.acefitness.org/continuing-education/prosource/january-2016/5767/ace-technique-series-romanian-deadlift/";
const ACE_RDL_LIBRARY = "ACE Exercise Library, Romanian Deadlift: https://www.acefitness.org/resources/everyone/exercise-library/317/romanian-deadlift/";
const NASM_DB_RDL = "NASM, Dumbbell Romanian Deadlift: https://www.nasm.org/resource-center/exercise-library/dumbbell-romanian-deadlift";
const NASM_GOOD_MORNING = "NASM, Good Mornings: https://www.nasm.org/resource-center/exercise-library/good-mornings";
const CROSSFIT_FRONT_SQUAT = "CrossFit, The Front Squat: https://www.crossfit.com/essentials/the-front-squat";
const ACE_GOBLET = "ACE Exercise Library, Goblet Squat: https://www.acefitness.org/resources/everyone/exercise-library/362/goblet-squat/";
const NASM_GOBLET = "NASM, Goblet Squat: https://www.nasm.org/resource-center/exercise-library/goblet-squat";
const ACE_LUNGE = "ACE Exercise Library, Forward Lunge: https://www.acefitness.org/resources/everyone/exercise-library/8/forward-lunge/";
const LIFE_LUNGE = "Experience Life, Break It Down: The Lunge: https://experiencelife.lifetime.life/article/break-it-down-the-lunge/";
const ACE_SPLIT_SQUAT =
  "ACE Exercise Library, Bulgarian Split Squat: https://www.acefitness.org/resources/everyone/exercise-library/366/bulgarian-split-squat/";
const NASM_SPLIT_SQUAT = "NASM, Bulgarian Split Squat: https://www.nasm.org/resource-center/exercise-library/bulgarian-split-squat";
const FITNESSVOLT_SMITH = "FitnessVolt, Smith Machine Squat: https://fitnessvolt.com/smith-machine-squat/";
const SUSSEX_TRAP_BAR = "Sussex Sport, Trap Bar Deadlift: https://www.sussex.ac.uk/sport/documents/trap-bar-deadlift.pdf";
const HERTS_HIP_THRUST = "Performance Herts, Exercise of the Month: Hip Thrust: https://performanceherts.co.uk/news-exercise-of-the-month-hip-thrust-1229";
const LIFE_SWING = "Experience Life, Break It Down: The Kettlebell Swing: https://experiencelife.lifetime.life/article/break-it-down-the-kettlebell-swing/";
const STRENGTHLOG_PULL_THROUGH = "StrengthLog, Cable Pull-Through: https://www.strengthlog.com/cable-pull-through/";
const UNMC_BACK_EXTENSION = "UNMC Center for Healthy Living, Back Extensions: https://www.unmc.edu/cfhl/_documents/back_extensions_transcript.txt";
const FITNESSVOLT_BACK_EXTENSION = "FitnessVolt, 45-Degree Hyperextension: https://fitnessvolt.com/45-degree-hyperextension/";
const NASM_WALL_SIT = "NASM, Wall Sits: https://www.nasm.org/resource-center/blog/training/wall-sits";
const LIFE_GOOD_MORNING =
  "Experience Life, Break It Down: The Barbell Good Morning: https://experiencelife.lifetime.life/article/break-it-down-the-barbell-good-morning/";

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

// --- Deadlift ---------------------------------------------------------------------------------

// Heels about hip-width, knees out over the toes; the bar over mid-foot, against the shins.
const DEADLIFT_LEGS: LegPlant = { ankle: [12, BODY.ankle, 0], pole: [0.35, 0, 1] };
const DEADLIFT_BAR = 10; // in front of the ankle: over mid-foot
const deadliftGrip = (y: number): V => [24, y, DEADLIFT_BAR];

// The bar rises in a straight line: the knees straighten with the back angle held until the
// bar passes them, then the hips come through.
const deadlift: Demo = {
  start: hang({ lean: 60, head: -10, grip: deadliftGrip(22), ahead: 3, legs: DEADLIFT_LEGS }),
  via: [
    hang({ lean: 57, head: -10, grip: deadliftGrip(48), ahead: 3, legs: DEADLIFT_LEGS }),
    hang({ lean: 36, head: -6, grip: deadliftGrip(0), ahead: 0, hipY: 89, legs: DEADLIFT_LEGS }),
    hang({ lean: 18, head: -4, grip: deadliftGrip(0), ahead: -5, hipY: 90.3, legs: DEADLIFT_LEGS }),
  ],
  end: hang({ lean: 2, head: 0, grip: deadliftGrip(0), ahead: -9, hipY: 91.3, legs: DEADLIFT_LEGS }),
  prop: "barbell",
  palm: [
    [0, 0, -1],
    [0, 0, -1],
  ],
  cues: [
    {
      says: "Keep the bar over the middle of your feet, rising in a straight line.",
      source: STRONGLIFTS_DEADLIFT,
      check: (s) => {
        const off = barAt(s)[2] - midFoot(s)[2];
        return Math.abs(off) > 6 ? `bar ${f1(off)} in front of mid-foot` : undefined;
      },
    },
    {
      says: "Set up with your shoulders over the bar and your shins against it.",
      source: STRONGLIFTS_DEADLIFT,
      check: (s, t) => {
        if (t !== 0) return undefined;
        const ahead = s.arms[0]!.root[2] - barAt(s)[2];
        if (ahead < 0 || ahead > 8) return `shoulders ${f1(ahead)} in front of the bar`;
        const gap = barToLeg(s);
        return gap > 8 ? `bar ${f1(gap)} in front of the shin` : undefined;
      },
    },
    {
      says: "Keep your arms straight and vertical from the front, never bent.",
      source: STRONGLIFTS_DEADLIFT,
      check: (s) => {
        const bend = elbowBend(s);
        if (bend > 15) return `elbow bent ${f1(bend)}°`;
        const a = s.arms[0]!;
        const out = a.tip[0] - a.root[0];
        return Math.abs(out) > 8 ? `hand ${f1(out)} out from the shoulder` : undefined;
      },
    },
    {
      says: "Keep your back angle the same until the bar passes your knees.",
      source: STRONGLIFTS_DEADLIFT,
      check: (s) => {
        const lean = leanOf(s);
        return barAt(s)[1] < s.legs[0]!.mid[1] && lean < 54 ? `torso ${f1(lean)}° from upright below the knees` : undefined;
      },
    },
    {
      says: "Lock your hips and knees at the top, without leaning back.",
      source: STRONGLIFTS_DEADLIFT,
      check: (s, t) => {
        if (t !== 1) return undefined;
        if (s.axes.y[2] < 0) return "leaning back at the top";
        const knee = kneeBend(s);
        return knee > 10 ? `knee bent ${f1(knee)}° at the top` : undefined;
      },
    },
    { says: "Look at a point on the floor in front of you.", source: STRONGLIFTS_DEADLIFT },
  ],
};

// --- Sumo deadlift ----------------------------------------------------------------------------

// A wide stance, toes out past 45°, knees pushed out over the toes; the bar close to the shins.
const SUMO_LEGS: LegPlant = { ankle: [32, BODY.ankle, 0], pole: [0.8, 0, 0.6], toeOut: 48 };
const sumoGrip = (y: number, z = 6): V => [17, y, z];

const sumoDeadlift: Demo = {
  start: hang({ lean: 46, head: -16, grip: sumoGrip(22), ahead: 3, legs: SUMO_LEGS }),
  via: [hang({ lean: 40, head: -12, grip: sumoGrip(46, 9), ahead: 2, legs: SUMO_LEGS })],
  end: hang({ lean: 2, head: 0, grip: sumoGrip(0, 9), ahead: -9, hipY: 88, legs: SUMO_LEGS }),
  prop: "barbell",
  palm: [
    [0, 0, -1],
    [0, 0, -1],
  ],
  cues: [
    {
      says: "Take a wide stance, toes turned out past 45°, knees pushed out the way your toes point.",
      source: BARBELL_LOGIC_SUMO,
      check: (s, t) => {
        if (t > 0.5) return undefined; // standing tall, the thigh points nowhere in particular
        const l = s.legs[0]!;
        const a = deg(flat(sub(l.mid, l.root)), flat(sub(l.tip, l.heel!)));
        return a > 15 ? `knee ${f1(a)}° off the toes` : undefined;
      },
    },
    {
      says: "At the bottom, your shins are vertical (seen from the side).",
      source: BARBELL_LOGIC_SUMO,
      check: (s, t) => {
        if (t !== 0) return undefined;
        const shin = sub(s.legs[0]!.mid, s.legs[0]!.end);
        const a = deg([0, shin[1], shin[2]], [0, 1, 0]);
        return a > 10 ? `shin ${f1(a)}° from vertical, from the side` : undefined;
      },
    },
    {
      says: "Grip narrow, inside your legs, arms hanging straight like ropes.",
      source: BARBELL_LOGIC_SUMO,
      check: (s) => {
        const bend = elbowBend(s);
        if (bend > 15) return `elbow bent ${f1(bend)}°`;
        const a = s.arms[0]!;
        const knee = s.legs[0]!.mid;
        return a.tip[0] - s.hip[0] > knee[0] - s.hip[0] ? "hands outside the knees" : undefined;
      },
    },
    {
      says: "Start with your shoulders slightly in front of the bar, back flat but not upright.",
      source: BARBELL_LOGIC_SUMO,
      check: (s, t) => {
        if (t !== 0) return undefined;
        const ahead = s.arms[0]!.root[2] - barAt(s)[2];
        if (ahead < 0 || ahead > 8) return `shoulders ${f1(ahead)} in front of the bar`;
        const lean = leanOf(s);
        return lean < 25 ? `torso only ${f1(lean)}° from upright` : undefined;
      },
    },
    {
      says: "Drag the bar up your legs, close the whole way.",
      source: BARBELL_LOGIC_SUMO,
      check: (s) => {
        const off = barAt(s)[2] - midFoot(s)[2];
        return Math.abs(off) > 6 ? `bar ${f1(off)} in front of mid-foot` : undefined;
      },
    },
    {
      says: "Finish tall with a proud chest.",
      source: BARBELL_LOGIC_SUMO,
      check: (s, t) => {
        if (t !== 1) return undefined;
        const lean = leanOf(s);
        return lean > 5 ? `torso ${f1(lean)}° from upright at the top` : undefined;
      },
    },
  ],
};

// --- Romanian deadlift ------------------------------------------------------------------------

// Feet hip-width, a slight bend in the knees held the whole way.
const RDL_LEGS: LegPlant = { ankle: [12, BODY.ankle, 0], pole: [0.15, 0, 1] };

const slightKnees = (s: Skeleton) => {
  const knee = kneeBend(s);
  return knee < 5 || knee > 30 ? `knee bent ${f1(knee)}°` : undefined;
};

const romanianDeadlift: Demo = {
  start: hang({ lean: 4, head: -4, grip: [22, 0, 10], ahead: -8, hipY: 90.5, legs: RDL_LEGS }),
  via: [hang({ lean: 32, head: -10, grip: [22, 0, 7], ahead: 0, hipY: 88, legs: RDL_LEGS })],
  end: hang({ lean: 58, head: -14, grip: [22, 46, 6], ahead: 3, legs: RDL_LEGS }),
  prop: "barbell",
  palm: [
    [0, 0, -1],
    [0, 0, -1],
  ],
  cues: [
    {
      says: "Hold the bar overhand, hands about shoulder-width, resting on the front of your thighs.",
      source: ACE_RDL,
      check: (s, t) => {
        if (t !== 0) return undefined;
        const gap = barToLeg(s);
        return gap > 13 ? `bar ${f1(gap)} in front of the thigh` : undefined;
      },
    },
    { says: "Keep a slight bend in both knees and a straight back.", source: ACE_RDL_LIBRARY, check: slightKnees },
    {
      says: "Push your hips back and slide the bar down your legs, keeping it against them.",
      source: ACE_RDL,
      check: (s) => {
        const gap = barToLeg(s);
        return gap > 14 ? `bar ${f1(gap)} in front of the leg` : undefined;
      },
    },
    {
      says: "Lower until you feel the backs of your thighs, about knee height.",
      source: ACE_RDL,
      check: (s, t) => {
        if (t !== 1) return undefined;
        const d = barAt(s)[1] - s.legs[0]!.mid[1];
        return Math.abs(d) > 10 ? `bar ${f1(d)} from knee height at the bottom` : undefined;
      },
    },
    { says: "Tuck your chin and look at the floor.", source: ACE_RDL },
  ],
};

// --- Dumbbell Romanian deadlift ---------------------------------------------------------------

const dumbbellRomanianDeadlift: Demo = {
  start: hang({ lean: 4, head: -4, grip: [22, 0, 3], ahead: 0, hipY: 90.5, legs: RDL_LEGS }),
  via: [hang({ lean: 38, head: -10, grip: [22, 0, 7], ahead: 0, hipY: 87.5, legs: RDL_LEGS })],
  end: hang({ lean: 70, head: -16, grip: [22, 0, 9], ahead: 0, hipY: 82, legs: RDL_LEGS }),
  prop: "dumbbells",
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    {
      says: "Hold a dumbbell in each hand, arms straight at your sides, palms facing in.",
      source: NASM_DB_RDL,
      check: (s) => {
        const bend = elbowBend(s);
        if (bend > 15) return `elbow bent ${f1(bend)}°`;
        const a = s.arms[0]!;
        const fwd = a.tip[2] - a.root[2];
        return Math.abs(fwd) > 6 ? `hands ${f1(fwd)} in front of the shoulders` : undefined;
      },
    },
    { says: "Keep your knees slightly bent and push your hips back.", source: NASM_DB_RDL, check: slightKnees },
    {
      says: "Lower until you feel the stretch in your hamstrings, about mid-shin or a little above.",
      source: NASM_DB_RDL,
      check: (s, t) => {
        if (t !== 1) return undefined;
        const l = s.legs[0]!;
        const y = s.arms[0]!.tip[1];
        const midShin = (l.end[1] + l.mid[1]) / 2;
        return y < midShin - 3 || y > l.mid[1] ? `hands at ${f1(y)}, mid-shin ${f1(midShin)}` : undefined;
      },
    },
    {
      says: "Stop just short of locking your hips at the top.",
      source: NASM_DB_RDL,
      check: (s, t) => {
        if (t !== 0) return undefined;
        const lean = leanOf(s);
        return lean < 2 || lean > 12 ? `torso ${f1(lean)}° from upright at the top` : undefined;
      },
    },
  ],
};

// --- Good morning -----------------------------------------------------------------------------

const GOOD_MORNING_LEGS: LegPlant = { ankle: [12, BODY.ankle, 0], pole: [0.15, 0, 1] };
// Hands on the bar a little wider than the shoulders.
const GOOD_MORNING_GRIP = { hand: [40, 47, -9] as V, pole: [0.3, -1, -0.7] as V };

const goodMorning: Demo = {
  start: { torso: 4, head: -4, hip: [0, 90.5, 1], arms: GOOD_MORNING_GRIP, legs: GOOD_MORNING_LEGS },
  end: { torso: 80, head: -30, hip: [0, 87, -22], arms: GOOD_MORNING_GRIP, legs: GOOD_MORNING_LEGS },
  prop: "barbell-back",
  palm: [
    [0, 0.3, 1],
    [0, 0.3, 1],
  ],
  cues: [
    {
      says: "Rest the bar on your upper traps, just below the back of your neck.",
      source: LIFE_GOOD_MORNING,
      check: (s) => {
        const d = len(sub(barAt(s), upperBack(s)));
        return d > 4 ? `bar ${f1(d)} from the upper back` : undefined;
      },
    },
    {
      says: "Stand with your feet hip-width apart, knees only slightly bent.",
      source: NASM_GOOD_MORNING,
      check: (s) => {
        const knee = kneeBend(s);
        return knee > 30 ? `knee bent ${f1(knee)}°` : undefined;
      },
    },
    {
      says: "Without rounding your back, hinge your hips back until your torso is nearly parallel to the floor.",
      source: LIFE_GOOD_MORNING,
      check: (s, t) => {
        if (t !== 1) return undefined;
        const lean = leanOf(s);
        return lean < 70 ? `torso only ${f1(lean)}° from upright at the bottom` : undefined;
      },
    },
    { says: "Keep your neck neutral and your gaze forward.", source: LIFE_GOOD_MORNING },
  ],
};

// --- Squats and lunges: shared checks ---------------------------------------------------------

/** The knee points the way the toes do (from above), once the leg is bent. */
const kneeOverToes = (leg: number) => (s: Skeleton, t: number) => {
  if (t < 0.3) return undefined; // standing tall, the thigh points nowhere in particular
  const l = s.legs[leg]!;
  const a = deg(flat(sub(l.mid, l.root)), flat(sub(l.tip, l.heel!)));
  return a > 15 ? `knee ${f1(a)}° off the toes` : undefined;
};
/** At the bottom, the hip is below the top of the knee. */
const hipBelowKnee = (s: Skeleton, t: number) => {
  const l = s.legs[0]!;
  return t === 1 && l.root[1] > l.mid[1] ? "hips above the knees at the bottom" : undefined;
};
const kneeBendOf = (s: Skeleton, i: number) => {
  const l = s.legs[i]!;
  return deg(sub(l.mid, l.root), sub(l.end, l.mid));
};
const upright = (max: number) => (s: Skeleton) => {
  const lean = leanOf(s);
  return lean > max ? `torso ${f1(lean)}° from upright` : undefined;
};

// --- Front squat ------------------------------------------------------------------------------

/** Where a front squat's bar rests: across the front of the shoulders, at the throat. */
const frontRack = (s: Skeleton) => onTorso(s, 0.95, 9);
// Hands just outside the shoulders, at the bar; elbows driven forward and up.
const FRONT_RACK = { hand: [24, 47.5, 9] as V, pole: [0.15, 0.8, 1] as V };
const FRONT_STANCE: LegPlant = { ankle: [17, BODY.ankle, 0], pole: [0.24, 0, 0.97] };

const frontSquat: Demo = {
  start: { torso: 4, head: -4, hip: [0, 89, 1], arms: FRONT_RACK, legs: FRONT_STANCE },
  end: { torso: 24, head: -16, hip: [0, 39, -15], arms: FRONT_RACK, legs: FRONT_STANCE },
  prop: "barbell",
  palm: [
    [0, 1, 0.3],
    [0, 1, 0.3],
  ],
  cues: [
    {
      says: "Rest the bar across the front of your shoulders, close to your throat.",
      source: CROSSFIT_FRONT_SQUAT,
      check: (s) => {
        const d = len(sub(barAt(s), frontRack(s)));
        return d > 4 ? `bar ${f1(d)} from the front of the shoulders` : undefined;
      },
    },
    {
      says: "Keep your elbows forward and up the whole way, so the bar stays on your shoulders.",
      source: CROSSFIT_FRONT_SQUAT,
      check: (s) => {
        const a = s.arms[0]!;
        const up = a.mid[1] - a.root[1];
        return up < -12 ? `elbow ${f1(-up)} below the shoulder` : undefined;
      },
    },
    { says: "Keep your chest up and your torso upright.", source: CROSSFIT_FRONT_SQUAT, check: upright(30) },
    { says: "Push your knees out the same way as your toes.", source: CROSSFIT_FRONT_SQUAT, check: kneeOverToes(0) },
    { says: "Squat until the crease of your hips is below the top of your knees.", source: CROSSFIT_FRONT_SQUAT, check: hipBelowKnee },
  ],
};

// --- Goblet squats ----------------------------------------------------------------------------

const GOBLET_STANCE: LegPlant = { ankle: [20, BODY.ankle, 0], pole: [0.35, 0, 0.94], toeOut: 15 };
// Both hands under the dumbbell's top plate, at the chest, elbows down by the ribs.
const GOBLET_HOLD = { hand: [5, 35, 20] as V, pole: [0.2, -1, 0] as V };
const elbowsByRibs = (s: Skeleton) => {
  const a = s.arms[0]!;
  const out = Math.abs(a.mid[0] - s.hip[0]);
  return out > 24 ? `elbow ${f1(out)} out from the middle` : undefined;
};

const gobletSquat: Demo = {
  start: { torso: 4, head: -4, hip: [0, 89, 1], arms: GOBLET_HOLD, legs: GOBLET_STANCE },
  end: { torso: 26, head: -18, hip: [0, 38, -14], arms: GOBLET_HOLD, legs: GOBLET_STANCE },
  prop: "goblet-dumbbell",
  palm: [
    [-0.6, 0.8, 0],
    [-0.6, 0.8, 0],
  ],
  cues: [
    { says: "Hold one dumbbell upright in front of your chest.", source: ACE_GOBLET },
    { says: "Keep your elbows close to your ribs and your back straight.", source: ACE_GOBLET, check: elbowsByRibs },
    { says: "Keep your chest up.", source: NASM_GOBLET, check: upright(35) },
    { says: "Point your knees the same way as your toes.", source: NASM_GOBLET, check: kneeOverToes(0) },
    { says: "Lower until your hips are below your knees.", source: ACE_GOBLET, check: hipBelowKnee },
  ],
};

// Held by the horns: the bell hangs below the hands, so they sit further out from the chest.
const KETTLEBELL_HOLD = { hand: [7, 38, 24] as V, pole: [0.2, -1, 0] as V };
const kettlebellGobletSquat: Demo = {
  start: { torso: 4, head: -4, hip: [0, 89, 1], arms: KETTLEBELL_HOLD, legs: GOBLET_STANCE },
  end: { torso: 26, head: -18, hip: [0, 40, -14], arms: KETTLEBELL_HOLD, legs: GOBLET_STANCE },
  prop: "kettlebell",
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Hold the kettlebell at chest height with both hands.", source: NASM_GOBLET },
    { says: "Keep your core braced and your posture upright.", source: NASM_GOBLET, check: upright(35) },
    { says: "Point your knees the same way as your toes.", source: NASM_GOBLET, check: kneeOverToes(0) },
    {
      says: "Lower until your thighs are about parallel to the floor, or deeper if you can.",
      source: NASM_GOBLET,
      check: (s, t) => {
        const l = s.legs[0]!;
        return t === 1 && l.root[1] > l.mid[1] + 4 ? "thighs above parallel at the bottom" : undefined;
      },
    },
  ],
};

// --- Lunges -----------------------------------------------------------------------------------

// A split stance: the left foot a long step forward, the right back on its toes. The demo
// shows the down-and-up in that stance; stepping out and back isn't drawn.
const LUNGE_FRONT: LegPlant = { ankle: [11, BODY.ankle, 45], pole: [0.1, 0, 1] };
const LUNGE_PITCH = 45;
const LUNGE_BACK: LegPlant = {
  ankle: [11, BODY.ankle + BODY.ball * Math.sin((LUNGE_PITCH * Math.PI) / 180), -40],
  pole: [0.05, 0, 1],
  pitch: LUNGE_PITCH,
};
const lungeCues = (bar: boolean): Cue[] => [
  ...(bar
    ? [
        {
          says: "Rest the bar across the top of your back, hands a little wider than your shoulders.",
          source: ACE_LUNGE,
          check: (s: Skeleton) => {
            const d = len(sub(barAt(s), upperBack(s)));
            return d > 4 ? `bar ${f1(d)} from the upper back` : undefined;
          },
        },
      ]
    : []),
  { says: "Keep your chest proud and your shoulders over your hips.", source: LIFE_LUNGE, check: upright(12) },
  {
    says: "Keep your front knee in line with your middle toe.",
    source: LIFE_LUNGE,
    check: (s, t) => {
      if (t < 0.3) return undefined;
      const l = s.legs[0]!;
      const a = deg(flat(sub(l.mid, l.root)), flat(sub(l.tip, l.heel!)));
      return a > 15 ? `front knee ${f1(a)}° off the toes` : undefined;
    },
  },
  {
    says: "Lower your back knee until it hovers just above the floor.",
    source: bar ? ACE_LUNGE : LIFE_LUNGE,
    check: (s, t) => {
      if (t !== 1) return undefined;
      const y = s.legs[1]!.mid[1];
      return y < 6 || y > 16 ? `back knee ${f1(y)} above the floor at the bottom` : undefined;
    },
  },
  {
    says: "At the bottom, both knees bend about 90°.",
    source: LIFE_LUNGE,
    check: (s, t) => {
      if (t !== 1) return undefined;
      const front = kneeBendOf(s, 0);
      const back = kneeBendOf(s, 1);
      if (front < 75 || front > 110) return `front knee bent ${f1(front)}°`;
      return back < 70 || back > 115 ? `back knee bent ${f1(back)}°` : undefined;
    },
  },
];

const LUNGE_TOP = { torso: 2, head: -2, hip: [0, 78, 3] as V };
const LUNGE_BOTTOM = { torso: 4, head: -4, hip: [0, 51, 1] as V };
const barbellLunge: Demo = {
  start: { ...LUNGE_TOP, arms: SQUAT_GRIP, legs: LUNGE_FRONT, legsR: LUNGE_BACK },
  end: { ...LUNGE_BOTTOM, arms: SQUAT_GRIP, legs: LUNGE_FRONT, legsR: LUNGE_BACK },
  prop: "barbell-back",
  palm: [
    [0, 0.3, 1],
    [0, 0.3, 1],
  ],
  cues: lungeCues(true),
};

// Dumbbells hanging at the sides.
const HANG_AT_SIDES = { abd: 7, flex: 0, turn: 0, elbow: 6 };
const dumbbellLunge: Demo = {
  start: { ...LUNGE_TOP, arms: HANG_AT_SIDES, legs: LUNGE_FRONT, legsR: LUNGE_BACK },
  end: { ...LUNGE_BOTTOM, arms: HANG_AT_SIDES, legs: LUNGE_FRONT, legsR: LUNGE_BACK },
  prop: "dumbbells",
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: lungeCues(false),
};

// --- Bulgarian split squat --------------------------------------------------------------------

const SPLIT_BENCH = 45; // about knee height
const SPLIT_FRONT: LegPlant = { ankle: [11, BODY.ankle, 35], pole: [0.1, 0, 1] };
// The top of the back foot on the bench, toes pointing back.
const SPLIT_BACK: LegPlant = { ankle: [11, SPLIT_BENCH + 7, -60], pole: [0.05, -0.3, 1], pitch: 165 };

const bulgarianSplitSquat: Demo = {
  start: { torso: 4, head: -4, hip: [0, 84, 4], arms: HANG_AT_SIDES, legs: SPLIT_FRONT, legsR: SPLIT_BACK },
  end: { torso: 10, head: -8, hip: [0, 50, -5], arms: HANG_AT_SIDES, legs: SPLIT_FRONT, legsR: SPLIT_BACK },
  prop: "dumbbells",
  gear: [{ kind: "bench", top: [-22, SPLIT_BENCH, -103] }],
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Rest your back foot behind you on a bench about knee height.", source: ACE_SPLIT_SQUAT },
    { says: "Keep your chest upright and your weight over your front leg.", source: NASM_SPLIT_SQUAT, check: upright(20) },
    {
      says: "Don't let your front knee cave in.",
      source: NASM_SPLIT_SQUAT,
      check: (s) => {
        const l = s.legs[0]!;
        const inward = l.end[0] - l.mid[0];
        return inward > 4 ? `front knee ${f1(inward)} inside the ankle` : undefined;
      },
    },
    {
      says: "Lower until your front thigh is about parallel to the floor.",
      source: NASM_SPLIT_SQUAT,
      check: (s, t) => {
        if (t !== 1) return undefined;
        const l = s.legs[0]!;
        const a = (Math.asin((l.root[1] - l.mid[1]) / BODY.thigh) * 180) / Math.PI;
        return Math.abs(a) > 12 ? `front thigh ${f1(a)}° from level` : undefined;
      },
    },
  ],
};

// --- Smith machine squat ----------------------------------------------------------------------

// Feet a few inches further forward than for a back squat: the bar only goes straight up and down.
const SMITH_STANCE: LegPlant = { ankle: [17, BODY.ankle, 0], pole: [0.26, 0, 0.97] };
const smithMachineSquat: Demo = {
  start: { torso: 4, head: -4, hip: [0, 89, -2], arms: SQUAT_GRIP, legs: SMITH_STANCE },
  end: { torso: 22, head: -14, hip: [0, 50, -18], arms: SQUAT_GRIP, legs: SMITH_STANCE },
  prop: "barbell-back",
  gear: [{ kind: "smith" }],
  palm: [
    [0, 0.3, 1],
    [0, 0.3, 1],
  ],
  cues: [
    {
      says: "Rest the bar across your upper back.",
      source: FITNESSVOLT_SMITH,
      check: (s) => {
        const d = len(sub(barAt(s), upperBack(s)));
        return d > 4 ? `bar ${f1(d)} from the upper back` : undefined;
      },
    },
    {
      says: "Set your feet a few inches in front of your body, about shoulder width.",
      source: FITNESSVOLT_SMITH,
      check: (s) => {
        const ahead = midFoot(s)[2] - barAt(s)[2];
        return ahead < 5 || ahead > 22 ? `mid-foot ${f1(ahead)} in front of the bar` : undefined;
      },
    },
    { says: "Keep your torso upright and look straight ahead.", source: FITNESSVOLT_SMITH, check: upright(30) },
    {
      says: "Squat until your knees bend to about 90° or a little more.",
      source: FITNESSVOLT_SMITH,
      check: (s, t) => {
        if (t !== 1) return undefined;
        const k = kneeBendOf(s, 0);
        return k < 85 || k > 115 ? `knee bent ${f1(k)}° at the bottom` : undefined;
      },
    },
  ],
};

// --- Wall sit ---------------------------------------------------------------------------------

/** The wall's face, behind the figure (floor frame: the left ankle at z 0). */
const WALL_Z = -54;
const WALL_LEGS: LegPlant = { ankle: [14, BODY.ankle, 0], pole: [0.15, 0, 1] };
const wallSit: Demo = {
  start: { torso: 0, head: 0, hip: [0, 78, -42], arms: HANG_AT_SIDES, legs: WALL_LEGS },
  end: { torso: 0, head: 0, hip: [0, 50, -42], arms: HANG_AT_SIDES, legs: WALL_LEGS },
  prop: "none",
  gear: [{ kind: "wall", z: WALL_Z }],
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    {
      says: "Keep your back flat against the wall.",
      source: NASM_WALL_SIT,
      check: (s) => {
        const lean = leanOf(s);
        if (lean > 4) return `torso ${f1(lean)}° off the wall`;
        const gap = s.hip[2] - WALL_Z;
        return gap > 14 ? `hips ${f1(gap)} from the wall` : undefined;
      },
    },
    {
      says: "Walk your feet out about two feet from the wall.",
      source: NASM_WALL_SIT,
      check: (s) => {
        const d = s.legs[0]!.heel![2] - WALL_Z;
        return d < 45 || d > 65 ? `heels ${f1(d)} from the wall` : undefined;
      },
    },
    {
      says: "Slide down until your hips and knees are bent about 90°.",
      source: NASM_WALL_SIT,
      check: (s, t) => {
        if (t !== 1) return undefined;
        const k = kneeBendOf(s, 0);
        return k < 80 || k > 100 ? `knee bent ${f1(k)}° at the bottom` : undefined;
      },
    },
  ],
};

// --- Straight arms swinging around the shoulder ----------------------------------------------

/** A hand placement for a straight arm pointing at a floor-frame point (the left hand; x is
 * kept as given, so both hands can meet in the middle). */
function armToward(lean: number, hip: V, at: V, pole: V): { hand: V; pole: V } {
  const shoulder: V = [BODY.shoulderSpan, BODY.torso - BODY.shoulderDrop, 0];
  const local = rot(sub(at, hip), [1, 0, 0], -lean);
  const d = norm(sub(local, shoulder));
  return { hand: add(shoulder, mul(d, HANG)), pole };
}

// --- Trap bar deadlift ------------------------------------------------------------------------

// Feet about shoulder width, facing forward; the handles at the sides, elbows outside the knees.
const TRAP_LEGS: LegPlant = { ankle: [16, BODY.ankle, 0], pole: [0.2, 0, 1] };
const trapGrip = (y: number): V => [29, y, 7];

const trapBarDeadlift: Demo = {
  start: hang({ lean: 42, head: -12, grip: trapGrip(25), ahead: 0, legs: TRAP_LEGS }),
  via: [hang({ lean: 38, head: -10, grip: trapGrip(48), ahead: 0, legs: TRAP_LEGS })],
  end: hang({ lean: 2, head: 0, grip: trapGrip(0), ahead: 0, hipY: 90.6, legs: TRAP_LEGS }),
  prop: "trap-bar",
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Step inside the bar, feet about shoulder width, facing forward or turned out slightly.", source: SUSSEX_TRAP_BAR },
    {
      says: "Hold the handles with your elbows outside your knees, hips slightly higher than your knees.",
      source: SUSSEX_TRAP_BAR,
      check: (s, t) => {
        if (t !== 0) return undefined;
        const l = s.legs[0]!;
        const a = s.arms[0]!;
        if (a.mid[0] - s.hip[0] < l.mid[0] - s.hip[0]) return "elbow inside the knee";
        const up = l.root[1] - l.mid[1];
        return up < 0 || up > 15 ? `hips ${f1(up)} above the knees` : undefined;
      },
    },
    {
      says: "Keep your back straight and your arms long.",
      source: SUSSEX_TRAP_BAR,
      check: (s) => {
        const bend = elbowBend(s);
        return bend > 15 ? `elbow bent ${f1(bend)}°` : undefined;
      },
    },
    {
      says: "Push up through your heels, keeping your back angle the same until the last part of the lift.",
      source: SUSSEX_TRAP_BAR,
      check: (s) => {
        const lean = leanOf(s);
        return barAt(s)[1] < s.legs[0]!.mid[1] && lean < 34 ? `torso ${f1(lean)}° from upright below the knees` : undefined;
      },
    },
  ],
};

// --- Hip thrust -------------------------------------------------------------------------------

const THRUST_BENCH = 40;
// Where the upper back meets the bench's edge, just below the shoulder blades (floor frame).
const THRUST_EDGE: V = [0, THRUST_BENCH, -80];
/** The point on the back that rests on the bench's edge. */
const shoulderBlades = (s: Skeleton) => onTorso(s, 0.75, -9);
/** The hip for a lean, so the shoulder blades stay on the bench's edge. */
function thrustHip(lean: number): V {
  const p = rot([0, BODY.torso * 0.75, -9], [1, 0, 0], lean);
  return sub(THRUST_EDGE, p);
}
const THRUST_LEGS: LegPlant = { ankle: [16, BODY.ankle, 0], pole: [0.15, 1, 0.4] };
// Hands on the bar across the hips, elbows out.
const THRUST_HANDS = { hand: [26, 3, 14] as V, pole: [1, 0.2, 0.3] as V };

const hipThrust: Demo = {
  start: { torso: -58, head: 30, hip: thrustHip(-58), arms: THRUST_HANDS, legs: THRUST_LEGS },
  end: { torso: -90, head: 30, hip: thrustHip(-90), arms: THRUST_HANDS, legs: THRUST_LEGS },
  prop: "barbell",
  gear: [{ kind: "bench", top: [-BODY.hipSpan - 7, THRUST_BENCH, THRUST_EDGE[2] - 16], size: [110, 32] }],
  palm: [
    [0, 0, -1],
    [0, 0, -1],
  ],
  cues: [
    {
      says: "Rest your back on the bench just below your shoulder blades.",
      source: HERTS_HIP_THRUST,
      check: (s) => {
        const d = len(sub(shoulderBlades(s), add(THRUST_EDGE, [-16, 0, 0])));
        return d > 4 ? `shoulder blades ${f1(d)} from the bench's edge` : undefined;
      },
    },
    { says: "Set your feet about shoulder width and keep your chin tucked.", source: HERTS_HIP_THRUST },
    {
      says: "Drive your hips up until your knees make a 90° angle.",
      source: HERTS_HIP_THRUST,
      check: (s, t) => {
        if (t !== 1) return undefined;
        const k = kneeBendOf(s, 0);
        return k < 80 || k > 100 ? `knee bent ${f1(k)}° at the top` : undefined;
      },
    },
    {
      says: "Keep your ribs down at the top: shoulders, hips and knees in a line, no arch.",
      source: HERTS_HIP_THRUST,
      check: (s, t) => {
        if (t !== 1) return undefined;
        const l = s.legs[0]!;
        const thigh = sub(l.mid, l.root);
        const a = deg(mul(s.axes.y, -1), [0, thigh[1], thigh[2]]); // from the side
        return a > 10 ? `torso ${f1(a)}° off the line of the thighs` : undefined;
      },
    },
  ],
};

// --- Kettlebell swing -------------------------------------------------------------------------

const SWING_LEGS: LegPlant = { ankle: [18, BODY.ankle, 0], pole: [0.25, 0, 1] };
const SWING_HIKE = { lean: 62, hip: [-18, 80, -20] as V };
const SWING_TOP = { lean: 0, hip: [-18, 91, -2] as V };

const kettlebellSwing: Demo = {
  start: {
    torso: SWING_HIKE.lean,
    head: -34,
    hip: [0, SWING_HIKE.hip[1], SWING_HIKE.hip[2]],
    arms: armToward(SWING_HIKE.lean, [0, SWING_HIKE.hip[1], SWING_HIKE.hip[2]], [3, 60, -26], [0, 0, -1]),
    legs: SWING_LEGS,
  },
  end: {
    torso: SWING_TOP.lean,
    head: 0,
    hip: [0, SWING_TOP.hip[1], SWING_TOP.hip[2]],
    arms: armToward(SWING_TOP.lean, [0, SWING_TOP.hip[1], SWING_TOP.hip[2]], [3, 126, 60], [0, 0, -1]),
    legs: SWING_LEGS,
  },
  prop: "kettlebell-swing",
  palm: [
    [-0.3, 0, -1],
    [-0.3, -1, 0],
  ],
  cues: [
    { says: "Stand with your feet about shoulder width.", source: LIFE_SWING },
    {
      says: "Hinge at the hips (don't bend over) and hike the bell back high between your legs, the handle above your knees.",
      source: LIFE_SWING,
      check: (s, t) => {
        if (t !== 0) return undefined;
        const l = s.legs[0]!;
        const bar = barAt(s);
        if (bar[1] < l.mid[1]) return "handle below the knees";
        return bar[2] > l.mid[2] ? "handle in front of the knees" : undefined;
      },
    },
    {
      says: "Keep your arms straight: your hips swing the bell, not your arms.",
      source: LIFE_SWING,
      check: (s) => {
        const bend = elbowBend(s);
        return bend > 15 ? `elbow bent ${f1(bend)}°` : undefined;
      },
    },
    {
      says: "At the top, stand tall with your shoulders, ribs and hips stacked, the bell no higher than your nose.",
      source: LIFE_SWING,
      check: (s, t) => {
        if (t !== 1) return undefined;
        const lean = leanOf(s);
        if (lean > 5) return `torso ${f1(lean)}° from upright at the top`;
        const above = barAt(s)[1] - s.head[1];
        return above > -4 ? "bell above the nose" : undefined;
      },
    },
  ],
};

// --- Cable pull-through -----------------------------------------------------------------------

const PULL_LEGS: LegPlant = { ankle: [16, BODY.ankle, 0], pole: [0.2, 0, 1] };
// The low pulley, a couple of steps behind the heels, between the feet.
const PULLEY: V = [-16, 10, -95];
const PULL_BOTTOM = { lean: 66, hip: [0, 86.5, -22] as V };
const PULL_TOP = { lean: 2, hip: [0, 90, -1] as V };

const cablePullThrough: Demo = {
  start: {
    torso: PULL_TOP.lean,
    head: 0,
    hip: PULL_TOP.hip,
    arms: armToward(PULL_TOP.lean, PULL_TOP.hip, [3, 72, 12], [0, 0, -1]),
    legs: PULL_LEGS,
  },
  end: {
    torso: PULL_BOTTOM.lean,
    head: -30,
    hip: PULL_BOTTOM.hip,
    arms: armToward(PULL_BOTTOM.lean, PULL_BOTTOM.hip, [3, 48, -14], [0, 0, -1]),
    legs: PULL_LEGS,
  },
  prop: "none",
  gear: [{ kind: "cable", pulley: PULLEY }],
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    {
      says: "Face away from the low pulley, the cable between your thighs.",
      source: STRENGTHLOG_PULL_THROUGH,
      check: (s) => {
        const off = Math.abs(barAt(s)[0] - s.hip[0]);
        return off > 6 ? `hands ${f1(off)} off the middle` : undefined;
      },
    },
    {
      says: "Hinge at your hips, back flat, knees soft.",
      source: STRENGTHLOG_PULL_THROUGH,
      check: (s, t) => {
        const knee = kneeBend(s);
        if (knee > 30) return `knee bent ${f1(knee)}°`;
        const lean = leanOf(s);
        return t === 1 && lean < 50 ? `torso only ${f1(lean)}° from upright at the bottom` : undefined;
      },
    },
    {
      says: "Extend your hips again and stand tall.",
      source: STRENGTHLOG_PULL_THROUGH,
      check: (s, t) => {
        if (t !== 0) return undefined;
        const lean = leanOf(s);
        return lean > 5 ? `torso ${f1(lean)}° from upright at the top` : undefined;
      },
    },
  ],
};

// --- Back extension ---------------------------------------------------------------------------

// On a 45° bench: the legs stay on a 45° line, the torso hinges over the hip pad.
const BENCH_LINE = 45;
const BACK_EXT_RAISE = 25;
// Arms crossed over the chest.
const CROSSED = { hand: [-8, 38, 12] as V, pole: [0.6, -0.6, 0.5] as V };
const backExtension: Demo = {
  start: { torso: BENCH_LINE, head: 0, arms: CROSSED, legs: { flex: 0, abd: 3, knee: 0, ankle: 0 } },
  end: { torso: 95, head: 0, arms: CROSSED, legs: { flex: 95 - BENCH_LINE, abd: 3, knee: 0, ankle: 0 } },
  prop: "none",
  raise: BACK_EXT_RAISE,
  gear: [
    // The hip pad, along the front of the thighs just below the hip crease, and the footplate,
    // on a frame: a rail along the floor and a post under each.
    { kind: "block", at: [-9, BACK_EXT_RAISE + 54.4, 65.8], size: [36, 10, 30], tilt: -45 },
    { kind: "block", at: [-9, BACK_EXT_RAISE - 1, -6], size: [36, 4, 30], tilt: 45 },
    { kind: "block", at: [-9, 2, 30], size: [10, 4, 100], tilt: 0 },
    { kind: "block", at: [-9, (BACK_EXT_RAISE + 44) / 2, 72], size: [8, BACK_EXT_RAISE + 44, 8] },
    { kind: "block", at: [-9, (BACK_EXT_RAISE - 3) / 2, -6], size: [8, BACK_EXT_RAISE - 3, 8] },
  ],
  palm: [
    [0, 0, -1],
    [0, 0, -1],
  ],
  cues: [
    { says: "Set the pad right at your hip crease and cross your arms over your chest.", source: UNMC_BACK_EXTENSION },
    { says: "Keep your spine neutral and your eyes on the ground.", source: UNMC_BACK_EXTENSION },
    {
      says: "Lower by bending at the hips until your torso is just below level with the floor.",
      source: FITNESSVOLT_BACK_EXTENSION,
      check: (s, t) => {
        if (t !== 1) return undefined;
        const lean = leanOf(s);
        return lean < 90 || lean > 115 ? `torso ${f1(lean)}° from upright at the bottom` : undefined;
      },
    },
    {
      says: "Rise until your body is in a straight line, and not past it.",
      source: FITNESSVOLT_BACK_EXTENSION,
      check: (s, t) => {
        if (t !== 0) return undefined;
        const l = s.legs[0]!;
        const a = deg(mul(s.axes.y, -1), sub(l.mid, l.root));
        return a > 8 ? `torso ${f1(a)}° off the line of the legs at the top` : undefined;
      },
    },
  ],
};

/** The demos in the batches they were posed and reviewed in: the contact sheet draws one image
 * per batch (`npm run poses:sheet -- <batch>`). A new batch gets its own key. */
export const DEMO_BATCHES: Record<string, Record<string, Demo>> = {
  first: {
    "Back Squat": backSquat,
    "Barbell Row": barbellRow,
    "Lateral Raise": lateralRaise,
  },
  hinge: {
    Deadlift: deadlift,
    "Sumo Deadlift": sumoDeadlift,
    "Romanian Deadlift": romanianDeadlift,
    "Dumbbell Romanian Deadlift": dumbbellRomanianDeadlift,
    "Good Morning": goodMorning,
  },
  squat: {
    "Front Squat": frontSquat,
    "Goblet Squat": gobletSquat,
    "Kettlebell Goblet Squat": kettlebellGobletSquat,
    "Barbell Lunge": barbellLunge,
    "Dumbbell Lunge": dumbbellLunge,
    "Bulgarian Split Squat": bulgarianSplitSquat,
    "Smith Machine Squat": smithMachineSquat,
    "Wall Sit": wallSit,
  },
  glute: {
    "Trap Bar Deadlift": trapBarDeadlift,
    "Hip Thrust": hipThrust,
    "Kettlebell Swing": kettlebellSwing,
    "Cable Pull-Through": cablePullThrough,
    "Back Extension": backExtension,
  },
};

/** Every demo, by catalog exercise name. */
export const DEMOS: Record<string, Demo> = Object.assign({}, ...Object.values(DEMO_BATCHES));
