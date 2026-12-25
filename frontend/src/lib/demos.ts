// Pose data for the exercise demos (lib/mannequin.ts draws them, on lib/pose3d.ts's skeleton),
// keyed by catalog exercise name as in backend/catalog/exercises.csv. Exercises without an
// entry show their steps only.
//
// Each demo lists the coaching cues its poses follow, with a source, and every cue that a
// skeleton can show is a check: demos.test.ts runs it on every frame of the rep. Every demo is
// still looked at on the contact sheet (`npm run poses:sheet`) before it ships.
import { BODY, add, cross, dot, len, lerpV, mix, mul, norm, rot, skeleton, standing, sub, type ArmAngles, type ArmPlace, type LegAngles, type LegPlant, type Pose, type Skeleton, type V } from "./pose3d.ts";

export type Prop =
  | "barbell-back" // a barbell across the upper back, in both hands
  | "barbell" // a barbell in both hands
  | "dumbbells" // one in each hand
  | "dumbbell" // one dumbbell, in the left hand
  | "ez-bar" // an EZ curl bar: a short bar bent where the hands hold it
  | "trap-bar" // a hexagonal bar around the body, a handle at each side
  | "kettlebell-swing" // one kettlebell by its handle in both hands, the bell along the arms
  | "kettlebell-swing-left" // the same in the left hand only
  | "kettlebell-rack" // one kettlebell in the left hand, the bell resting on the back of the forearm
  | "kettlebell-racks" // one like that in each hand
  | "plates" // two small plates squeezed together between open palms
  | "plate" // one big plate, upright, held by its rim at both sides
  | "goblet-dumbbell" // one dumbbell held upright at the chest, both hands under its top plate
  | "kettlebell" // one kettlebell held by its horns at the chest
  | "kettlebell-up" // the same upside down, the bell above the hands
  | "kettlebell-carry" // one kettlebell carried at the side in the left hand
  | "kettlebell-carry-right" // the same in the right hand
  | "kettlebells" // one like that in each hand
  | "medicine-ball" // a medicine ball between the palms
  | "barbell-elbows" // a barbell in the crooks of the elbows
  | "wrist-roller" // a short bar in both hands, a plate hanging from it on a rope that winds up
  | "none"; // nothing in the hands

/** Equipment that stays put through the rep, in the floor frame the cue checks see (the left
 * ankle stands at x 0, z 0; X the figure's left, Z forward; y 0 the floor, even when the
 * figure is raised). */
export type Gear =
  | { kind: "bench"; top: V; size?: [number, number] } // the middle of a bench's top; width (x) and depth (z), default 28 × 40
  | { kind: "block"; at: V; size: V; tilt?: number } // a pad or plate: its middle, size, and how far its top tips forward (degrees)
  /** A round pad across a post, at a fixed height, to hook a foot over. */
  | { kind: "roller"; at: V; radius: number; width: number }
  /** A cable column behind a pulley (its stack `stack` from the pulley, default behind it, -z),
   * the cable running to what the hands hold: a rope (default), a bar between the hands, or one
   * handle in the left or right hand. `post`: a slim upright instead of the weight stack, for a
   * pulley in front of the figure, so the front view still shows the body; a number stands it that
   * far from the pulley, a boom joining them (a lat pulldown's). `grip: "v"`: two handles held palms
   * facing, joined where the cable clips on. `grip: "ankle"`: a strap round the left ankle. `rope`: how long the
   * rope's two tails are (default 14), so they part around the head when held beside it. `hung`: no
   * column at all, for a strap or V-handle hanging from a bar that's gear of its own. */
  | { kind: "cable"; pulley: V; grip?: "rope" | "bar" | "v" | "left" | "right" | "ankle"; stack?: V; post?: boolean | number; rope?: number; hung?: true }
  /** A wall, its face at z, `height` tall (default 190). `from`: drawn only above that height
   * (a target high on a wall in front, so the front view still sees the body). */
  | { kind: "wall"; z: number; height?: number; from?: number }
  /** A stretch band from `at` to a handle in one hand. `around`: it's fixed behind the figure, so it
   * bends round the outside of the arm as that comes forward, instead of passing through the body. */
  | { kind: "band"; at: V; hand: "left" | "right"; around?: true }
  /** A band stretched between the two fists. */
  | { kind: "handBand" }
  /** A plate hanging between the legs from a belt round the hips, `drop` below them. */
  | { kind: "belt"; drop: number }
  /** A looped band hanging from `at`, passing under both bent knees. */
  | { kind: "kneeBand"; at: V }
  /** A barbell with one end on the floor at `at` and a small plate on the other, held just behind the
   * plate in the left hand, by a V-handle hooked under it, by its very end in both hands, or by a
   * T-bar machine's crossbar, its two grips standing up from it to clear the chest pad. */
  | { kind: "landmine"; at: V; grip: "v" | "left" | "end" | "t" }
  /** An ab wheel: the handle through both fists, the wheel between them. */
  | { kind: "wheel" }
  | { kind: "smith" } // a Smith machine's rails at the bar's ends: the bar rides up and down them
  /** A machine's pad (or footplate) that moves with the body, set against it each frame: a
   * roller across the front of the lower shins, behind the heels, or on top of the lower thighs;
   * pads outside or inside the knees, on top of the shoulders, under the shins (kneeling) or
   * under the left knee (a kickback machine's arm); a sled's pad along the back; or a platform
   * flat under the soles. */
  | { kind: "pad"; on: PadOn }
  /** A machine's handles: one across each fist, each on a lever arm to its pivot (floor frame;
   * left hand first). `bare`: the handles alone, where an arm
   * would cut through the body (a curl machine's, folded against the upper arm). */
  | { kind: "lever"; pivots: [V, V]; bare?: true };
export type PadOn = "shins" | "heels" | "thighs" | "kneesOut" | "kneesIn" | "shoulders" | "knees" | "kneeL" | "shinL" | "heelL" | "back" | "soles" | "balls";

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
  /** On the floor: lying, kneeling or resting on forearms and toes. The lowest point of the
   * body rests on the floor instead of the left foot standing on it. "hips": and the hips keep their
   * place over it, for a move that lifts the feet. "chest": the shoulders do, as the hips roll up. */
  ground?: boolean | "hips" | "chest";
  /** A loop that runs start to end and round again (a walk in place), not out and back; the end
   * repeats the start. With `ground`, the hips keep their place and the feet move under them. */
  cycle?: boolean;
  /** How far above the floor the figure is, on a machine (its feet on a footplate), or its toes
   * on a box (a push-up with the feet up). */
  raise?: number;
  /** Where the left hand's grip stays, in the floor frame, when the figure holds itself up by
   * its hands (parallel bars, the floor in a push-up) instead of standing on its left foot. The
   * right hand's is its mirror image across x 0, so put what they hold there too. */
  hold?: V;
  /** With `hold`: how far (cm) both hands are off the floor at each of evenly spaced moments, for a
   * push-up that leaves it (in a `cycle`). */
  lift?: number[];
  /** Up on the toes with the body out level (a push-up, a plank): the toes bend to lie flat on the
   * floor. With `hold`, they stay put and the body pivots on them. */
  toes?: true;
  /** Moments the picture must also fit, besides every quarter of the way: the top of a jump that falls
   * between them. */
  alsoFit?: number[];
  /** A one-arm exercise worked by the left arm: only the left side's muscles glow. */
  oneSide?: true;
  /** See the side and ¾ views from the figure's left rather than its right (a left-arm exercise
   * whose working arm would be behind the body). */
  viewFrom?: "left";
  /** The left foot stands while the right moves: stepping back, stepping up, or held out in front. */
  freeFoot?: true;
  /** With `frame: "pose"`: it stands on the right foot, which stays put while the left leg works. */
  standsRight?: true;
  /** With `hold`: only the left hand holds; the right goes where the pose puts it. */
  oneHand?: true;
  /** Open hands, rather than fists around a bar or handle: lying flat (a push-up), or "open", the
   * palms facing where `palm` says (pressed together). */
  hands?: "flat" | "open";
  /** How far the wrists bend toward the palms (degrees; negative, back of the hand first) at each of
   * evenly spaced moments, for a move worked by the wrists. Otherwise they stay straight. */
  wrist?: number[];
  /** The right wrist, when it doesn't do the same. */
  wristR?: number[];
  /** The right palm, when it doesn't mirror the left's: one direction when it stays put while the
   * left works (a one-arm exercise), or a path like `palm`. Given like `palm`, x out to its own side. */
  palmR?: V | Demo["palm"];
  /** A thrown ball (prop "medicine-ball"): it leaves the hands at t = `from`, reaches `at` (floor
   * frame, the target) halfway, and is back in the hands at t = `to`. */
  flight?: { from: number; to: number; at: V };
  /** On a machine (leg press, leg extension, calf raise): every keyframe gives `hip`, and the
   * poses share one frame, y 0 the floor and x, z measured from where the start's left ankle is.
   * Hips and feet go where the poses put them, instead of the left foot standing on the floor.
   * Gear is placed in the same frame (`inFrame`). "hips": the hips hold the body there rather than
   * the left ankle, for legs that swing free. */
  frame?: "pose" | "hips";
  /** Which way the left palm faces at the start and end, in the figure's frame (X its left,
   * Y up, Z forward); the right hand mirrors it. Fingers close around the bar or handle. A palm that
   * turns right round needs a middle one too, saying which way round it goes. */
  palm: [V, V] | [V, V, V] | [V, V, V, V, V];
  cues: Cue[];
}

/** The demo's pose at t (0 start, 1 end), through its in-between keyframes. */
export function poseAt(demo: Demo, t: number): Pose {
  const keys = [demo.start, ...(demo.via ?? []), demo.end];
  const n = keys.length - 1;
  const i = Math.min(n - 1, Math.max(0, Math.floor(t * n)));
  return mix(keys[i]!, keys[i + 1]!, t * n - i);
}

/** Which way a palm faces at t, through its middle one if it has one (`palm` or `palmR`). */
export function palmAt(palm: V | Demo["palm"], t: number): V {
  if (typeof palm[0] === "number") return palm as V;
  const keys = palm as V[];
  const n = keys.length - 1;
  const i = Math.min(n - 1, Math.max(0, Math.floor(t * n)));
  return lerpV(keys[i]!, keys[i + 1]!, t * n - i);
}

/** A number given at evenly spaced moments, at t. */
export function momentAt(values: number[], t: number): number {
  const n = values.length - 1;
  const i = Math.min(n - 1, Math.max(0, Math.floor(t * n)));
  return values[i]! + (values[i + 1]! - values[i]!) * (t * n - i);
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
    arms: { hand: [24, 24, 15], pole: [0.5, -0.3, -1] },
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
    hang({ lean: 57, head: -10, grip: deadliftGrip(45), ahead: 3, legs: DEADLIFT_LEGS }),
    hang({ lean: 36, head: -6, grip: deadliftGrip(0), ahead: 0, hipY: 89, legs: DEADLIFT_LEGS }),
    hang({ lean: 18, head: -4, grip: deadliftGrip(0), ahead: -5, hipY: 90.3, legs: DEADLIFT_LEGS }),
  ],
  end: hang({ lean: 2, head: 0, grip: deadliftGrip(0), ahead: -13, hipY: 91.3, legs: DEADLIFT_LEGS }),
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
  end: hang({ lean: 2, head: 0, grip: sumoGrip(0, 9), ahead: -13, hipY: 88, legs: SUMO_LEGS }),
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
  start: hang({ lean: 4, head: -4, grip: [22, 0, 10], ahead: -12, hipY: 90.5, legs: RDL_LEGS }),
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
  start: hang({ lean: 4, head: -4, grip: [25.5, 0, 3], ahead: 0, hipY: 90.5, legs: RDL_LEGS }),
  via: [hang({ lean: 38, head: -10, grip: [25.5, 0, 7], ahead: 0, hipY: 87.5, legs: RDL_LEGS })],
  end: hang({ lean: 70, head: -16, grip: [25.5, 0, 9], ahead: 0, hipY: 82, legs: RDL_LEGS }),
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
// Hands well outside the shoulders, at the bar: any closer and the elbows can only go up, across the
// face, not forward.
const FRONT_RACK = { hand: [36, 51, 10] as V, pole: [0, 0.2, 1] as V };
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
        if (up < -12) return `elbow ${f1(-up)} below the shoulder`;
        const ahead = dot(sub(a.mid, a.root), s.axes.z);
        return ahead < 20 ? `elbow only ${f1(ahead)} in front of the shoulder` : undefined;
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
const GOBLET_HOLD = { hand: [5, 35, 25] as V, pole: [0.2, -1, 0] as V };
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
// Far enough out for dumbbells to clear the thighs on both builds (lib/body-build.ts).
const HANG_AT_SIDES = { abd: 9, flex: 0, turn: 0, elbow: 6 };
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

const SPLIT_FRONT: LegPlant = { ankle: [11, BODY.ankle, 35], pole: [0.1, 0, 1] };
// The back foot hooks over a round pad about knee height and turns about it (Grant, 2026-12-23).
const SPLIT_PAD = 6; // its radius
const SPLIT_BACK: LegPlant = { ankle: [11, 43, -57], pole: [0.02, -1, 0.5], over: SPLIT_PAD };

const bulgarianSplitSquat: Demo = {
  start: { torso: 4, head: -4, hip: [0, 84, 4], arms: HANG_AT_SIDES, legs: SPLIT_FRONT, legsR: SPLIT_BACK },
  end: { torso: 10, head: -8, hip: [0, 50, -5], arms: HANG_AT_SIDES, legs: SPLIT_FRONT, legsR: SPLIT_BACK },
  prop: "dumbbells",
  gear: [{ kind: "roller", at: [-22, SPLIT_BACK.ankle[1], SPLIT_BACK.ankle[2] - SPLIT_FRONT.ankle[2]], radius: SPLIT_PAD, width: 36 }],
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Rest your back foot behind you on a pad or bench about knee height.", source: ACE_SPLIT_SQUAT },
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
const THRUST_HANDS = { hand: [26, 3, 16] as V, pole: [1, 0.2, 0.3] as V };

const hipThrust: Demo = {
  start: { torso: -58, head: 30, hip: thrustHip(-58), arms: THRUST_HANDS, legs: THRUST_LEGS },
  end: { torso: -90, head: 30, hip: thrustHip(-90), arms: THRUST_HANDS, legs: THRUST_LEGS },
  prop: "barbell",
  gear: [{ kind: "bench", top: [-BODY.hipSpan - 7, THRUST_BENCH - 2.5, THRUST_EDGE[2] - 16], size: [110, 32] }],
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
    arms: armToward(SWING_HIKE.lean, [0, SWING_HIKE.hip[1], SWING_HIKE.hip[2]], [3, 50, -15], [0, 0, -1]),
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

const PULL_LEGS: LegPlant = { ankle: [19, BODY.ankle, 0], pole: [0.2, 0, 1] };
// The low pulley, a couple of steps behind the heels, between the feet.
const PULLEY: V = [-19, 10, -95];
const PULL_BOTTOM = { lean: 66, hip: [0, 86.5, -22] as V };
const PULL_TOP = { lean: 2, hip: [0, 90, -1] as V };

const cablePullThrough: Demo = {
  start: {
    torso: PULL_TOP.lean,
    head: 0,
    hip: PULL_TOP.hip,
    arms: armToward(PULL_TOP.lean, PULL_TOP.hip, [3, 76, 34], [0, 0, -1]),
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
const CROSSED = { hand: [-8, 38, 17] as V, pole: [0.8, -0.6, 0.6] as V };
// The right forearm lies over the left.
const CROSSED_OVER = { hand: [-8, 42, 21] as V, pole: [0.8, -0.5, 0.8] as V };
const backExtension: Demo = {
  start: { torso: BENCH_LINE, head: 0, arms: CROSSED, armsR: CROSSED_OVER, legs: { flex: 0, abd: 3, knee: 0, ankle: 0 } },
  end: { torso: 95, head: 0, arms: CROSSED, armsR: CROSSED_OVER, legs: { flex: 95 - BENCH_LINE, abd: 3, knee: 0, ankle: 0 } },
  prop: "none",
  raise: BACK_EXT_RAISE,
  gear: [
    // The hip pad, along the front of the thighs just below the hip crease, and the footplate,
    // on a frame: a rail along the floor and a post under each.
    { kind: "block", at: [-9, BACK_EXT_RAISE + 41.4, 73.8], size: [36, 10, 22], tilt: -45 },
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

// --- Presses ----------------------------------------------------------------------------------

const STRONGLIFTS_BENCH = "StrongLifts, How to Bench Press with Proper Form: https://stronglifts.com/bench-press/";
const STRONGLIFTS_OHP = "StrongLifts, How to Overhead Press with Proper Form: https://stronglifts.com/overhead-press/";
const SL_INCLINE = "StrengthLog, Incline Bench Press: https://www.strengthlog.com/incline-bench-press/";
const SL_DECLINE = "StrengthLog, Decline Bench Press: https://www.strengthlog.com/decline-bench-press/";
const SL_CLOSE_GRIP = "StrengthLog, Close-Grip Bench Press: https://www.strengthlog.com/close-grip-bench-press/";
const SL_DB_CHEST = "StrengthLog, Dumbbell Chest Press: https://www.strengthlog.com/dumbbell-chest-press/";
const SL_DB_INCLINE = "StrengthLog, Incline Dumbbell Press: https://www.strengthlog.com/dumbbell-incline-press/";
const SL_DB_SHOULDER = "StrengthLog, Dumbbell Shoulder Press: https://www.strengthlog.com/dumbbell-shoulder-press/";
const SL_ARNOLD = "StrengthLog, Arnold Press: https://www.strengthlog.com/arnold-press/";
const ACE_PUSH_UP = "ACE, Push-Up: https://www.acefitness.org/resources/everyone/exercise-library/41/push-up/";
const SL_KB_PRESS = "StrengthLog, Kettlebell Press: https://www.strengthlog.com/kettlebell-press/";

/** The left shoulder joint, in the torso's frame. */
const SHOULDER: V = [BODY.shoulderSpan, BODY.torso - BODY.shoulderDrop, 0];
/** How far the chest's front is in front of the spine line, where a bar touches it. */
const CHEST = 14.5;
/** How far the back's surface is behind the spine line. */
const BACK = 9;
/** A world direction in the torso's frame, for a lean. */
const inTorso = (v: V, lean: number): V => rot(v, [1, 0, 0], -lean);
/** A straight arm reaching straight up over the shoulder (world vertical), the hand `x` out. */
function overShoulder(lean: number, x: number, pole: V): ArmPlace {
  const dx = x - BODY.shoulderSpan;
  return { hand: add([x, SHOULDER[1], 0], mul(inTorso([0, 1, 0], lean), Math.sqrt(HANG * HANG - dx * dx))), pole };
}
/** Floor-frame points of a pose. */
const bodyOf = (p: Pose) => standing(skeleton(p));
/** How far each hand is from the middle. */
const gripHalf = (s: Skeleton) => len(sub(s.arms[0]!.tip, s.arms[1]!.tip)) / 2;
/** The left hand along the spine from the hip, and in front of it (torso frame). */
const handAlong = (s: Skeleton) => {
  const h = sub(s.arms[0]!.tip, s.hip);
  return { up: dot(h, s.axes.y), out: dot(h, s.axes.z) };
};
/** How far the upper arm is out from the side of the torso. */
const elbowOut = (s: Skeleton) => deg(sub(s.arms[0]!.mid, s.arms[0]!.root), mul(s.axes.y, -1));
/** The bar's distance, across the floor, from over the shoulder joints. */
const offShoulders = (s: Skeleton) => {
  const mid = lerpV(s.arms[0]!.root, s.arms[1]!.root, 0.5);
  return len(flat(sub(barAt(s), mid)));
};
const straightArms = (s: Skeleton) => {
  const bend = elbowBend(s);
  return bend > 15 ? `elbow bent ${f1(bend)}°` : undefined;
};

// Benches, from where the body lies on them.
/** A flat bench under a lying figure, from just past the hips to past the head; `drop` lowers it for
 * a rep that pushes the shoulder blades down into it. */
function flatBench(p: Pose, drop = 0): Gear {
  const s = bodyOf(p);
  return { kind: "bench", top: [s.hip[0], s.hip[1] - BACK - 1 - drop, s.hip[2] - 52], size: [28, 120] };
}
/** A seat under the hips and the back half of the thighs (the model sits a little ahead of the skeleton). */
function seat(p: Pose): Gear {
  const s = bodyOf(p);
  return { kind: "bench", top: [s.hip[0], s.hip[1] - BACK, s.hip[2] + 7], size: [28, 34] };
}
/** A pad along the back, k0 to k1 of the way up the spine, tilted with the torso, on a post. */
function backPad(p: Pose, k0: number, k1: number, raise = 0): Gear[] {
  const s = bodyOf(p);
  const c = add(add(s.hip, mul(s.axes.y, (BODY.torso * (k0 + k1)) / 2)), mul(s.axes.z, -BACK - 3));
  c[1] += raise;
  return [
    { kind: "block", at: c, size: [28, 6, BODY.torso * (k1 - k0)], tilt: 90 + p.torso },
    { kind: "block", at: [c[0], (c[1] - 3) / 2, c[2]], size: [6, c[1] - 3, 6] },
  ];
}

// --- Bench presses (barbell) ------------------------------------------------------------------

// Feet flat, about shoulder width, under the knees; hips on the bench.
const BENCH_FEET: LegPlant = { ankle: [20, BODY.ankle, 0], pole: [0.35, 0, 1] };
const BENCH_GRIP = 28; // inside the ring marks
const BENCH_POLE: V = [0.6, -0.5, -1];
const lying = (torso: number, hip: V) => ({ torso, head: 0, hip, legs: BENCH_FEET });
const FLAT = lying(-90, [0, BODY.ankle + 45, -41]);
/** The bar touching the chest, k of the way up the spine. */
const onChest = (k: number, x: number, pole: V): ArmPlace => ({ hand: [x, BODY.torso * k, CHEST], pole });
const touches = (k: number, t: number, where: string) => (s: Skeleton, at: number) => {
  if (at !== t) return undefined;
  const d = len(sub(barAt(s), onTorso(s, k, CHEST)));
  return d > 5 ? `bar ${f1(d)} from the ${where}` : undefined;
};

const benchStart: Pose = { ...FLAT, arms: overShoulder(-90, BENCH_GRIP, BENCH_POLE) };
const benchPress: Demo = {
  start: benchStart,
  end: { ...FLAT, arms: onChest(0.64, BENCH_GRIP, BENCH_POLE) },
  prop: "barbell",
  gear: [flatBench(benchStart)],
  palm: [
    [0, 0, 1],
    [0, 0, 1],
  ],
  cues: [
    { says: "Lie with your eyes under the bar, feet flat on the floor about shoulder width, butt on the bench.", source: STRONGLIFTS_BENCH },
    {
      says: "Grip the bar with your hands inside the ring marks.",
      source: STRONGLIFTS_BENCH,
      check: (s) => {
        const w = gripHalf(s);
        return w < 20 || w > 40 ? `hands ${f1(w)} from the middle` : undefined;
      },
    },
    {
      says: "Lower it to your mid-chest, elbows neither against your sides nor flared out to 90°.",
      source: STRONGLIFTS_BENCH,
      check: (s, t) => {
        const off = touches(0.64, 1, "mid-chest")(s, t);
        if (off || t !== 1) return off;
        const e = elbowOut(s);
        return e < 25 || e > 80 ? `elbows ${f1(e)}° out from the sides` : undefined;
      },
    },
    {
      says: "Press it back up and lock your elbows with the bar over your shoulder joints.",
      source: STRONGLIFTS_BENCH,
      check: (s, t) => {
        if (t !== 0) return undefined;
        const d = offShoulders(s);
        return d > 4 ? `bar ${f1(d)} off the shoulders` : straightArms(s);
      },
    },
  ],
};

// An incline of 40°: the torso leans back 50° from upright.
const INCLINE = lying(-50, [0, BODY.ankle + 47, -40]);
const inclineStart: Pose = { ...INCLINE, arms: overShoulder(-50, BENCH_GRIP, BENCH_POLE) };
const benchAngle = (s: Skeleton) => {
  const a = 90 - leanOf(s);
  return a < 30 || a > 45 ? `bench at ${f1(a)}°` : undefined;
};
const inclineBenchPress: Demo = {
  start: inclineStart,
  end: { ...INCLINE, arms: onChest(0.8, BENCH_GRIP, BENCH_POLE) },
  prop: "barbell",
  gear: [seat(inclineStart), ...backPad(inclineStart, 0.05, 1.3)],
  palm: [
    [0, 0.3, 1],
    [0, 0.3, 1],
  ],
  cues: [
    { says: "Set the bench to 30–45°.", source: SL_DB_INCLINE, check: benchAngle },
    {
      says: "Hold the bar on straight arms above your shoulders.",
      source: SL_INCLINE,
      check: (s, t) => {
        if (t !== 0) return undefined;
        const d = offShoulders(s);
        return d > 4 ? `bar ${f1(d)} off the shoulders` : straightArms(s);
      },
    },
    { says: "Lower the bar to your upper chest, just below your collarbones.", source: SL_INCLINE, check: touches(0.8, 1, "upper chest") },
  ],
};

// A slight decline, the legs hooked under the pads; the figure is off the floor.
const DECLINE_RAISE = 42;
const DECLINE_LEGS = { flex: 30, abd: 5, knee: 90, ankle: 0 };
const declineStart: Pose = { torso: -105, head: 0, arms: overShoulder(-105, BENCH_GRIP, BENCH_POLE), legs: DECLINE_LEGS };
/** The roller pad over the front of the left shin, just above the ankle. */
function shinRoller(p: Pose, raise: number): Gear[] {
  const l = bodyOf(p).legs[0]!;
  const down = norm(sub(l.end, l.mid));
  const front = rot(down, [1, 0, 0], -90);
  const c = add(add(l.end, mul(down, -7)), mul(front, 10));
  c[0] = bodyOf(p).hip[0];
  c[1] += raise;
  return [
    { kind: "block", at: c, size: [44, 9, 9] },
    { kind: "block", at: [c[0], (c[1] - 4) / 2, c[2] + 6], size: [6, c[1] - 4, 6] },
  ];
}
const declineBenchPress: Demo = {
  start: declineStart,
  end: { ...declineStart, arms: onChest(0.55, BENCH_GRIP, BENCH_POLE) },
  prop: "barbell",
  raise: DECLINE_RAISE,
  gear: [...backPad(declineStart, -0.45, 1.25, DECLINE_RAISE), ...shinRoller(declineStart, DECLINE_RAISE)],
  palm: [
    [0, 0, 1],
    [0, 0, 1],
  ],
  cues: [
    {
      says: "Set the bench in a decline and hook your legs under the pads.",
      source: SL_DECLINE,
      check: (s) => (s.axes.y[1] > -0.1 ? "the head isn't below the hips" : undefined),
    },
    {
      says: "Grip the bar slightly wider than shoulder width.",
      source: SL_DECLINE,
      check: (s) => {
        const w = gripHalf(s);
        return w < 20 || w > 32 ? `hands ${f1(w)} from the middle` : undefined;
      },
    },
    { says: "Lower the bar under control until it touches the bottom of your chest.", source: SL_DECLINE, check: touches(0.55, 1, "bottom of the chest") },
    { says: "Press it back up until your arms are straight.", source: SL_DECLINE, check: (s, t) => (t === 0 ? straightArms(s) : undefined) },
  ],
};

const CLOSE_GRIP = 17;
const CLOSE_POLE: V = [0.45, -0.85, -1];
const closeStart: Pose = { ...FLAT, arms: overShoulder(-90, CLOSE_GRIP, CLOSE_POLE) };
const closeGripBenchPress: Demo = {
  start: closeStart,
  end: { ...FLAT, arms: onChest(0.56, CLOSE_GRIP, CLOSE_POLE) },
  prop: "barbell",
  gear: [flatBench(closeStart)],
  palm: [
    [0, 0, 1],
    [0, 0, 1],
  ],
  cues: [
    {
      says: "Grip the bar narrower than for a bench press, hands over your shoulders or a little closer.",
      source: SL_CLOSE_GRIP,
      check: (s) => {
        const w = gripHalf(s);
        return w > BODY.shoulderSpan + 2 ? `hands ${f1(w)} from the middle` : undefined;
      },
    },
    { says: "Lower the bar under control until it touches your chest where your ribs end.", source: SL_CLOSE_GRIP, check: touches(0.56, 1, "bottom of the ribs") },
    { says: "Press back up to straight arms.", source: SL_CLOSE_GRIP, check: (s, t) => (t === 0 ? straightArms(s) : undefined) },
  ],
};

// --- Dumbbell bench presses -------------------------------------------------------------------

const DB_BENCH_POLE: V = [0.8, -0.4, -1];
// At the bottom the dumbbells sit by the shoulders, at the sides of the chest.
const BY_SHOULDERS: ArmPlace = { hand: [32, 38, 9], pole: DB_BENCH_POLE };
const byShoulders = (s: Skeleton, t: number) => {
  if (t !== 1) return undefined;
  const h = handAlong(s);
  return Math.abs(h.up - SHOULDER[1]) > 8 ? `dumbbells ${f1(h.up - SHOULDER[1])} from shoulder level` : undefined;
};
const dbBenchStart: Pose = { ...FLAT, arms: overShoulder(-90, 14, DB_BENCH_POLE) };
const dumbbellBenchPress: Demo = {
  start: dbBenchStart,
  end: { ...FLAT, arms: BY_SHOULDERS },
  prop: "dumbbells",
  gear: [flatBench(dbBenchStart)],
  palm: [
    [0, 0, 1],
    [0, 0, 1],
  ],
  cues: [
    { says: "Lie on the bench and press the dumbbells up to straight arms.", source: SL_DB_CHEST, check: (s, t) => (t === 0 ? straightArms(s) : undefined) },
    { says: "Lower them under control back to your shoulders.", source: SL_DB_CHEST, check: byShoulders },
  ],
};

const dbInclineStart: Pose = { ...INCLINE, arms: overShoulder(-50, BODY.shoulderSpan, DB_BENCH_POLE) };
const inclineDumbbellPress: Demo = {
  start: dbInclineStart,
  end: { ...INCLINE, arms: { hand: [32, 37, 10], pole: DB_BENCH_POLE } },
  prop: "dumbbells",
  gear: [seat(dbInclineStart), ...backPad(dbInclineStart, 0.05, 1.3)],
  palm: [
    [0, 0.3, 1],
    [0, 0.3, 1],
  ],
  cues: [
    { says: "Set the bench to 30–45°.", source: SL_DB_INCLINE, check: benchAngle },
    {
      says: "Start with the dumbbells straight above your shoulders.",
      source: SL_DB_INCLINE,
      check: (s, t) => {
        if (t !== 0) return undefined;
        const a = s.arms[0]!;
        const d = len(flat(sub(a.tip, a.root)));
        return d > 4 ? `dumbbell ${f1(d)} off the shoulder` : straightArms(s);
      },
    },
    {
      says: "Lower them until they're in line with your upper chest.",
      source: SL_DB_INCLINE,
      check: (s, t) => {
        if (t !== 1) return undefined;
        const h = handAlong(s);
        return h.up < 34 || h.up > 46 ? `dumbbells ${f1(h.up)} up the torso` : undefined;
      },
    },
    { says: "Keep your whole foot on the floor.", source: SL_DB_INCLINE },
  ],
};

// --- Overhead presses -------------------------------------------------------------------------

// Heels hip width, toes turned out a little; knees and hips locked.
const OHP_FEET: LegPlant = { ankle: [11, BODY.ankle, 0], pole: [0.15, 0, 1], toeOut: 12 };
const overheadPress: Demo = {
  start: { torso: -6, head: 0, hip: [0, 91.1, 8], arms: { hand: [24, 46, 12], pole: [0.3, -1, 0.9] }, legs: OHP_FEET },
  end: { torso: 0, head: 0, hip: [0, 91.1, 7], arms: overShoulder(0, 24, [0.6, -0.3, 0.3]), legs: OHP_FEET },
  prop: "barbell",
  palm: [
    [0, 0.7, 1],
    [0, 0.2, 1],
  ],
  cues: [
    {
      says: "Start with the bar on your front shoulders, hands just outside them.",
      source: STRONGLIFTS_OHP,
      check: (s, t) => {
        if (t !== 0) return undefined;
        const w = gripHalf(s);
        if (w < BODY.shoulderSpan + 2 || w > 30) return `hands ${f1(w)} from the middle`;
        const h = handAlong(s);
        return Math.abs(h.up - 46) > 5 ? `bar ${f1(h.up)} up the torso` : undefined;
      },
    },
    {
      says: "Lean back slightly at the bottom, and move forward under the bar at the top.",
      source: STRONGLIFTS_OHP,
      check: (s, t) => {
        const back = s.axes.y[2] < 0 ? leanOf(s) : -leanOf(s);
        if (t === 0 && (back < 2 || back > 12)) return `leaning back ${f1(back)}° at the bottom`;
        return t === 1 && Math.abs(back) > 2 ? `leaning ${f1(back)}° at the top` : undefined;
      },
    },
    {
      says: "Press in a vertical line and lock out with the bar over your shoulders and mid-foot.",
      source: STRONGLIFTS_OHP,
      check: (s, t) => {
        if (t !== 1) return undefined;
        const foot = Math.abs(barAt(s)[2] - midFoot(s)[2]);
        if (foot > 5) return `bar ${f1(foot)} off mid-foot`;
        const d = offShoulders(s);
        return d > 4 ? `bar ${f1(d)} off the shoulders` : straightArms(s);
      },
    },
    {
      says: "Keep your knees and hips locked from start to finish.",
      source: STRONGLIFTS_OHP,
      check: (s) => {
        const k = kneeBend(s);
        return k > 10 ? `knee bent ${f1(k)}°` : undefined;
      },
    },
  ],
};

// Seated on a bench with an upright back pad.
const SEATED = { torso: -3, head: 0, hip: [0, BODY.ankle + 45, -42] as V, legs: BENCH_FEET };
const dbShoulderStart: Pose = { ...SEATED, arms: { hand: [36, 50, 6], pole: [1, -0.6, 0.1] } };
const dumbbellShoulderPress: Demo = {
  start: dbShoulderStart,
  end: { ...SEATED, arms: overShoulder(-3, 21, [1, -0.3, 0]) },
  prop: "dumbbells",
  gear: [seat(dbShoulderStart), ...backPad(dbShoulderStart, 0.1, 1)],
  palm: [
    [0, 0, 1],
    [0, 0, 1],
  ],
  cues: [
    {
      says: "Start with the dumbbells at your shoulders.",
      source: SL_DB_SHOULDER,
      check: (s, t) => {
        if (t !== 0) return undefined;
        const h = handAlong(s);
        return h.up < 42 || h.up > 58 ? `dumbbells ${f1(h.up)} up the torso` : undefined;
      },
    },
    {
      says: "Press them up to straight arms.",
      source: SL_DB_SHOULDER,
      check: (s, t) => {
        if (t !== 1) return undefined;
        return s.arms[0]!.tip[1] < s.head[1] ? "dumbbells below the top of the head" : straightArms(s);
      },
    },
  ],
};

const arnoldStart: Pose = { ...SEATED, arms: { hand: [11, 47, 17], pole: [0.15, -1, 0.4] } };
const arnoldPress: Demo = {
  start: arnoldStart,
  end: { ...SEATED, arms: overShoulder(-3, 21, [1, -0.3, 0]) },
  prop: "dumbbells",
  gear: [seat(arnoldStart), ...backPad(arnoldStart, 0.1, 1)],
  palm: [
    [0.15, 0, -1],
    [-1, 0, 0], // turning in past each other, not out
    [0, 0, 1],
  ],
  cues: [
    {
      says: "Start with the dumbbells in front of your chest, palms facing you.",
      source: SL_ARNOLD,
      check: (s, t) => {
        if (t !== 0) return undefined;
        const h = handAlong(s);
        return h.out < 12 ? `dumbbells only ${f1(h.out)} in front of the chest` : undefined;
      },
    },
    {
      says: "Turn your palms out as you press, so they face forward with your arms straight overhead.",
      source: SL_ARNOLD,
      check: (s, t) => {
        if (t !== 1) return undefined;
        return s.arms[0]!.tip[1] < s.head[1] ? "dumbbells below the top of the head" : straightArms(s);
      },
    },
  ],
};

// --- Bodyweight -------------------------------------------------------------------------------

// Push-ups: the body in one line from the toes; hands flat under the shoulders.
const PUSH_UP_LEGS = { flex: 0, abd: 3, knee: 0, ankle: 0 };
const PUSH_UP_GRIP = 25;
const pushUpBody = (lean: number): Pose => ({ torso: lean, head: 0, arms: HANG_AT_SIDES, legs: PUSH_UP_LEGS });
/** Where the left foot bends, on the ball of the foot, and how high that is off the floor: the body
 * pivots there. TOE_Z is where the renderer keeps it. */
const ballOf = (s: Skeleton): V => add(s.legs[0]!.end, mul(s.dirs["foot.L"]!, BODY.ball));
const BALL_UP = 2;
const TOE_Z = 9.7;
/** Solve for the lean that puts a point of the body `height` above the floor under the toes. */
function pushUpLean(point: (s: Skeleton) => V, height: number): number {
  let lo = 40;
  let hi = 90;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    const s = bodyOf(pushUpBody(mid));
    if (point(s)[1] - ballOf(s)[1] + BALL_UP > height) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
// At the top the arms are straight and vertical; the hands stay there.
const PUSH_UP_DX = PUSH_UP_GRIP - BODY.shoulderSpan;
// (An open hand flat on the floor reaches less far than the skeleton's fist, so its hand goes lower.)
const FLAT_HAND = 7;
/** The flat hand's middle in front of the wrist, which is under the shoulder on the model. */
const PALM_AHEAD = 17;
const PUSH_UP_TOP = pushUpLean((s) => s.arms[0]!.root, Math.sqrt(HANG * HANG - PUSH_UP_DX * PUSH_UP_DX) - 0.14 - FLAT_HAND);
const PUSH_UP_FLOOR = (() => {
  const s = bodyOf(pushUpBody(PUSH_UP_TOP));
  return ballOf(s)[1] - BALL_UP;
})();
const PUSH_UP_HOLD: V = (() => {
  const s = bodyOf(pushUpBody(PUSH_UP_TOP));
  return [s.arms[0]!.root[0] + PUSH_UP_DX, PUSH_UP_FLOOR - FLAT_HAND, s.arms[0]!.root[2]];
})();
const PUSH_UP_BALL = ballOf(bodyOf(pushUpBody(PUSH_UP_TOP)));
const chestOf = (s: Skeleton) => onTorso(s, 0.68, CHEST);
// At the bottom the chest is a fist's width off the floor.
const PUSH_UP_BOTTOM = pushUpLean(chestOf, 9);
function pushUpAt(lean: number): Pose {
  const s = bodyOf(pushUpBody(lean));
  // The hands and the balls of the feet stay put.
  const from = sub(ballOf(s), PUSH_UP_BALL);
  return { ...pushUpBody(lean), arms: { hand: inTorso(sub(add(PUSH_UP_HOLD, from), s.hip), lean), pole: [0.7, -0.7, -1] } };
}
const pushUp: Demo = {
  start: pushUpAt(PUSH_UP_TOP),
  via: [pushUpAt((PUSH_UP_TOP + PUSH_UP_BOTTOM) / 2)],
  end: pushUpAt(PUSH_UP_BOTTOM),
  prop: "none",
  hold: [PUSH_UP_GRIP, 5, PUSH_UP_HOLD[2] - PUSH_UP_BALL[2] + TOE_Z + PALM_AHEAD],
  toes: true,
  hands: "flat",
  palm: [
    [0, -1, 0],
    [0, -1, 0],
  ],
  cues: [
    {
      says: "Hands about shoulder width.",
      source: ACE_PUSH_UP,
      check: (s) => {
        const w = gripHalf(s);
        return w < 16 || w > 26 ? `hands ${f1(w)} from the middle` : undefined;
      },
    },
    {
      says: "Brace your torso: don't let your low back sag or your hips hike up.",
      source: ACE_PUSH_UP,
      check: (s) => {
        const l = s.legs[0]!;
        const a = deg(mul(s.axes.y, -1), sub(l.end, l.root));
        return a > 6 ? `hips ${f1(a)}° out of line` : undefined;
      },
    },
    {
      says: "Lower yourself until your chest nearly touches the floor.",
      source: ACE_PUSH_UP,
      check: (s, t) => (t === 1 && chestOf(s)[1] - PUSH_UP_FLOOR > 10 ? "chest still high" : undefined),
    },
    { says: "Push back up until your arms are fully straight.", source: ACE_PUSH_UP, check: (s, t) => (t === 0 ? straightArms(s) : undefined) },
    { says: "Keep your head in line with your spine.", source: ACE_PUSH_UP },
  ],
};

// --- Kettlebell press (one arm) ----------------------------------------------------------------

const KB_FEET: LegPlant = { ankle: [20, BODY.ankle, 0], pole: [0.2, 0, 1] };
const KB_HIP: V = [0, 90.2, 6];
const kettlebellPress: Demo = {
  start: { torso: 0, head: 0, hip: KB_HIP, arms: { hand: [9, 43, 15], pole: [0.3, -1, 0.3] }, armsR: HANG_AT_SIDES, legs: KB_FEET },
  end: { torso: 0, head: 0, hip: KB_HIP, arms: overShoulder(0, 20, [0.8, -0.2, 0.2]), armsR: HANG_AT_SIDES, legs: KB_FEET },
  prop: "kettlebell-rack",
  oneSide: true,
  palmR: [-1, 0, 0], // the free hand stays as it hangs
  palm: [
    [-1, 0, 0],
    [-0.5, 0, 1],
  ],
  cues: [
    { says: "Stand with your feet slightly wider than shoulder width.", source: SL_KB_PRESS },
    {
      says: "Start with the kettlebell in the rack position at your shoulder.",
      source: SL_KB_PRESS,
      check: (s, t) => {
        if (t !== 0) return undefined;
        const h = handAlong(s);
        return h.up < 36 || h.up > 50 || h.out < 8 ? "kettlebell not at the shoulder" : undefined;
      },
    },
    {
      says: "Press until your arm is straight, your upper arm next to your ear.",
      source: SL_KB_PRESS,
      check: (s, t) => {
        if (t !== 1) return undefined;
        const a = s.arms[0]!;
        const off = deg(sub(a.mid, a.root), [0, 1, 0]);
        return off > 15 ? `upper arm ${f1(off)}° from vertical` : straightArms(s);
      },
    },
  ],
};

// --- Arms with free weights -------------------------------------------------------------------

const SL_BB_CURL = "StrengthLog, Barbell Curl: https://www.strengthlog.com/barbell-curl/";
const SL_EZ_CURL = "StrengthLog, EZ Curl: https://www.strengthlog.com/ez-curl/";
const SL_DB_CURL = "StrengthLog, Dumbbell Curl: https://www.strengthlog.com/dumbbell-curl/";
const SL_HAMMER = "StrengthLog, Hammer Curl: https://www.strengthlog.com/hammer-curl/";
const SL_CONCENTRATION = "StrengthLog, Concentration Curl: https://www.strengthlog.com/concentration-curl/";
const SL_LYING_EXTENSION = "StrengthLog, Barbell Lying Triceps Extension: https://www.strengthlog.com/barbell-lying-triceps-extension/";
const BARBEND_SKULL = "BarBend, How to Do Skull Crushers: https://barbend.com/skull-crushers/";
const COACH_OVERHEAD =
  "Coach, How To Do The Overhead Dumbbell Triceps Extension: https://www.coachweb.com/tricep-exercises/6053/how-to-do-an-overhead-dumbbell-tricep-extension";
const ACE_KICKBACK = "ACE Exercise Library, Triceps Kickback: https://www.acefitness.org/resources/everyone/exercise-library/55/dumbbell-triceps-kickback/";

/** Forearm plus half the hand: elbow to grip. */
const FORE_GRIP = BODY.forearm + BODY.hand / 2;
/** A figure-frame point as a point in the pose's torso frame (where arm placements live). */
const toTorso = (p: Pose, w: V): V => rot(sub(w, skeleton(p).hip), [1, 0, 0], -p.torso);
/** The left arm with its elbow at `elbow` and the forearm pointing along `dir` (both in the
 * figure's frame): the elbow is moved to an upper arm's length from the shoulder. */
function hinged(p: Pose, elbow: V, dir: V): ArmPlace {
  const sh = toTorso(p, skeleton(p).arms[0]!.root);
  const e = add(sh, mul(norm(sub(toTorso(p, elbow), sh)), BODY.upperArm));
  const d = rot(norm(dir), [1, 0, 0], -p.torso);
  const hand = add(e, mul(d, FORE_GRIP));
  const line = norm(sub(hand, sh));
  return { hand, pole: sub(e, add(sh, mul(line, dot(sub(e, sh), line)))) };
}
/** Keyframes of the forearm swinging about a still elbow, from `from` to `to` (directions in the
 * figure's frame), so the hand follows an arc rather than a straight line. */
function swing(base: Pose, elbow: V, from: V, to: V, steps = 4): Pose[] {
  const b = norm(to);
  // "Straight" stops 13° short, as HANG does: the arm can't reach past it.
  const up = norm(sub(elbow, skeleton(base).arms[0]!.root));
  const a = deg(up, from) < 13 ? rot(up, norm(cross(up, b)), 13) : norm(from);
  const axis = norm(cross(a, b));
  const total = deg(a, b);
  return Array.from({ length: steps + 1 }, (_, i) => ({ ...base, arms: hinged(base, elbow, rot(a, axis, (total * i) / steps)) }));
}
/** The upper arm's angle from hanging along the torso (0: elbow at the side). */
const upperArmOff = (s: Skeleton) => deg(sub(s.arms[0]!.mid, s.arms[0]!.root), mul(s.axes.y, -1));
const elbowsAtSides = (max: number) => (s: Skeleton) => {
  const a = upperArmOff(s);
  return a > max ? `upper arm ${f1(a)}° off the side` : undefined;
};
const curledUp = (s: Skeleton, t: number) => {
  if (t !== 1) return undefined;
  const b = elbowBend(s);
  return b < 120 ? `elbow bent only ${f1(b)}° at the top` : undefined;
};
const armsStraightAtStart = (s: Skeleton, t: number) => (t === 0 ? straightArms(s) : undefined);

// Standing curls: tall, knees soft, elbows by the sides; only the forearms move.
const CURL_LEGS = { flex: 0, abd: 5, knee: 4, ankle: 0 };
const curlPose = (elbow: number, flex = 0, abd = 7) => ({ torso: 0, head: 0, arms: { abd, flex, turn: 0, elbow }, legs: CURL_LEGS });
const curlCues = (source: string, start: string): Cue[] => [
  { says: start, source, check: armsStraightAtStart },
  {
    says: "Keep your elbows close to your body; only your arms move, not your torso.",
    source,
    check: (s) => elbowsAtSides(15)(s) ?? (leanOf(s) > 5 ? `torso leaning ${f1(leanOf(s))}°` : undefined),
  },
  { says: "Curl the weight up toward your shoulders by bending your elbows, then lower it under control.", source, check: curledUp },
];
/** A bar can't hang through the thighs: it rests against their front, elbows a little bent. */
const BAR_CURL_START = curlPose(22, 6);
const barInFront = (s: Skeleton) => {
  const gap = barToLeg(s);
  return gap < 9 ? `bar ${f1(gap)} in front of the thigh's centre line` : undefined;
};
const barCurlCues = (source: string, start: string): Cue[] => [
  {
    says: start,
    source,
    check: (s, t) => {
      if (t !== 0) return undefined;
      const b = elbowBend(s);
      return b > 30 ? `elbow bent ${f1(b)}° at the start` : barInFront(s);
    },
  },
  ...curlCues(source, start).slice(1),
  { says: "The bar starts resting against the front of your thighs.", source, check: barInFront },
];
const barbellCurl: Demo = {
  start: BAR_CURL_START,
  end: curlPose(142, 8),
  prop: "barbell",
  palm: [
    [0, 0, 1],
    [0, 0.3, -1],
  ],
  cues: [
    ...barCurlCues(SL_BB_CURL, "Hold the bar with an underhand grip, hands about shoulder width, arms hanging nearly straight."),
    { says: "Keep your wrists straight.", source: SL_BB_CURL },
  ],
};
const ezBarCurl: Demo = {
  ...barbellCurl,
  prop: "ez-bar",
  palm: [
    [-0.45, 0, 1],
    [-0.45, 1, 0.2], // facing up as the forearms pass level
    [-0.45, 0.3, -1],
  ],
  cues: [
    ...barCurlCues(SL_EZ_CURL, "Hold the EZ bar underhand on its angled sections, arms hanging nearly straight."),
    { says: "Pause at the top without letting your elbows move forward.", source: SL_EZ_CURL },
  ],
};
/** Hanging: a little further out than the bar's, so the dumbbells clear the thighs on both builds. */
const DB_CURL_START = curlPose(8, 0, 10);
const dumbbellCurl: Demo = {
  ...barbellCurl,
  start: DB_CURL_START,
  prop: "dumbbells",
  cues: [
    ...curlCues(SL_DB_CURL, "Let the dumbbells hang at your sides, palms facing forward."),
    { says: "Chest up, shoulders slightly back and down.", source: SL_DB_CURL },
  ],
};
const hammerCurl: Demo = {
  ...barbellCurl,
  start: DB_CURL_START,
  prop: "dumbbells",
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    ...curlCues(SL_HAMMER, "Hold the dumbbells at your sides with your palms facing each other."),
    { says: "Keep your palms facing in the whole way; don't twist your wrists.", source: SL_HAMMER },
  ],
};

// Seated, feet wide, leaning forward; the back of the left upper arm against the inner thigh.
const CONC_LEGS: LegPlant = { ankle: [32, BODY.ankle, 0], pole: [0.7, 0, 1] };
const CONC_BASE: Pose = { torso: 38, head: 10, hip: [0, BODY.ankle + 45, -40], legs: CONC_LEGS, arms: { hand: [0, 0, 0], pole: [0, 0, 1] } };
/** Where the left elbow rests: on the inside of the thigh, a little behind the knee. */
const concElbow = (): V => {
  const l = skeleton(CONC_BASE).legs[0]!;
  return add(lerpV(l.root, l.mid, 0.72), [-7, 4, 0]);
};
/** The right hand braced on the right thigh. */
const concRest = (): ArmPlace => {
  const l = skeleton(CONC_BASE).legs[1]!;
  const on = toTorso(CONC_BASE, add(lerpV(l.root, l.mid, 0.75), [0, 7, 0]));
  return { hand: [-on[0], on[1], on[2]], pole: [1, -0.3, -0.5] };
};
const concKeys = () => {
  const e = concElbow();
  const sh = skeleton(CONC_BASE).arms[0]!.root;
  const toShoulder = norm(sub(sh, e));
  return swing({ ...CONC_BASE, armsR: concRest() }, e, sub(e, sh), add(toShoulder, [0, 0, 0.6]));
};
const concentrationCurl: Demo = (() => {
  const keys = concKeys();
  return {
    start: keys[0]!,
    via: keys.slice(1, -1),
    end: keys[keys.length - 1]!,
    prop: "dumbbell",
    oneSide: true,
    palmR: [0, -1, 0], // the free hand stays flat on its thigh
    viewFrom: "left",
    gear: [seat(CONC_BASE)],
    palm: [
      [-0.3, 0, 1],
      [0, 0.4, -1],
    ],
    cues: [
      {
        says: "Sit with your feet wide and rest your elbow on the inside of your thigh.",
        source: SL_CONCENTRATION,
        check: (s) => {
          const l = s.legs[0]!;
          const e = s.arms[0]!.mid;
          const along = dot(sub(e, l.root), norm(sub(l.mid, l.root)));
          const onLine = add(l.root, mul(norm(sub(l.mid, l.root)), along));
          const d = len(sub(e, onLine));
          return d > 12 ? `elbow ${f1(d)} from the thigh` : undefined;
        },
      },
      { says: "Start with your arm straight.", source: SL_CONCENTRATION, check: (s, t) => (t === 0 ? straightArms(s) : undefined) },
      { says: "Curl the dumbbell up by bending your elbow, then lower it back down under control.", source: SL_CONCENTRATION, check: curledUp },
    ],
  };
})();

// Skull crusher: lying on a flat bench, the upper arms tipped slightly back toward the head and
// kept still; the bar lowers past the forehead.
const SKULL_ARM = { abd: 2, flex: 102, turn: 0 };
const skullCrusher: Demo = {
  start: { ...FLAT, arms: { ...SKULL_ARM, elbow: 6 } },
  end: { ...FLAT, arms: { ...SKULL_ARM, elbow: 118 } },
  prop: "barbell",
  gear: [flatBench({ ...FLAT, arms: { ...SKULL_ARM, elbow: 6 } })],
  palm: [
    [0, 0, 1],
    [0, 1, 0.3],
  ],
  cues: [
    {
      says: "Lie on a flat bench, feet flat, and hold the bar over you on straight arms, hands about shoulder width.",
      source: SL_LYING_EXTENSION,
      check: (s, t) => {
        if (t !== 0) return undefined;
        const w = gripHalf(s);
        return w < 15 || w > 30 ? `hands ${f1(w)} from the middle` : straightArms(s);
      },
    },
    {
      says: "Keep your upper arms still, tipped slightly back toward your head, elbows tucked in.",
      source: BARBEND_SKULL,
      check: (s) => {
        const a = deg(sub(s.arms[0]!.mid, s.arms[0]!.root), [0, 1, 0]);
        return a > 25 ? `upper arm ${f1(a)}° from vertical` : undefined;
      },
    },
    {
      says: "Bend your elbows to lower the bar toward your forehead and just past it, then straighten them to press it back up.",
      source: BARBEND_SKULL,
      check: (s, t) => {
        if (t !== 1) return undefined;
        const past = dot(sub(barAt(s), s.neck), s.axes.y);
        return past < 0 ? `bar ${f1(-past)} short of the forehead` : undefined;
      },
    },
    { says: "Keep your wrists locked and your lower back from arching.", source: SL_LYING_EXTENSION },
  ],
};

// Overhead extension: seated against an upright pad, one dumbbell in both hands under its top
// plate; the elbows point forward and up and stay put while it lowers behind the head.
const OVERHEAD_BASE: Pose = { ...SEATED, arms: { hand: [0, 0, 0], pole: [0, 0, 1] } };
const overheadKeys = () => {
  const sh = skeleton(OVERHEAD_BASE).arms[0]!.root;
  const e = add(sh, mul(norm([-0.17, 0.96, 0.17]), BODY.upperArm));
  const keys = swing(OVERHEAD_BASE, e, [-0.2, 0.96, 0.08], [-0.25, -0.45, -0.86]);
  return keys;
};
const overheadTricepsExtension: Demo = (() => {
  const keys = overheadKeys();
  return {
    start: keys[0]!,
    via: keys.slice(1, -1),
    end: keys[keys.length - 1]!,
    prop: "goblet-dumbbell",
    gear: [seat(OVERHEAD_BASE), ...backPad(OVERHEAD_BASE, 0.1, 0.85)],
    palm: [
      [-0.6, 0.8, 0],
      [-0.6, 0.8, 0],
    ],
    cues: [
      {
        says: "Sit and hold one dumbbell overhead in both hands, under its top plate, arms straight.",
        source: COACH_OVERHEAD,
        check: (s, t) => (t === 0 ? straightArms(s) : undefined),
      },
      {
        says: "Keep your elbows pointing forward, close to your head, in the same place throughout.",
        source: COACH_OVERHEAD,
        check: (s) => {
          const a = deg(sub(s.arms[0]!.mid, s.arms[0]!.root), [0, 1, 0]);
          return a > 30 ? `upper arm ${f1(a)}° from vertical` : undefined;
        },
      },
      {
        says: "Bend your elbows to lower the dumbbell behind your head, then press it back up.",
        source: COACH_OVERHEAD,
        check: (s, t) => {
          if (t !== 1) return undefined;
          const behind = s.head[2] - barAt(s)[2];
          return behind < 10 ? `dumbbell only ${f1(behind)} behind the head` : undefined;
        },
      },
    ],
  };
})();

// Kickback: hinged forward with a flat back, upper arms along the torso; the forearms hang
// straight down, then the elbows straighten to push the dumbbells back.
const KICK_LEAN = 58;
const kickPose = (elbow: number): Pose => ({ torso: KICK_LEAN, head: -35, hip: ROW_HIP, arms: { abd: 9, flex: -6, turn: 0, elbow }, legs: ROW_LEGS });
const tricepsKickback: Demo = {
  start: kickPose(58),
  end: kickPose(6),
  prop: "dumbbells",
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Hinge forward with your back flat and your head in line with your spine.", source: ACE_KICKBACK, check: (s) => (leanOf(s) < 45 ? `torso only ${f1(leanOf(s))}° forward` : undefined) },
    {
      says: "Hold your upper arm parallel to and close to your torso, and keep it there.",
      source: ACE_KICKBACK,
      check: elbowsAtSides(15),
    },
    {
      says: "Start with the elbow bent so the forearm hangs straight down.",
      source: ACE_KICKBACK,
      check: (s, t) => {
        if (t !== 0) return undefined;
        const a = s.arms[0]!;
        const v = deg(sub(a.end, a.mid), [0, -1, 0]);
        return v > 15 ? `forearm ${f1(v)}° from hanging straight down` : undefined;
      },
    },
    { says: "Straighten your elbow fully to push the dumbbell back, then lower it slowly.", source: ACE_KICKBACK, check: (s, t) => (t === 1 ? straightArms(s) : undefined) },
  ],
};

// --- Raises, flys, rows and shrugs ------------------------------------------------------------

const SL_BB_SHRUG = "StrengthLog, Barbell Shrug: https://www.strengthlog.com/barbell-shrug/";
const SL_DB_SHRUG = "StrengthLog, Dumbbell Shrug: https://www.strengthlog.com/dumbbell-shrug/";
const SL_FLY = "StrengthLog, Dumbbell Chest Fly: https://www.strengthlog.com/dumbbell-chest-fly/";
const SL_FRONT_RAISE = "StrengthLog, Dumbbell Front Raise: https://www.strengthlog.com/dumbbell-front-raise/";
const SL_REAR_FLY = "StrengthLog, Reverse Dumbbell Flyes: https://www.strengthlog.com/reverse-dumbbell-flyes/";
const SL_DB_ROW = "StrengthLog, Dumbbell Row: https://www.strengthlog.com/dumbbell-row/";
const SL_PULLOVER = "StrengthLog, Dumbbell Pullover: https://www.strengthlog.com/dumbbell-pullover/";

/** Keyframes of a nearly straight arm sweeping about the shoulder, from `from` to `to`
 * (torso-frame directions), `reach` from shoulder to grip, the elbow bending toward `pole`. */
function sweep(base: Pose, from: V, to: V, reach: number, pole: V, steps = 4): Pose[] {
  const a = norm(from);
  const b = norm(to);
  const axis = norm(cross(a, b));
  const total = deg(a, b);
  return Array.from({ length: steps + 1 }, (_, i) => ({
    ...base,
    arms: { hand: add(SHOULDER, mul(rot(a, axis, (total * i) / steps), reach)), pole },
  }));
}
const fromKeys = (keys: Pose[]) => ({ start: keys[0]!, via: keys.slice(1, -1), end: keys[keys.length - 1]! });
/** How far the shoulder joints have risen along the spine. */
const shrugOf = (s: Skeleton) => dot(sub(s.arms[0]!.root, s.hip), s.axes.y) - SHOULDER[1];
const softElbows = (lo: number, hi: number) => (s: Skeleton) => {
  const b = elbowBend(s);
  return b < lo || b > hi ? `elbow bent ${f1(b)}°` : undefined;
};

// Shrugs: tall, arms straight; only the shoulders move, straight up.
const SHRUG = 6;
const shrugCues = (source: string, hold: string): Cue[] => [
  { says: hold, source, check: straightArms },
  {
    says: "Lift your shoulders straight up toward your ears, as high as they go.",
    source,
    check: (s, t) => (t === 1 && shrugOf(s) < SHRUG - 0.5 ? `shoulders up only ${f1(shrugOf(s))}` : undefined),
  },
  { says: "Keep your arms straight: the lift comes from your shoulders, not your arms.", source },
  { says: "Pause at the top, then lower your shoulders all the way down.", source },
];
const BAR_SHRUG_ARMS = { abd: 6, flex: 12, turn: 0, elbow: 6 };
const barbellShrug: Demo = {
  start: { torso: 0, head: 0, arms: BAR_SHRUG_ARMS, legs: CURL_LEGS, shrug: 0 },
  end: { torso: 0, head: 0, arms: BAR_SHRUG_ARMS, legs: CURL_LEGS, shrug: SHRUG },
  prop: "barbell",
  palm: [
    [0, 0, -1],
    [0, 0, -1],
  ],
  cues: [...shrugCues(SL_BB_SHRUG, "Hold the bar on straight arms in front of your thighs, overhand."), { says: "The bar stays in front of your thighs.", source: SL_BB_SHRUG, check: barInFront }],
};
const DB_SHRUG_ARMS = { abd: 8, flex: 0, turn: 0, elbow: 6 };
const dumbbellShrug: Demo = {
  start: { torso: 0, head: 0, arms: DB_SHRUG_ARMS, legs: CURL_LEGS, shrug: 0 },
  end: { torso: 0, head: 0, arms: DB_SHRUG_ARMS, legs: CURL_LEGS, shrug: SHRUG },
  prop: "dumbbells",
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    ...shrugCues(SL_DB_SHRUG, "Hold the dumbbells at your sides on straight arms."),
    { says: "Your shoulders go straight up and down, not forward or back.", source: SL_DB_SHRUG },
  ],
};

// Fly: lying on a flat bench, the arms sweep from over the chest out to the sides in a wide
// arc, the elbows slightly bent the whole way.
const FLY_REACH = 59.5; // shoulder to grip: elbows bent about 25°
const FLY_BASE: Pose = { ...FLAT, arms: { hand: [0, 0, 0], pole: [0, 0, 1] } };
const dumbbellFly: Demo = {
  ...fromKeys(sweep(FLY_BASE, [-0.1, 0, 1], [1, 0, -0.08], FLY_REACH, [0.6, -0.2, -0.8])),
  prop: "dumbbells",
  gear: [flatBench({ ...FLAT, arms: { hand: [18, 44, 60], pole: [0, 0, 1] } })],
  palm: [
    [-1, 0, 0],
    [0, 1, 0],
  ],
  cues: [
    { says: "Lie flat on the bench with your whole feet on the ground.", source: SL_FLY },
    { says: "Start with the dumbbells over your chest.", source: SL_FLY, check: (s, t) => (t === 0 && gripHalf(s) > 18 ? `hands ${f1(gripHalf(s))} from the middle` : undefined) },
    { says: "Keep your elbows slightly bent, the same bend the whole way.", source: SL_FLY, check: softElbows(10, 40) },
    {
      says: "Lower the dumbbells out to your sides in a wide arc, as deep as is comfortable.",
      source: SL_FLY,
      check: (s, t) => {
        if (t !== 1) return undefined;
        const h = s.arms[0]!.tip[1] - s.arms[0]!.root[1];
        return h > 5 ? `hands ${f1(h)} above the shoulders at the bottom` : undefined;
      },
    },
    { says: "Tuck your shoulder blades and keep your chest up.", source: SL_FLY },
  ],
};

// Front raise: from in front of the hips to shoulder height, arms straight.
const frontRaise: Demo = {
  start: { torso: 0, head: 0, arms: { abd: 6, flex: 14, turn: 0, elbow: 8 }, legs: CURL_LEGS },
  end: { torso: 0, head: 0, arms: { abd: 6, flex: 90, turn: 0, elbow: 8 }, legs: CURL_LEGS },
  prop: "dumbbells",
  palm: [
    [0, 0, -1],
    [0, -1, 0],
  ],
  cues: [
    { says: "Hold the dumbbells in front of your hips on straight arms, palms facing you.", source: SL_FRONT_RAISE, check: straightArms },
    {
      says: "Lift them forward with straight arms until they're at shoulder height.",
      source: SL_FRONT_RAISE,
      check: (s, t) => {
        if (t !== 1) return undefined;
        const w = s.arms[0]!.end[1] - s.arms[0]!.root[1];
        return Math.abs(w) > 6 ? `wrist ${f1(w)} from shoulder height at the top` : undefined;
      },
    },
    { says: "Lower them with control.", source: SL_FRONT_RAISE },
  ],
};

// Rear delt fly: hinged forward, the arms hang, then rise out to the sides to level with the
// back, a slight bend held in the elbows.
const REAR_LEAN = 72;
const REAR_BASE: Pose = { torso: REAR_LEAN, head: -40, hip: ROW_HIP, legs: ROW_LEGS, arms: { hand: [0, 0, 0], pole: [0, 0, 1] } };
const worldDown = inTorso([0, -1, 0], REAR_LEAN);
const rearDeltFly: Demo = {
  ...fromKeys(sweep(REAR_BASE, add(worldDown, [-0.08, 0, 0]), add([1, 0, 0], mul(worldDown, 0.1)), FLY_REACH, add(mul(worldDown, -0.7), [0.4, 0, 0]))),
  prop: "dumbbells",
  palm: [
    [-1, 0, 0],
    [0, -1, 0],
  ],
  cues: [
    {
      says: "Lean forward by tilting your hips, keeping your spine straight; let the dumbbells hang.",
      source: SL_REAR_FLY,
      check: (s) => (leanOf(s) < 60 ? `torso only ${f1(leanOf(s))}° forward` : undefined),
    },
    { says: "Keep a slight bend in your elbows, the same the whole way.", source: SL_REAR_FLY, check: softElbows(10, 40) },
    {
      says: "Raise your arms out to the sides until they're about level with your body, no higher.",
      source: SL_REAR_FLY,
      check: (s, t) => {
        if (t !== 1) return undefined;
        const a = s.arms[0]!;
        const up = dot(sub(a.tip, a.root), mul(s.axes.z, -1));
        return Math.abs(up) > 10 ? `hand ${f1(up)} off the level of the back` : undefined;
      },
    },
    { says: "Draw your shoulder blades together without shrugging.", source: SL_REAR_FLY },
  ],
};

// One-arm dumbbell row: the right knee and hand on a bench, the left foot on the floor; the
// left arm rows. The back is flat, rising a little toward the shoulders.
const ROW1_LEAN = 76;
const ROW1_BENCH = 45;
const ROW1_HIP: V = [0, 89.5, 0];
const row1Base = (arms: ArmPlace): Pose => ({
  torso: ROW1_LEAN,
  head: -45,
  hip: ROW1_HIP,
  legs: { ankle: [16, BODY.ankle, 6], pole: [0.15, 0, 1] },
  legsR: { ankle: [8, ROW1_BENCH + 8.5, -42], pole: [0, -1, 0.15], pitch: 172 },
  arms,
  armsR: { hand: [0, 0, 0], pole: [0, 0, 1] },
});
/** The right hand flat on the bench under the right shoulder, arm straight. */
function row1Brace(p: Pose): ArmPlace {
  const sh = skeleton(p).arms[1]!.root;
  const on = toTorso(p, [sh[0], ROW1_BENCH + 2, sh[2] + 2]);
  return { hand: [-on[0], on[1], on[2]], pole: [0, 0, -1] };
}
const ROW1_START = row1Base({ hand: belowShoulder(ROW1_LEAN, 61), pole: [0.3, 0, -1] });
const ROW1_END = row1Base({ hand: [22, 20, 14], pole: [0.3, -0.2, -1] });
/** A bench under the right knee and hand. */
function row1Bench(p: Pose): Gear {
  const s = bodyOf(p);
  const knee = s.legs[1]!.mid;
  const back = s.legs[1]!.end[2] - 10; // past the foot, so the shin lies along it
  const front = s.arms[1]!.tip[2] + 10;
  return { kind: "bench", top: [knee[0], ROW1_BENCH - 0.8, (back + front) / 2], size: [30, front - back] };
}
const dumbbellRow: Demo = (() => {
  const start = { ...ROW1_START, armsR: row1Brace(ROW1_START) };
  const end = { ...ROW1_END, armsR: row1Brace(ROW1_END) };
  return {
    start,
    end,
    prop: "dumbbell",
    oneSide: true,
    viewFrom: "left",
    gear: [row1Bench(start)],
    palm: [
      [-1, 0, 0],
      [-1, 0, 0],
    ],
    cues: [
      { says: "Put one knee and the same hand on the bench, the other foot on the floor, back flat.", source: SL_DB_ROW, check: (s) => (leanOf(s) < 65 ? `torso only ${f1(leanOf(s))}° forward` : undefined) },
      { says: "Start with the working arm hanging straight.", source: SL_DB_ROW, check: (s, t) => (t === 0 ? straightArms(s) : undefined) },
      {
        says: "Pull the dumbbell up toward your hip by driving your elbow toward the ceiling, close to your side.",
        source: SL_DB_ROW,
        check: (s, t) => {
          if (t !== 1) return undefined;
          const a = s.arms[0]!;
          const up = dot(sub(a.mid, a.root), mul(s.axes.z, -1));
          return up < 0 ? "elbow below the back at the top" : undefined;
        },
      },
      { says: "Let your shoulder blade slide forward at the bottom and pull it back at the top.", source: SL_DB_ROW },
    ],
  };
})();

// Pullover: lying along a flat bench, one dumbbell in both hands over the chest; it lowers back
// over the head on nearly straight arms.
const PULLOVER_BASE: Pose = { ...FLAT, arms: { hand: [0, 0, 0], pole: [0, 0, 1] } };
const dumbbellPullover: Demo = {
  ...fromKeys(sweep(PULLOVER_BASE, [-0.22, 0, 1], [-0.22, 0.88, 0.47], 61.1, [0.8, 0.2, 0], 3)),
  prop: "goblet-dumbbell",
  gear: [flatBench(PULLOVER_BASE)],
  palm: [
    [-0.6, 0.8, 0],
    [-0.6, 0.2, -0.8],
  ],
  cues: [
    { says: "Lie on the bench and hold the dumbbell over you on almost straight arms.", source: SL_PULLOVER, check: (s, t) => (t === 0 ? straightArms(s) : undefined) },
    { says: "Keep just a slight bend in your elbows the whole way.", source: SL_PULLOVER, check: softElbows(8, 30) },
    {
      says: "Lower the dumbbell back behind your head, then bring it back over your chest along the same arc.",
      source: SL_PULLOVER,
      check: (s, t) => (t === 1 && dot(sub(barAt(s), s.head), s.axes.y) < 0 ? "the dumbbell isn't behind the head" : undefined),
    },
  ],
};

// --- Hanging and bodyweight pulls -------------------------------------------------------------

const SL_PULL_UP = "StrengthLog, Pull-Ups: https://www.strengthlog.com/pull-up/";
const SL_CHIN_UP = "StrengthLog, Chin-Up: https://www.strengthlog.com/chin-up/";
const SL_INVERTED_ROW = "StrengthLog, Inverted Row: https://www.strengthlog.com/inverted-row/";
const SL_HANGING_LEG_RAISE = "StrengthLog, Hanging Leg Raise: https://www.strengthlog.com/hanging-leg-raise/";
const PFIZER_DEAD_HANG = "Pfizer Health Answers, How to Do Dead Hang: https://healthanswers.pfizer.com/physical-activity/strength-muscle/how-to-do-dead-hang";
const LIFE_DEAD_HANG = "Experience Life, The Benefits of the Dead Hang: https://experiencelife.lifetime.life/article/the-benefits-of-the-dead-hang/";

/** Legs hanging straight under a bar, together, toes pointed a little. */
const HANG_LEGS = { flex: 6, abd: -2.5, knee: 4, ankle: 20 };
/** A bar high enough that the hanging feet clear the floor in every pose, centred between the
 * hands; `hold` and the bar's gear for a demo hanging from it. */
function pullUpBar(poses: Pose[], clear = 22): { hold: V; gear: Gear[] } {
  const top = Math.round(
    Math.max(
      ...poses.map((p) => {
        const s = bodyOf(p);
        return s.arms[0]!.tip[1] - Math.min(...s.legs.flatMap((l) => [l.tip[1], l.end[1] - BODY.ankle]));
      }),
    ) + clear, // the model's proportions differ a little from BODY's
  );
  const half = gripHalf(bodyOf(poses[0]!));
  return {
    hold: [half, top, 0],
    gear: [
      { kind: "block", at: [0, top, 0], size: [130, 3, 3] },
      ...[63, -63].map((x): Gear => ({ kind: "block", at: [x, top / 2, 0], size: [5, top, 5] })),
    ],
  };
}
/** The chin: a little above the neck, in front of it. */
const chinOf = (s: Skeleton): V => add(add(s.neck, mul(s.axes.y, 2)), mul(s.axes.z, 6));
const hangCues = (source: string, grip: string, lo: number, hi: number): Cue[] => [
  {
    says: grip,
    source,
    check: (s) => {
      const w = gripHalf(s);
      return w < lo || w > hi ? `hands ${f1(w)} from the middle` : undefined;
    },
  },
  { says: "Start from a hang with your arms fully straight.", source, check: (s, t) => (t === 0 ? straightArms(s) : undefined) },
  {
    says: "Pull yourself up until your chin is over the bar, chest up, looking up at the bar.",
    source,
    check: (s, t) => (t === 1 && chinOf(s)[1] < barAt(s)[1] ? `chin ${f1(barAt(s)[1] - chinOf(s)[1])} below the bar` : undefined),
  },
  { says: "Lower yourself with control until your arms are fully straight again.", source },
];

const PULL_UP_GRIP = 27; // a little wider than the shoulders
const pullUpBottom: Pose = { torso: 0, head: -6, arms: overShoulder(0, PULL_UP_GRIP, [1, -0.3, 0]), legs: HANG_LEGS };
const pullUpTop: Pose = { torso: -10, head: -18, arms: { hand: [PULL_UP_GRIP, 56, 15], pole: [1, -0.7, -0.1] }, legs: { ...HANG_LEGS, flex: 12 } };
const pullUp: Demo = {
  start: pullUpBottom,
  end: pullUpTop,
  prop: "none",
  ...pullUpBar([pullUpBottom, pullUpTop]),
  palm: [
    [0, 0, 1],
    [0, 0, 1],
  ],
  cues: [
    ...hangCues(SL_PULL_UP, "Grip the bar with your palms facing away, a little wider than your shoulders.", 22, 34),
    { says: "Pull your shoulder blades back and down as you rise.", source: SL_PULL_UP },
  ],
};

const CHIN_UP_GRIP = 20; // about shoulder width
const chinUpBottom: Pose = { torso: 0, head: -6, arms: overShoulder(0, CHIN_UP_GRIP, [0.3, -0.3, 1]), legs: HANG_LEGS };
const chinUpTop: Pose = { torso: -10, head: -18, arms: { hand: [CHIN_UP_GRIP, 56, 15], pole: [0.35, -1, 0.5] }, legs: { ...HANG_LEGS, flex: 12 } };
const chinUp: Demo = {
  start: chinUpBottom,
  end: chinUpTop,
  prop: "none",
  ...pullUpBar([chinUpBottom, chinUpTop]),
  palm: [
    [0, 0, -1],
    [0, 0, -1],
  ],
  cues: hangCues(SL_CHIN_UP, "Grip the bar with your palms facing you, about shoulder width.", 16, 26),
};

// Dead hang: still, arms straight, the shoulders gently held down from the ears.
const deadHangPose = (shrug: number): Pose => {
  const arm = overShoulder(0, 22, [1, -0.3, 0]);
  // The hand rides with the shoulder (the grip stays on the bar; the body hangs from it).
  return { torso: 0, head: 0, arms: { ...arm, hand: add(arm.hand, [0, shrug, 0]) }, legs: HANG_LEGS, shrug };
};
const deadHang: Demo = {
  start: deadHangPose(0),
  end: deadHangPose(-1.5),
  prop: "none",
  ...pullUpBar([deadHangPose(0)]),
  palm: [
    [0, 0, 1],
    [0, 0, 1],
  ],
  cues: [
    {
      says: "Grip the bar overhand, thumbs around it, hands about shoulder width.",
      source: PFIZER_DEAD_HANG,
      check: (s) => {
        const w = gripHalf(s);
        return w < 17 || w > 30 ? `hands ${f1(w)} from the middle` : undefined;
      },
    },
    { says: "Hang with your arms straight, neck neutral and body still.", source: PFIZER_DEAD_HANG, check: straightArms },
    {
      says: "Keep gentle tension in your shoulders: draw them away from your ears.",
      source: LIFE_DEAD_HANG,
      check: (s) => (shrugOf(s) > 0.01 ? "shoulders up toward the ears" : undefined),
    },
    { says: "Start with short holds, 5 to 10 seconds, and stop before your grip slips.", source: PFIZER_DEAD_HANG },
  ],
};

// Hanging leg raise: straight legs lifted to hip height or higher, without swinging.
const legRaise = (flex: number, torso: number): Pose => ({ torso, head: 0, arms: overShoulder(torso, 22, [1, -0.3, 0]), legs: { flex, abd: -2.5, knee: 3, ankle: 15 } });
const hangingLegRaise: Demo = {
  start: legRaise(4, 0),
  end: legRaise(100, -12),
  prop: "none",
  ...pullUpBar([legRaise(4, 0), legRaise(100, -12)]),
  palm: [
    [0, 0, 1],
    [0, 0, 1],
  ],
  cues: [
    { says: "Hang from a bar high enough that your legs hang straight, arms straight.", source: SL_HANGING_LEG_RAISE, check: straightArms },
    {
      says: "Keep your legs straight and together.",
      source: SL_HANGING_LEG_RAISE,
      check: (s) => (kneeBend(s) > 10 ? `knee bent ${f1(kneeBend(s))}°` : undefined),
    },
    {
      says: "Without swinging, lift your legs in front of you as high as you can, to hip height or above.",
      source: SL_HANGING_LEG_RAISE,
      check: (s, t) => {
        if (t !== 1) return undefined;
        const l = s.legs[0]!;
        return l.end[1] < l.root[1] - 3 ? `feet ${f1(l.root[1] - l.end[1])} below the hips at the top` : undefined;
      },
    },
    { says: "Lower them with control.", source: SL_HANGING_LEG_RAISE },
  ],
};

// Inverted row: under a bar at about hip height, heels on the floor, the body straight; it
// pivots on the heels as the chest comes up to the bar.
const ROW_BAR_GRIP = 26;
const STRAIGHT_LEGS = { flex: 0, abd: 3, knee: 0, ankle: -10 };
const invertedBottom = (lean: number): Pose => ({ torso: lean, head: 0, arms: overShoulder(lean, ROW_BAR_GRIP, [0.6, -0.4, -1]), legs: STRAIGHT_LEGS });
const invertedTop = (lean: number): Pose => ({ torso: lean, head: 0, arms: onChest(0.7, ROW_BAR_GRIP, [0.5, -0.8, -1]), legs: STRAIGHT_LEGS });
/** How far the grip is above the heels. */
const gripOverHeel = (p: Pose) => {
  const s = bodyOf(p);
  return s.arms[0]!.tip[1] - (s.legs[0]!.heel![1] - BODY.ankle + 2);
};
const INVERTED_LOW = -77;
const INVERTED_BAR = gripOverHeel(invertedBottom(INVERTED_LOW));
/** The lean at the top that keeps the heels on the floor under the same bar. */
const INVERTED_HIGH = (() => {
  let [lo, hi] = [-89, -20];
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (gripOverHeel(invertedTop(mid)) > INVERTED_BAR) hi = mid;
    else lo = mid;
  }
  return (lo + hi) / 2;
})();
const invertedRow: Demo = {
  start: invertedBottom(INVERTED_LOW),
  end: invertedTop(INVERTED_HIGH),
  prop: "none",
  hold: [ROW_BAR_GRIP, INVERTED_BAR, 0],
  gear: [
    { kind: "block", at: [0, INVERTED_BAR, 0], size: [130, 3, 3] },
    ...[63, -63].map((x): Gear => ({ kind: "block", at: [x, INVERTED_BAR / 2, 0], size: [5, INVERTED_BAR, 5] })),
  ],
  palm: [
    [0, 0, 1],
    [0, 0, 1],
  ],
  cues: [
    { says: "Set a bar in a rack low enough to hang under it on straight arms, heels on the floor.", source: SL_INVERTED_ROW, check: (s, t) => (t === 0 ? straightArms(s) : undefined) },
    {
      says: "Grip it overhand, a little wider than your shoulders.",
      source: SL_INVERTED_ROW,
      check: (s) => {
        const w = gripHalf(s);
        return w < 22 || w > 34 ? `hands ${f1(w)} from the middle` : undefined;
      },
    },
    {
      says: "Keep your body straight from heels to head.",
      source: SL_INVERTED_ROW,
      check: (s) => {
        const l = s.legs[0]!;
        const a = deg(mul(s.axes.y, -1), sub(l.end, l.root));
        return a > 10 ? `body bent ${f1(a)}° at the hips` : undefined;
      },
    },
    { says: "Pull yourself up until your chest touches the bar, then lower with control.", source: SL_INVERTED_ROW, check: touches(0.7, 1, "chest") },
  ],
};

// --- Cables -----------------------------------------------------------------------------------

const SL_CLOSE_ROW = "StrengthLog, Cable Close Grip Seated Row: https://www.strengthlog.com/cable-close-grip-seated-row/";
const SL_STRAIGHT_ARM = "StrengthLog, Straight Arm Lat Pulldown: https://www.strengthlog.com/straight-arm-lat-pulldown/";
const SL_FACE_PULL = "StrengthLog, Face Pull: https://www.strengthlog.com/face-pull/";
const SL_CABLE_LATERAL = "StrengthLog, Cable Lateral Raise: https://www.strengthlog.com/cable-lateral-raise/";
const SL_SEATED_CABLE_FLY = "StrengthLog, Seated Cable Chest Fly: https://www.strengthlog.com/seated-cable-chest-fly/";
const SL_STANDING_CABLE_FLY = "StrengthLog, Standing Cable Chest Fly: https://www.strengthlog.com/standing-cable-chest-fly/";
const SL_PUSHDOWN = "StrengthLog, Tricep Pushdown With Bar: https://www.strengthlog.com/tricep-pushdown/";
const SL_OVERHEAD_CABLE = "StrengthLog, Overhead Cable Triceps Extension: https://www.strengthlog.com/overhead-cable-triceps-extension/";
const SL_CABLE_CURL = "StrengthLog, Cable Curl With Bar: https://www.strengthlog.com/cable-curl/";

/** A floor-frame point `ahead` in front of the hips (negative: behind), `y` high, `x` to the
 * figure's left of them. */
const nearHips = (p: Pose, y: number, ahead: number, x = 0): V => {
  const h = bodyOf(p).hip;
  return [h[0] + x, y, h[2] + ahead];
};
/** Standing legs for a forward lean: the lean is a hinge at the hips, so the ankles stay under
 * them, and the ankle angle keeps the feet flat on the floor (leg angles turn with the torso,
 * so a lean on its own would tip the whole figure, toes into the floor). */
function leanLegs(base: Pose, knee: number, abd = 6): LegAngles {
  const at = (flex: number, ankle: number) => skeleton({ ...base, legs: { flex, abd, knee, ankle } }).legs[0]!;
  const solve = (f: (x: number) => number, lo: number, hi: number) => {
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (f(mid) * f(lo) > 0) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  };
  const sk = skeleton({ ...base, legs: { flex: 0, abd, knee, ankle: 0 } });
  const hipZ = sk.legs[0]!.root[2];
  const flex = solve((x) => at(x, 0).end[2] - hipZ, -60, 120);
  const ankle = solve((x) => at(flex, x).tip[1] - at(flex, x).heel![1], -60, 60);
  return { flex: Math.round(flex * 10) / 10, abd, knee, ankle: Math.round(ankle * 10) / 10 };
}
/** A straight arm reaching from the shoulder along a torso-frame direction. */
const reachAlong = (dir: V, pole: V, reach = 61): ArmPlace => ({ hand: add(SHOULDER, mul(norm(dir), reach)), pole });
const leanAt = (when: number, lo: number, hi: number, what: string) => (s: Skeleton, t: number) => {
  if (t !== when) return undefined;
  const a = s.axes.y[2] > 0 ? leanOf(s) : -leanOf(s); // forward +, back -
  return a < lo || a > hi ? `torso ${f1(a)}° ${what}` : undefined;
};

// Close-grip seated row: on the seat, knees slightly bent, sitting upright; leaning slightly
// forward at the start, the narrow handle comes to the lower stomach as the torso leans
// slightly back, elbows close to the body.
const ROW_SEAT_HIP: V = [0, 45, -50];
const SEATED_ROW_LEGS: LegPlant = { ankle: [12, 25, 29], pole: [0.15, 0.3, 1] };
const seatedRowPose = (torso: number, arms: ArmPlace): Pose => ({ torso, head: -torso, hip: ROW_SEAT_HIP, legs: SEATED_ROW_LEGS, arms });
const seatedRowStart = seatedRowPose(10, reachAlong([-0.12, -0.32, 1], [0.4, -0.3, -1]));
const seatedRowEnd = seatedRowPose(-8, { hand: [6, 17, 19.5], pole: [0.6, -0.4, -1] });
const seatedCableRow: Demo = {
  start: seatedRowStart,
  end: seatedRowEnd,
  prop: "none",
  gear: [
    { kind: "cable", pulley: nearHips(seatedRowStart, 22, 110), grip: "v", stack: [0, 0, 1], post: true },
    seat(seatedRowStart),
    { kind: "block", at: [nearHips(seatedRowStart, 0, 0)[0], 12, 11], size: [44, 24, 4] },
  ],
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Attach a narrow handle and sit with a slight bend in your knees.", source: SL_CLOSE_ROW, check: (s) => (kneeBend(s) < 5 || kneeBend(s) > 45 ? `knee bent ${f1(kneeBend(s))}°` : undefined) },
    { says: "Start leaning slightly forward, arms straight.", source: SL_CLOSE_ROW, check: (s, t) => (t === 0 ? (straightArms(s) ?? leanAt(0, 3, 20, "forward at the start")(s, t)) : undefined) },
    {
      says: "Pull the handle toward your lower stomach while leaning slightly back, elbows close to your body.",
      source: SL_CLOSE_ROW,
      check: (s, t) => {
        if (t !== 1) return undefined;
        const lean = leanAt(1, -15, -2, "at the end")(s, t);
        if (lean) return lean;
        return s.arms[0]!.mid[2] > s.arms[0]!.root[2] ? "elbows not behind the shoulders" : undefined;
      },
    },
    { says: "Keep your back straight, then extend your arms and lean forward to return.", source: SL_CLOSE_ROW },
  ],
};

// Straight-arm pulldown: palms away on a bar a little wider than the shoulders, leaning slightly
// forward with the knees bent; the bar pushed down in front on straight arms.
const SAP_LEAN = 20;
const SAP_LEGS = leanLegs({ torso: SAP_LEAN, head: 0, arms: { abd: 0, flex: 0, turn: 0, elbow: 0 }, legs: STAND }, 12);
const sapPose = (flex: number): Pose => ({ torso: SAP_LEAN, head: -15, arms: { abd: 8, flex, turn: 0, elbow: 8 }, legs: SAP_LEGS });
const straightArmPulldown: Demo = {
  start: sapPose(118),
  end: sapPose(12), // the bar stops just in front of the thighs
  prop: "none",
  gear: [{ kind: "cable", pulley: nearHips(sapPose(118), 200, 95), grip: "bar", stack: [0, 0, 1], post: true }],
  palm: [
    [0, -0.3, 1],
    [0, -1, 0.1], // facing down as the arms pass level
    [0, 0, -1],
  ],
  cues: [
    {
      says: "Grip the bar palms away, a little wider than your shoulders.",
      source: SL_STRAIGHT_ARM,
      check: (s) => {
        const w = gripHalf(s);
        return w < 18 || w > 32 ? `hands ${f1(w)} from the middle` : undefined;
      },
    },
    { says: "Lean slightly forward and bend your knees a little.", source: SL_STRAIGHT_ARM, check: (s) => (leanOf(s) < 10 || leanOf(s) > 35 ? `torso ${f1(leanOf(s))}° forward` : kneeBend(s) < 5 ? "knees straight" : undefined) },
    {
      says: "Keeping your arms straight, push the bar down in front of you with your lats.",
      source: SL_STRAIGHT_ARM,
      check: (s, t) => straightArms(s) ?? (t === 1 && barToLeg(s) > 18 ? `bar ${f1(barToLeg(s))} in front of the thighs` : undefined),
    },
  ],
};

// Face pull: a rope on a high pulley, a couple of steps back; overhand on the rope, pulled toward
// the forehead with the elbows high.
const facePullStart: Pose = { torso: -4, head: 0, arms: reachAlong([-0.2, 0.26, 1], [1, -0.3, -0.4]), legs: { flex: 0, abd: 6, knee: 6, ankle: 0 } };
const facePullEnd: Pose = { ...facePullStart, arms: { hand: [15, 66, 6], pole: [1, -0.1, -0.7] } };
const facePull: Demo = {
  start: facePullStart,
  end: facePullEnd,
  prop: "none",
  gear: [{ kind: "cable", pulley: nearHips(facePullStart, 185, 120), stack: [0, 0, 1], post: true }],
  palm: [
    [0, -1, 0],
    [0, -0.4, 1],
  ],
  cues: [
    { says: "Set a rope on a high pulley, grip it overhand and stand a couple of steps back.", source: SL_FACE_PULL, check: (s, t) => (t === 0 ? straightArms(s) : undefined) },
    {
      says: "Pull the rope toward your forehead, elbows held high.",
      source: SL_FACE_PULL,
      check: (s, t) => {
        if (t !== 1) return undefined;
        const a = s.arms[0]!;
        if (a.mid[1] < a.root[1] - 6) return "elbows below shoulder height";
        const fh = s.head[1] + 4;
        return Math.abs(a.tip[1] - fh) > 12 ? `hands ${f1(a.tip[1] - fh)} from forehead height` : undefined;
      },
    },
    { says: "Let your forearms rotate up as you pull, then return under control.", source: SL_FACE_PULL },
  ],
};

// Cable lateral raise: a handle on the low pulley, standing close to it (on the right), raised
// out to the side until the upper arm is horizontal.
// The free arm hangs relaxed at its side; the working hand starts across the front of the body,
// in front of the hips rather than against them.
const CABLE_LATERAL_BASE: Pose = { torso: 0, head: 0, arms: { hand: [0, 0, 0], pole: [0, 0, 1] }, armsR: { abd: 7, flex: 3, turn: 0, elbow: 8 }, legs: { flex: 0, abd: 6, knee: 4, ankle: 0 } };
const cableLateralRaise: Demo = {
  ...fromKeys(sweep(CABLE_LATERAL_BASE, [-0.2, -1, 0.85], [1, 0.02, 0.15], 59.5, [0, 0.4, -1])),
  prop: "none",
  oneSide: true,
  viewFrom: "left", // the working arm is the left
  palmR: [-1, 0, 0],
  gear: [{ kind: "cable", pulley: nearHips(CABLE_LATERAL_BASE, 12, 16, -52), grip: "left", stack: [-1, 0, 0] }],
  palm: [
    [-0.6, 0, 0.6],
    [0, -1, 0],
  ],
  cues: [
    { says: "Grip the handle on the low pulley and stand close to it.", source: SL_CABLE_LATERAL },
    {
      says: "Lift your arm out to the side until your upper arm is horizontal, then lower it under control.",
      source: SL_CABLE_LATERAL,
      check: (s, t) => {
        if (t !== 1) return undefined;
        const a = s.arms[0]!;
        const up = deg(sub(a.mid, a.root), s.axes.y);
        return Math.abs(up - 90) > 10 ? `upper arm ${f1(up - 90)}° from horizontal at the top` : undefined;
      },
    },
  ],
};

// Seated cable fly: on an upright bench between two pulleys at chest height; neutral grip,
// elbows slightly bent, the arms brought together in front of the chest.
const SEATED_FLY = { ...SEATED, arms: { hand: [0, 0, 0] as V, pole: [0, 0, 1] as V } };
/** The two columns, one each side and `out` from the middle, `y` high, a little behind the shoulders. */
const twoCables = (p: Pose, y: number, back = -8, out = 78): Gear[] => [
  // Slim posts, so the side view sees past the near one.
  { kind: "cable", pulley: nearHips(p, y, back, out), grip: "left", stack: [1, 0, 0], post: true },
  { kind: "cable", pulley: nearHips(p, y, back, -out), grip: "right", stack: [-1, 0, 0], post: true },
];
const softFly = { says: "Keep your elbows slightly bent, the same the whole way.", check: softElbows(10, 40) };
const cableFly: Demo = {
  ...fromKeys(sweep(SEATED_FLY, [1, 0.02, -0.12], [-0.24, 0, 0.97], 59.5, [0.3, -0.6, -0.8])),
  prop: "none",
  gear: [seat(SEATED_FLY), ...backPad(SEATED_FLY, 0.1, 1), ...twoCables(SEATED_FLY, 118)],
  palm: [
    [0, 0, 1],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Sit against an upright backrest between two pulleys at chest height, a handle in each hand, neutral grip.", source: SL_SEATED_CABLE_FLY },
    { ...softFly, source: SL_SEATED_CABLE_FLY },
    {
      says: "Bring your arms together in front of your chest, pause, then lower with control.",
      source: SL_SEATED_CABLE_FLY,
      check: (s, t) => (t === 1 && gripHalf(s) > 12 ? `hands ${f1(gripHalf(s))} from the middle at the end` : undefined),
    },
  ],
};

// Crossover (standing cable fly): handles on the top pulleys, a step forward and a slight lean;
// the handles pushed forward until they meet in front of the body.
const CROSSOVER_BASE: Pose = { torso: 15, head: -10, arms: { hand: [0, 0, 0], pole: [0, 0, 1] }, legs: leanLegs({ torso: 15, head: 0, arms: { abd: 0, flex: 0, turn: 0, elbow: 0 }, legs: STAND }, 8, 7) };
const cableCrossover: Demo = {
  ...fromKeys(sweep(CROSSOVER_BASE, [1, 0.42, -0.12], [-0.24, -0.45, 0.86], 59.5, [0.3, -0.5, -1])),
  prop: "none",
  gear: twoCables(CROSSOVER_BASE, 205, -20),
  palm: [
    [0, -0.3, 1],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Grip the handles on the top pulleys, step forward and lean slightly forward.", source: SL_STANDING_CABLE_FLY, check: (s) => (leanOf(s) < 8 || leanOf(s) > 30 ? `torso ${f1(leanOf(s))}° forward` : undefined) },
    { ...softFly, source: SL_STANDING_CABLE_FLY },
    {
      says: "Push the handles forward until they meet in front of your body, then let them go back with control.",
      source: SL_STANDING_CABLE_FLY,
      check: (s, t) => (t === 1 && gripHalf(s) > 12 ? `hands ${f1(gripHalf(s))} from the middle at the end` : undefined),
    },
  ],
};

// Pushdown: facing a high cable, an overhand bar starting at upper-chest level, elbows close to
// the sides; pushed straight down until the arms are fully straight.
const PUSHDOWN_LEGS = leanLegs({ torso: 8, head: 0, arms: { abd: 0, flex: 0, turn: 0, elbow: 0 }, legs: STAND }, 6);
const pushdownPose = (elbow: number): Pose => ({ torso: 8, head: 0, arms: { abd: 5, flex: 13, turn: 0, elbow }, legs: PUSHDOWN_LEGS });
const tricepsPushdown: Demo = {
  start: pushdownPose(128),
  end: pushdownPose(6),
  prop: "none",
  gear: [{ kind: "cable", pulley: nearHips(pushdownPose(128), 205, 34), grip: "bar", stack: [0, 0, 1], post: true }],
  palm: [
    [0, -1, 0.3],
    [0, -0.3, -1], // overhand all the way down
  ],
  cues: [
    {
      says: "Facing the machine, grip the bar overhand at upper-chest level, elbows bent and close to your sides.",
      source: SL_PUSHDOWN,
      check: (s, t) => elbowsAtSides(15)(s) ?? (t === 0 && s.arms[0]!.tip[1] < s.arms[0]!.root[1] - 22 ? `bar ${f1(s.arms[0]!.root[1] - s.arms[0]!.tip[1])} below the shoulders at the start` : undefined),
    },
    { says: "Keep your back straight; if you lean, lean from the hips.", source: SL_PUSHDOWN },
    { says: "Push the bar straight down until your arms are fully extended.", source: SL_PUSHDOWN, check: (s, t) => (t === 1 ? straightArms(s) : undefined) },
  ],
};

// Overhead cable extension: a rope on the low pulley, back to the machine, a slight forward lean
// from the hips; from the rope behind the head, upper arms by the ears, to arms extended but not
// locked out.
const OVERHEAD_CABLE_BASE: Pose = { torso: 14, head: -12, arms: { hand: [0, 0, 0], pole: [0, 0, 1] }, legs: leanLegs({ torso: 14, head: 0, arms: { abd: 0, flex: 0, turn: 0, elbow: 0 }, legs: STAND }, 10) };
const overheadCableKeys = (() => {
  const sh = skeleton(OVERHEAD_CABLE_BASE).arms[0]!.root;
  const up = rot(norm([0, 0.93, 0.3]), [1, 0, 0], OVERHEAD_CABLE_BASE.torso);
  const e = add(sh, mul(up, BODY.upperArm));
  // Not locked out at the top: the forearm stops a little short of the upper arm's line.
  const top = rot(norm([-0.22, 0.97, 0]), [1, 0, 0], OVERHEAD_CABLE_BASE.torso);
  return swing(OVERHEAD_CABLE_BASE, e, rot(norm([-0.15, -0.5, -0.85]), [1, 0, 0], OVERHEAD_CABLE_BASE.torso), top);
})();
const overheadCableTricepsExtension: Demo = {
  ...fromKeys(overheadCableKeys),
  prop: "none",
  gear: [{ kind: "cable", pulley: nearHips(OVERHEAD_CABLE_BASE, 15, -150) }],
  palm: [
    [-1, 0.3, 0],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Set a rope on the low pulley, stand with your back to it and lean slightly forward from the hips.", source: SL_OVERHEAD_CABLE, check: (s) => (leanOf(s) < 8 || leanOf(s) > 30 ? `torso ${f1(leanOf(s))}° forward` : undefined) },
    {
      says: "Start with the rope behind your head, upper arms next to your ears.",
      source: SL_OVERHEAD_CABLE,
      check: (s) => {
        const a = deg(sub(s.arms[0]!.mid, s.arms[0]!.root), s.axes.y);
        return a > 30 ? `upper arm ${f1(a)}° off the line of the torso` : undefined;
      },
    },
    {
      says: "Straighten your elbows until your arms are extended, but not locked out.",
      source: SL_OVERHEAD_CABLE,
      check: (s, t) => (t === 1 && (elbowBend(s) > 30 || elbowBend(s) < 5) ? `elbow bent ${f1(elbowBend(s))}° at the top` : undefined),
    },
  ],
};

// Cable curl: a bar on the low pulley, underhand at about shoulder width, a step back; the
// upper arms still as it curls up.
const cableCurl: Demo = {
  start: BAR_CURL_START,
  end: curlPose(142, 8),
  prop: "none",
  gear: [{ kind: "cable", pulley: nearHips(BAR_CURL_START, 12, 45), grip: "bar", stack: [0, 0, 1], post: true }],
  palm: [
    [0, 0, 1],
    [0, 0.3, -1],
  ],
  cues: [
    {
      says: "Grip the bar on the low pulley underhand, hands about shoulder width, and take a step back.",
      source: SL_CABLE_CURL,
      check: (s) => {
        const w = gripHalf(s);
        return w < 14 || w > 26 ? `hands ${f1(w)} from the middle` : undefined;
      },
    },
    { says: "Keep your upper arms still as you curl the bar up, then lower it under control.", source: SL_CABLE_CURL, check: (s, t) => elbowsAtSides(15)(s) ?? curledUp(s, t) },
  ],
};

// --- Core, carries and full body --------------------------------------------------------------

const SL_SIT_UP = "StrengthLog, Sit-Up: https://www.strengthlog.com/sit-up/";
const SL_PLANK = "StrengthLog, Plank: https://www.strengthlog.com/plank/";
const SL_SIDE_PLANK = "StrengthLog, Side Plank: https://www.strengthlog.com/side-plank/";
const SL_CABLE_CRUNCH = "StrengthLog, Cable Crunch: https://www.strengthlog.com/cable-crunch/";
const SL_WOOD_CHOP = "StrengthLog, Cable Machine Wood Chop (High to Low): https://www.strengthlog.com/cable-machine-wood-chop-high-to-low/";
const SL_FARMERS_WALK = "StrengthLog, Farmers Walk: https://www.strengthlog.com/farmers-walk/";
const LIFE_ONE_ARM_CARRY = "Experience Life, How to Do a Kettlebell Carry (one-arm carry): https://experiencelife.lifetime.life/article/break-it-down-how-to-do-a-kettlebell-carry/";
const CF_WALL_BALL = "CrossFit, The Wall-Ball Shot: https://www.crossfit.com/essentials/the-wall-ball";

const NO_ARMS = { abd: 0, flex: 0, turn: 0, elbow: 0 };
/** Body in one line from head to heels: how far the hips bend off it, either way. */
const hipBendOff = (s: Skeleton) => {
  const l = s.legs[0]!;
  return deg(mul(s.axes.y, -1), sub(l.end, l.root));
};
/** The torso-frame point of a figure-frame point, for any lean, roll, twist and bend of the spine. */
const intoTorso = (p: Pose, w: V): V => {
  const s = skeleton(p);
  const d = sub(w, add(s.chest, mul(s.axes.y, -BODY.torso)));
  return [dot(d, s.axes.x), dot(d, s.axes.y), dot(d, s.axes.z)];
};
/** The right arm's own frame mirrors x: a point for the right hand, given in the left's. */
const mirrorX = (v: V): V => [-v[0], v[1], v[2]];

// Plank: on the forearms and toes, elbows under the shoulders, one straight line head to heels.
const PLANK_LEGS = { flex: 0, abd: 3, knee: 0, ankle: 0 };
const PLANK_BODY = (lean: number): Pose => ({ torso: lean, head: 0, arms: NO_ARMS, legs: PLANK_LEGS });
/** The lean that puts the shoulders an upper arm (and an elbow's thickness) over the toes. */
const PLANK_LEAN = (() => {
  let [lo, hi] = [60, 90];
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    const s = skeleton(PLANK_BODY(mid));
    if (s.arms[0]!.root[1] - s.legs[0]!.tip[1] > BODY.upperArm + 3) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
})();
/** Forearms flat on the floor: the elbow straight under the shoulder, the forearm toward the head. */
function onForearm(p: Pose, side: 0 | 1): ArmPlace {
  const s = skeleton(p);
  const sh = s.arms[side]!.root;
  const elbow = add(sh, [0, -BODY.upperArm, 0]);
  const ahead = norm(flat(s.axes.y));
  const hand = add(elbow, mul(ahead, BODY.forearm + BODY.hand / 2)); // the hand point is the grip
  const local = intoTorso(p, hand);
  // The elbow bends back from the hand and down to the floor.
  const pw = sub([0, -1, 0], mul(ahead, 0.4));
  const pole: V = [dot(pw, s.axes.x), dot(pw, s.axes.y), dot(pw, s.axes.z)];
  return { hand: side ? mirrorX(local) : local, pole: side ? mirrorX(pole) : pole };
}
const plankPose: Pose = (() => {
  const p = PLANK_BODY(PLANK_LEAN);
  return { ...p, head: -8, arms: onForearm(p, 0) };
})();
const plank: Demo = {
  start: plankPose,
  end: plankPose,
  prop: "none",
  ground: true,
  hands: "flat",
  toes: true,
  palm: [
    [0, -1, 0],
    [0, -1, 0],
  ],
  cues: [
    {
      says: "Rest on your elbows and feet, elbows directly under your shoulders.",
      source: SL_PLANK,
      check: (s) => {
        const a = s.arms[0]!;
        const off = len(flat(sub(a.mid, a.root)));
        return off > 6 ? `elbow ${f1(off)} from under the shoulder` : undefined;
      },
    },
    { says: "Make a straight line from head to heels: don't let your hips drop or rise.", source: SL_PLANK, check: (s) => (hipBendOff(s) > 8 ? `hips bent ${f1(hipBendOff(s))}° off the line` : undefined) },
    { says: "Brace your stomach as if about to take a punch, and hold.", source: SL_PLANK },
  ],
};

// Side plank: on the left forearm, feet stacked (Grant's call: StrengthLog staggers them, the
// top foot in front), straight from head to feet.
// The legs drawn together so the feet rest one on the other.
const SIDE_PLANK_BODY = (roll: number): Pose => ({ torso: 0, roll, head: 0, arms: NO_ARMS, legs: { flex: 0, abd: -3, knee: 0, ankle: 0 } });
const SIDE_PLANK_ROLL = (() => {
  let [lo, hi] = [60, 90];
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    const s = skeleton(SIDE_PLANK_BODY(mid));
    const feet = s.legs[0]!.end[1];
    if (s.arms[0]!.root[1] - feet > BODY.upperArm + 1) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
})();
const sidePlankPose: Pose = (() => {
  const p = SIDE_PLANK_BODY(SIDE_PLANK_ROLL);
  // The top hand rests on the top hip.
  return { ...p, arms: onForearm(p, 0), armsR: { hand: [17, 4, 4], pole: [1, 0, -0.6] } };
})();
const sidePlank: Demo = {
  start: sidePlankPose,
  end: sidePlankPose,
  prop: "none",
  ground: true,
  hands: "flat",
  palm: [
    [0, -1, 0],
    [0, -1, 0],
  ],
  cues: [
    {
      says: "Lie on your side, leaning on one elbow.",
      source: SL_SIDE_PLANK,
      check: (s) => {
        const a = s.arms[0]!;
        const off = len(flat(sub(a.mid, a.root)));
        return off > 6 ? `elbow ${f1(off)} from under the shoulder` : undefined;
      },
    },
    { says: "Lift your hips and hold a straight line from your head to your feet, core braced.", source: SL_SIDE_PLANK, check: (s) => (hipBendOff(s) > 10 ? `hips bent ${f1(hipBendOff(s))}° off the line` : undefined) },
  ],
};

// Sit-up: lying on the back, knees bent about 90°, feet anchored, hands in front of the chest;
// the torso curls up and forward as far as it goes.
const SIT_UP_LEGS: LegPlant = { ankle: [11, BODY.ankle, 52], pole: [0.1, 1, 0.3] };
const SIT_UP_HANDS: ArmPlace = { hand: [6, 30, 20], pole: [1, -0.4, -0.2] };
/** `hip` drops as the figure sits up off its back: the skeleton's hip joints are nearer the seat than the back. */
const sitUpPose = (torso: number, head: number, hip: number): Pose => ({ torso, head, hip: [0, hip, 0], legs: SIT_UP_LEGS, arms: SIT_UP_HANDS });
const sitUp: Demo = {
  start: sitUpPose(-86, 4, 4),
  via: [sitUpPose(-40, -18, 0)],
  end: sitUpPose(12, -12, -3.5),
  prop: "none",
  ground: true,
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    {
      says: "Lie on your back, knees bent to about 90°, feet anchored under something, hands in front of your chest.",
      source: SL_SIT_UP,
      check: (s) => (kneeBend(s) < 70 || kneeBend(s) > 110 ? `knee bent ${f1(kneeBend(s))}°` : undefined),
    },
    {
      says: "Lift your upper body with your abs, bending forward as far as you can.",
      source: SL_SIT_UP,
      check: (s, t) => {
        if (t === 0 && s.axes.y[1] > 0.2) return "not lying back at the start";
        return t === 1 && s.axes.y[2] < 0 ? "torso not past upright at the top" : undefined;
      },
    },
    { says: "Then lower back to the start.", source: SL_SIT_UP },
  ],
};

// Cable crunch: kneeling a few feet from a high pulley, facing it, the rope at either side of
// the head; the upper body bends forward by the abs, the hips staying put.
// Kneeling with the toes tucked under: the foot stands on the balls of the toes.
const KNEEL_LEGS: LegPlant = { ankle: [11, BODY.ankle + BODY.ball * Math.sin((75 * Math.PI) / 180), -41], pole: [0.1, -0.2, 1], pitch: 75 };
const KNEEL_HIP: V = [0, 49, -1];
const crunchPose = (torso: number): Pose => ({ torso, head: torso / 4, hip: KNEEL_HIP, legs: KNEEL_LEGS, arms: { hand: [12, 68, 13], pole: [0.2, -1, 0.6] } });
const cableCrunch: Demo = {
  start: crunchPose(10),
  end: crunchPose(64),
  prop: "none",
  ground: true,
  gear: [{ kind: "cable", pulley: nearHips(crunchPose(10), 205, 130), stack: [0, 0, 1], post: true, rope: 34 }],
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Fasten a rope high on the pulley and kneel a few feet away, facing it.", source: SL_CABLE_CRUNCH, check: (s) => (kneeBend(s) < 70 ? `knee bent only ${f1(kneeBend(s))}°` : undefined) },
    {
      says: "Hold the rope on either side of your head the whole way.",
      source: SL_CABLE_CRUNCH,
      check: (s) => {
        const d = len(sub(s.arms[0]!.tip, s.head));
        return d > 18 ? `hand ${f1(d)} from the head` : undefined;
      },
    },
    { says: "Bend your upper body forward by contracting your abs, then return with control.", source: SL_CABLE_CRUNCH, check: (s, t) => (t === 1 && leanOf(s) < 55 ? `torso only ${f1(leanOf(s))}° forward` : undefined) },
  ],
};

// Wood chop, high to low: side-on to a high pulley (on the right), the handle in both hands;
// almost straight arms sweep it diagonally down across the body as the torso turns.
const CHOP_LEGS: LegPlant = { ankle: [24, BODY.ankle, 0], pole: [0.4, 0, 1], toeOut: 12 };
/** Where both hands meet on one handle, along a torso-frame direction from between the
 * shoulders, the arms nearly straight (each reaches `reach` from its shoulder). */
const meetAt = (dir: V, reach = 60.4): V => add([0, SHOULDER[1], 0], mul(norm(dir), Math.sqrt(reach * reach - SHOULDER[0] * SHOULDER[0])));
/** Both hands on the one handle, side by side at a torso-frame point. */
const bothHands = (p: Pose, at: V): Pose => ({
  ...p,
  arms: { hand: add(at, [4, 0, 0]), pole: [0.5, -0.8, -0.3] },
  armsR: { hand: mirrorX(add(at, [-4, 0, 0])), pole: [0.5, -0.8, -0.3] },
});
const chopPose = (twist: number, at: V, torso: number): Pose => bothHands({ torso, twist, head: 0, hip: [0, 86, 0], legs: CHOP_LEGS, arms: NO_ARMS }, at);
const CHOP_START = chopPose(-50, meetAt([0, 0.62, 0.78]), 0);
const cableWoodchopper: Demo = {
  start: CHOP_START,
  end: chopPose(40, meetAt([0, -0.76, 0.65]), 14),
  prop: "none",
  viewFrom: "left",
  gear: [{ kind: "cable", pulley: nearHips(CHOP_START, 200, 40, -80), grip: "right", stack: [-1, 0, 0] }],
  palm: [
    [-0.5, 0, 1],
    [0.4, -1, 0.1], // facing down as the arm passes level
    [0, -0.3, -1],
  ],
  palmR: [
    [-0.5, 0, 1],
    [0, -0.3, -1],
  ],
  cues: [
    { says: "Fasten a handle as high as it goes, grip it with both hands and stand side-on to the pulley.", source: SL_WOOD_CHOP },
    { says: "Keep your arms almost straight.", source: SL_WOOD_CHOP, check: (s) => (elbowBend(s) > 35 ? `elbow bent ${f1(elbowBend(s))}°` : undefined) },
    {
      says: "Sweep the handle diagonally down across your body, like chopping, then return under control.",
      source: SL_WOOD_CHOP,
      check: (s, t) => {
        if (t === 0 && barAt(s)[1] < s.neck[1]) return "hands not above the shoulders at the start";
        if (t === 1 && barAt(s)[0] < s.hip[0]) return "hands not across to the far side at the end";
        return undefined;
      },
    },
  ],
};

// Carries: walking in place, short steps, standing tall. Keys: the left heel down, passing on
// the left, the right heel down, passing on the right, and round again.
const stride = (front: number, back: number) => ({
  strike: { flex: front, abd: 3, knee: 3, ankle: 8 },
  push: { flex: -back, abd: 3, knee: 12, ankle: -12 },
  stance: { flex: 0, abd: 3, knee: 5, ankle: 0 },
  swing: { flex: front * 0.9, abd: 3, knee: 40, ankle: 4 },
});
function walk(base: Omit<Pose, "legs">, front = 16, back = 12): Pick<Demo, "start" | "via" | "end"> {
  const w = stride(front, back);
  const at = (l: object, r: object): Pose => ({ ...base, legs: l as Pose["legs"], legsR: r as Pose["legs"] });
  const a = at(w.strike, w.push);
  return { start: a, via: [at(w.stance, w.swing), at(w.push, w.strike), at(w.swing, w.stance)], end: a };
}
const CARRY_ARMS = { abd: 7, flex: 2, turn: 0, elbow: 4 };
const tallCue = (source: string) => ({
  says: "Keep your body straight, without leaning forward.",
  source,
  check: (s: Skeleton) => (leanOf(s) > 6 ? `torso ${f1(leanOf(s))}° forward` : undefined),
});
const farmersCarry: Demo = {
  ...walk({ torso: 1, head: 0, arms: CARRY_ARMS }),
  prop: "dumbbells",
  ground: true,
  cycle: true,
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Grip the handles, brace your core slightly and lift the weights.", source: SL_FARMERS_WALK },
    tallCue(SL_FARMERS_WALK),
    { says: "Walk forward in small steps, taking longer strides as you speed up.", source: SL_FARMERS_WALK },
    { says: "Lower the weights in a controlled way at the end.", source: SL_FARMERS_WALK },
  ],
};
const suitcaseCarry: Demo = {
  ...walk({ torso: 1, head: 0, arms: { ...CARRY_ARMS, abd: 13 }, armsR: { abd: 6, flex: 4, turn: 0, elbow: 10 } }),
  prop: "kettlebell-carry",
  ground: true,
  cycle: true,
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Carry a weight in one hand only, at your side.", source: LIFE_ONE_ARM_CARRY },
    {
      says: "Stand tall and brace your core: don't let the weight pull you into a side bend.",
      source: LIFE_ONE_ARM_CARRY,
      check: (s) => {
        const tip = Math.abs(s.arms[0]!.root[1] - s.arms[1]!.root[1]);
        return tip > 2 ? `shoulders ${f1(tip)} apart in height` : undefined;
      },
    },
    { says: "Take small, quick steps, heel to toe, then set the weight down with control.", source: LIFE_ONE_ARM_CARRY },
  ],
};

// Wall-ball shot: from the bottom of a front squat, the ball low at the chest with the elbows
// down; the legs drive up, the hips and knees extend, and the arms push the ball up to the target.
const WALL_BALL_RACK: ArmPlace = { hand: [12, 30, 24], pole: [0.25, -1, 0] };
const WALL_BALL_LEGS = GOBLET_STANCE;
/** Where the wall's face is, an arm's length or so in front. */
const WALL_BALL_FACE = 71;
const wallBallBottom: Pose = { torso: 24, head: -18, hip: [0, 38, -14], arms: WALL_BALL_RACK, legs: WALL_BALL_LEGS };
const wallBallMid: Pose = { torso: 6, head: -10, hip: [0, 80, -3], arms: { hand: [12, 52, 26], pole: [0.4, -1, 0] }, legs: WALL_BALL_LEGS };
const wallBallTop: Pose = { torso: -2, head: -20, hip: [0, 90.7, 1], arms: { hand: [12, 99, 17], pole: [1, -0.4, 0] }, legs: WALL_BALL_LEGS };
// One loop: drive up out of the squat, release, the ball flies to the target and back while the
// arms stay up, catch, and straight back down into the squat (and round again).
const WALL_BALL_TARGET: V = (() => {
  const h = bodyOf(wallBallTop).hip;
  return [h[0], 274, WALL_BALL_FACE - 12]; // 9 feet up, the ball touching the wall
})();
const wallBall: Demo = {
  start: wallBallBottom,
  via: [wallBallMid, wallBallTop, wallBallTop, wallBallTop, wallBallMid],
  end: wallBallBottom,
  cycle: true,
  flight: { from: 2 / 6, to: 4 / 6, at: WALL_BALL_TARGET },
  prop: "medicine-ball",
  gear: [{ kind: "wall", z: WALL_BALL_FACE + 4, height: 300, from: 215 }],
  palm: [
    [-1, 0, 0.3],
    [-1, 0, 0.3],
  ],
  cues: [
    {
      says: "Start in the bottom of a front squat, feet flat, hip crease below the tops of the knees.",
      source: CF_WALL_BALL,
      check: (s, t) => (t === 0 && s.hip[1] > s.legs[0]!.mid[1] ? `hips ${f1(s.hip[1] - s.legs[0]!.mid[1])} above the knees` : undefined),
    },
    { says: "Hold the ball low at your chest, cradled in your hands, elbows down.", source: CF_WALL_BALL, check: (s, t) => (t === 0 && s.arms[0]!.mid[1] > s.arms[0]!.end[1] ? "elbows above the hands" : undefined) },
    {
      says: "Drive up with your legs, fully extend your hips and legs, and push the ball up to the target, 9 to 10 feet high.",
      source: CF_WALL_BALL,
      check: (s, t) => (t === 0.5 && kneeBend(s) > 15 ? `knee still bent ${f1(kneeBend(s))}° at the top` : undefined),
    },
    { says: "Catch it as it rebounds and go straight down into the next squat.", source: CF_WALL_BALL },
  ],
};

// --- Machines ---------------------------------------------------------------------------------

// One generic look for every machine (Grant, 2026-12-17): seats, pads, platforms and handles on
// lever arms, never one maker's machine. Machines differ in real gyms anyway; a later pass can
// model any that reads badly.
const SL_LEG_PRESS = "StrengthLog, Leg Press: https://www.strengthlog.com/leg-press/";
const SL_HACK_SQUAT = "StrengthLog, Hack Squat: https://www.strengthlog.com/hack-squat/";
const AOM_LEG_EXTENSION = "The Art of Manliness, Leg Extension: https://www.artofmanliness.com/health-fitness/fitness/how-to-do-leg-extensions";
const AOM_LEG_PRESS = "The Art of Manliness, Leg Press: https://www.artofmanliness.com/health-fitness/fitness/leg-press/";
const LEGION_LEG_CURL = "Legion, Leg Curl: https://legionathletics.com/leg-curl";
const SL_LEG_EXTENSION = "StrengthLog, Leg Extension: https://www.strengthlog.com/leg-extension/";
const SL_SEATED_LEG_CURL = "StrengthLog, Seated Leg Curl: https://www.strengthlog.com/seated-leg-curl/";
const SL_LYING_LEG_CURL = "StrengthLog, Lying Leg Curl: https://www.strengthlog.com/lying-leg-curl/";
const SL_STANDING_CALF = "StrengthLog, Standing Calf Raise: https://www.strengthlog.com/standing-calf-raise/";
const SL_SEATED_CALF = "StrengthLog, Seated Calf Raise: https://www.strengthlog.com/seated-calf-raise/";
const SL_ABDUCTION = "StrengthLog, Hip Abduction Machine: https://www.strengthlog.com/hip-abduction-machine/";
const SL_ADDUCTION = "StrengthLog, Hip Adduction Machine: https://www.strengthlog.com/hip-adduction-machine/";
const SL_KICKBACK_MACHINE = "StrengthLog, Machine Glute Kickback: https://www.strengthlog.com/machine-glute-kickback/";
const SL_MACHINE_CHEST = "StrengthLog, Machine Chest Press: https://www.strengthlog.com/machine-chest-press/";
const SL_SMITH_BENCH = "StrengthLog, Smith Machine Bench Press: https://www.strengthlog.com/smith-machine-bench-press/";
const SL_MACHINE_FLY = "StrengthLog, Machine Chest Fly: https://www.strengthlog.com/machine-chest-fly/";
const SL_MACHINE_SHOULDER = "StrengthLog, Machine Shoulder Press: https://www.strengthlog.com/machine-shoulder-press/";
const SL_REVERSE_FLY = "StrengthLog, Reverse Machine Fly: https://www.strengthlog.com/reverse-machine-fly/";
const SL_LAT_PULLDOWN = "StrengthLog, Machine Lat Pulldown: https://www.strengthlog.com/machine-lat-pulldown/";
const SL_MACHINE_ROW = "StrengthLog, Seated Machine Row: https://www.strengthlog.com/seated-machine-row/";
const GGR_T_BAR = "Garage Gym Reviews, T-Bar Row: https://garagegymreviews.com/t-bar-row";
const SL_T_BAR = "StrengthLog, T-Bar Row: https://www.strengthlog.com/t-bar-row/";
const SL_ASSISTED_PULL_UP = "StrengthLog, Assisted Pull-Up: https://www.strengthlog.com/assisted-pull-up/";
const SL_MACHINE_CURL = "StrengthLog, Machine Biceps Curl: https://www.strengthlog.com/machine-bicep-curl/";
const SL_BAR_MUSCLE_UP = "StrengthLog, Bar Muscle-Up: https://www.strengthlog.com/bar-muscle-up/";
const GYMSHARK_MUSCLE_UP = "Gymshark, How to Do a Muscle-Up: https://www.gymshark.com/blog/article/how-to-do-a-muscle-up";
const SL_DIP = "StrengthLog, Bar Dips: https://www.strengthlog.com/bar-dip/";
const PHYSITRACK_SEATED_DIP = "Physitrack, Seated Triceps Dip Machine: https://us.physitrack.com/home-exercise-video/seated-triceps-dip-machine";
const SL_MACHINE_CRUNCH = "StrengthLog, Machine Crunch: https://www.strengthlog.com/machine-crunch/";

/** For a `frame: "pose"` demo: a point in its poses' frame as a point where gear is placed. */
const inFrame = (start: Pose) => {
  const a = skeleton(start).legs[0]!.end;
  return (v: V): V => [v[0] - a[0], v[1], v[2] - a[2]];
};
/** A block from a to b (the same x), w wide and h thick: a rail, a frame member, a pad. */
function beam(a: V, b: V, w: number, h: number): Gear {
  const d = sub(b, a);
  const l = Math.hypot(d[1], d[2]);
  return { kind: "block", at: lerpV(a, b, 0.5), size: [w, h, l], tilt: (Math.atan2(-d[1], d[2]) * 180) / Math.PI };
}
/** A machine seat under the hips and a back pad along the torso on a post, for a `frame: "pose"` demo. */
function machineSeat(p: Pose, map: (v: V) => V, back = true): Gear[] {
  const s = skeleton(p);
  const hip = map(s.hip);
  const gear: Gear[] = [{ kind: "bench", top: [hip[0], hip[1] - BACK, hip[2] - 4], size: [32, 36] }];
  if (back) {
    const c = map(add(add(s.hip, mul(s.axes.y, BODY.torso * 0.55)), mul(s.axes.z, -BACK - 3)));
    gear.push({ kind: "block", at: c, size: [30, 6, BODY.torso * 0.9], tilt: 90 + p.torso });
    gear.push({ kind: "block", at: [c[0], (c[1] - 3) / 2, c[2] - 4], size: [6, c[1] - 3, 6] });
  }
  return gear;
}
/** A machine's seat with handles beside it, a fist round each, and `map` for the rest of the machine
 * (Grant, 2026-12-24: pulling yourself into the seat is part of good form). For `frame: "hips"`, so
 * nothing slides as the legs work; `settle` is how far (y, z) the model then sits from the skeleton,
 * `snug` how far to raise the seat and bring the back pad forward to touch it. */
function seatWithHandles(p: Pose, settle: [number, number], snug: [number, number] = [0, 0]): { gear: Gear[]; map: (v: V) => V } {
  const placed = inFrame(p);
  const map = (v: V) => placed(add(v, [0, ...settle]));
  const s = skeleton(p);
  const arm = s.arms[0]!;
  const fore = norm([0, arm.end[1] - arm.mid[1], arm.end[2] - arm.mid[2]]);
  const along: V = [0, fore[2], -fore[1]]; // across the palm: the way a fist holds a bar
  const under = map(s.hip)[1] - BACK - 4 + snug[0];
  const lean = ((90 + p.torso) * Math.PI) / 180;
  const gear = machineSeat(p, map).map((g, i): Gear => {
    if (g.kind === "bench") return { ...g, top: add(g.top, [0, snug[0], 0]) };
    return g.kind === "block" && i === 1 ? { ...g, at: add(g.at, [0, snug[1] * Math.cos(lean), snug[1] * Math.sin(lean)]) } : g;
  });
  for (const side of [1, -1]) {
    const fist = placed(add(s.hip, [side * 22.2, 6.4, p.torso < -40 ? -2.6 : 2]));
    const foot = add(fist, mul(along, -7));
    gear.push(beam(foot, add(fist, mul(along, 7)), 3, 3));
    gear.push({ kind: "block", at: [foot[0], (foot[1] + under) / 2, foot[2]], size: [3, foot[1] - under, 3] });
    gear.push({ kind: "block", at: [foot[0] - side * 4, under, foot[2]], size: [11, 3, 3] });
  }
  return { gear, map };
}
/** Handles on lever arms from pivots `out` to each side, `y` up and `ahead` of the hips. */
const sideLevers = (p: Pose, y: number, ahead: number, out = 62): Gear => ({
  kind: "lever",
  pivots: [nearHips(p, y, ahead, out), nearHips(p, y, ahead, -out)],
});
/** Hands on short handles by the seat, beside the hips. */
const SEAT_HANDLES: ArmPlace = { hand: [25, -7, 6], pole: [1, 0.2, -0.6] };

// Leg press: on the 45° sled's seat, back flat on the pad; feet shoulder width, toes slightly
// out; the platform comes down until the thighs are close to the chest, without the lower back
// rounding, and goes back up short of locking the knees.
const PRESS_HIP: V = [0, 42, 0];
const PRESS_LEAN = -52;
const SLED: V = norm([0, 1, 1]);
const pressFeet = (out: number): LegPlant => {
  const a = add(PRESS_HIP, mul(SLED, out));
  return { ankle: [16, a[1], a[2]], pole: [0.25, 0.7, -0.7], pitch: -135, toeOut: 15 };
};
const pressPose = (out: number): Pose => ({ torso: PRESS_LEAN, head: 30, hip: PRESS_HIP, legs: pressFeet(out), arms: SEAT_HANDLES });
const legPress: Demo = (() => {
  const start = pressPose(82);
  const { gear: seated, map } = seatWithHandles(start, [-5.3, -1.9], [6, 0]);
  const rail = (x: number): Gear => beam(map(add(PRESS_HIP, [x, -30, 10])), map(add(add(PRESS_HIP, [x, -30, 10]), mul(SLED, 110))), 5, 5);
  return {
    start,
    end: pressPose(44),
    frame: "hips",
    prop: "none",
    gear: [...seated, { kind: "pad", on: "soles" }, rail(30), rail(-30)],
    palm: [
      [-1, 0, 0],
      [-1, 0, 0],
    ],
    cues: [
      {
        says: "Sit with your back flat against the pad, feet about shoulder width on the platform, toes slightly out.",
        source: SL_LEG_PRESS,
        check: (s) => {
          const w = Math.abs(s.legs[0]!.end[0] - s.legs[1]!.end[0]) / 2;
          return w < 12 || w > 24 ? `feet ${f1(w)} from the middle` : undefined;
        },
      },
      { says: "Grip the handles and pull up on them, so your hips stay on the seat.", source: AOM_LEG_PRESS },
      {
        says: "Lower the platform until your thighs are close to your chest, keeping your lower back on the pad.",
        source: SL_LEG_PRESS,
        check: (s, t) => {
          if (t !== 1) return undefined;
          const a = deg(sub(s.legs[0]!.mid, s.legs[0]!.root), s.axes.y);
          return a > 60 ? `thighs ${f1(a)}° from the chest` : undefined;
        },
      },
      { says: "Press it back up without locking your knees.", source: SL_LEG_PRESS, check: (s, t) => (t === 0 && kneeBend(s) < 5 ? "knees locked at the top" : undefined) },
    ],
  };
})();

// Hack squat: shoulders under the pads, back on the sled's pad; feet shoulder width on the plate
// a little in front of the sled; down as deep as good form allows, then back up.
const HACK_LEAN = -35;
const HACK_LEGS: LegPlant = { ankle: [15, BODY.ankle + 6, 15], pole: [0.25, 0, 1], toeOut: 12 };
// The sled runs along the back: down it, the hips go down and toward the feet.
const HACK_DOWN: V = norm([0, -Math.cos((35 * Math.PI) / 180), Math.sin((35 * Math.PI) / 180)]);
const hackPose = (down: number, head: number): Pose => ({
  torso: HACK_LEAN,
  head,
  hip: add([0, 88, -20], mul(HACK_DOWN, down)),
  legs: HACK_LEGS,
  arms: { hand: [23, 53, 3], pole: [1, -0.6, -0.4] },
});
const hackSquat: Demo = (() => {
  const start = hackPose(0, 8);
  const map = inFrame(start);
  const s = skeleton(start);
  const behind = add(s.hip, mul(s.axes.z, -(BACK + 12)));
  const rail = (x: number): Gear => beam(map(add(add(behind, [x, 0, 0]), mul(HACK_DOWN, 70))), map(add(add(behind, [x, 0, 0]), mul(HACK_DOWN, -95))), 5, 5);
  return {
    start,
    end: hackPose(40, 18),
    frame: "pose",
    prop: "none",
    gear: [
      { kind: "pad", on: "back" },
      { kind: "pad", on: "shoulders" },
      beam(map([0, 3, -4]), map([0, 3, 34]), 56, 6), // the foot plate
      rail(32),
      rail(-32),
    ],
    palm: [
      [0, 0, 1],
      [0, 0, 1],
    ],
    cues: [
      { says: "Set your shoulders under the pads and your back against the pad.", source: SL_HACK_SQUAT },
      {
        says: "Feet about shoulder width on the plate, a little in front of the sled.",
        source: SL_HACK_SQUAT,
        check: (s) => (s.legs[0]!.end[2] <= s.hip[2] ? "feet not in front of the hips" : undefined),
      },
      {
        says: "Squat as deep as you can with good form, then drive back up.",
        source: SL_HACK_SQUAT,
        check: (s, t) => (t === 1 && kneeBend(s) < 85 ? `knees bent only ${f1(kneeBend(s))}° at the bottom` : undefined),
      },
    ],
  };
})();

// Leg extension: knees in line with the machine's pivot, back on the pad, the roller on the
// front of the lower shins; the legs straighten as far as they go without overextending.
const EXT_HIP: V = [0, 52, 0];
const EXT_LEAN = -10;
const extPose = (knee: number): Pose => ({ torso: EXT_LEAN, head: 5, hip: EXT_HIP, legs: { flex: 90 + EXT_LEAN, abd: 5, knee, ankle: 5 }, arms: SEAT_HANDLES });
const legExtension: Demo = (() => {
  const start = extPose(88);
  return {
    start,
    end: extPose(4),
    frame: "hips",
    prop: "none",
    gear: [...seatWithHandles(start, [-2.7, -7.4], [2.5, 2.5]).gear, { kind: "pad", on: "shins" }],
    palm: [
      [-1, 0, 0],
      [-1, 0, 0],
    ],
    cues: [
      { says: "Sit with your back against the pad, knees in line with the machine's pivot, the pad on the front of your lower shins.", source: SL_LEG_EXTENSION },
      { says: "Grip the handles and pull yourself into the seat, so your hips stay down.", source: AOM_LEG_EXTENSION },
      { says: "Straighten your legs as far as they go, without forcing your knees past straight.", source: SL_LEG_EXTENSION, check: (s, t) => (t === 1 && kneeBend(s) > 10 ? `knees still bent ${f1(kneeBend(s))}°` : undefined) },
      { says: "Lower the weight under control.", source: SL_LEG_EXTENSION },
    ],
  };
})();

// Seated leg curl: knees in line with the pivot, back flat on the pad, the lower pad behind the
// ankles and the thigh pad on top; the legs curl as far as they go, then return slowly.
const CURL_SEAT_HIP: V = [0, 54, 0];
const CURL_SEAT_LEAN = -14;
const seatedCurlPose = (knee: number): Pose => ({ torso: CURL_SEAT_LEAN, head: 8, hip: CURL_SEAT_HIP, legs: { flex: 90 + CURL_SEAT_LEAN, abd: 4, knee, ankle: 0 }, arms: SEAT_HANDLES });
const seatedLegCurl: Demo = (() => {
  const start = seatedCurlPose(2);
  return {
    start,
    end: seatedCurlPose(100),
    frame: "hips",
    prop: "none",
    gear: [...seatWithHandles(start, [-0.3, -5.5]).gear, { kind: "pad", on: "heels" }, { kind: "pad", on: "thighs" }],
    palm: [
      [-1, 0, 0],
      [-1, 0, 0],
    ],
    cues: [
      { says: "Sit with your back flat on the pad and your knees in line with the machine's pivot, the pad behind your ankles.", source: SL_SEATED_LEG_CURL },
      { says: "Hold the handles and use your arms to keep your hips and back against the pads.", source: LEGION_LEG_CURL },
      { says: "Curl your legs down and back as far as you can.", source: SL_SEATED_LEG_CURL, check: (s, t) => (t === 1 && kneeBend(s) < 90 ? `knees bent only ${f1(kneeBend(s))}°` : undefined) },
      { says: "Let the pad come back slowly until your legs are straight.", source: SL_SEATED_LEG_CURL, check: (s, t) => (t === 0 && kneeBend(s) > 10 ? `knees bent ${f1(kneeBend(s))}° at the start` : undefined) },
    ],
  };
})();

// Lying leg curl: face down, knees just past the bench in line with the pivot, the pad above
// the heels; the knees bend as far as they go, then the legs lower slowly.
const LYING_HIP: V = [0, 74, 0];
const lyingCurlPose = (knee: number): Pose => ({
  torso: 86,
  head: -28,
  hip: LYING_HIP,
  legs: { flex: 16, abd: 4, knee, ankle: 0 },
  arms: { abd: 22, flex: 95, turn: 0, elbow: 55 },
});
const lyingLegCurl: Demo = (() => {
  const start = lyingCurlPose(2);
  const s = skeleton(start);
  const map = inFrame(start);
  const front = (v: V) => map(add(v, mul(s.axes.z, CHEST + 8.5)));
  const knee = s.legs[0]!.mid;
  return {
    start,
    end: lyingCurlPose(115),
    frame: "pose",
    prop: "none",
    gear: [
      beam(front(add(s.hip, mul(s.axes.y, -2))), front(add(s.neck, mul(s.axes.y, -6))), 32, 6),
      beam(front(add(s.hip, mul(s.axes.y, -2))), map(add(lerpV(s.hip, [0, knee[1], knee[2]], 0.8), [0, -16, 0])), 32, 6),
      { kind: "block", at: map([0, (s.hip[1] - 16) / 2, s.hip[2] + 4]), size: [6, s.hip[1] - 16, 6] },
      { kind: "pad", on: "heels" },
    ],
    palm: [
      [0, 0, 1],
      [0, 0, 1],
    ],
    cues: [
      { says: "Lie face down with your knees just past the bench, in line with the machine's pivot, the pad just above your heels.", source: SL_LYING_LEG_CURL },
      { says: "Bend your knees to curl the pad up as far as you can.", source: SL_LYING_LEG_CURL, check: (s, t) => (t === 1 && kneeBend(s) < 100 ? `knees bent only ${f1(kneeBend(s))}°` : undefined) },
      { says: "Lower it slowly until your legs are straight.", source: SL_LYING_LEG_CURL },
    ],
  };
})();

// Calf raises on a step: the balls of the feet on its edge, the heels lowered below it in a
// controlled stretch, then up onto the toes by extending the ankles.
const STEP = 12;
/** A foot with its ball on the step's edge (z 0), tipped `pitch` (negative: heel below the step). */
const onStep = (pitch: number, x = 12): LegPlant => {
  const r = (pitch * Math.PI) / 180;
  return { ankle: [x, STEP + BODY.ankle + BODY.ball * Math.sin(r), -BODY.ball * Math.cos(r)], pole: [0.15, 0, 1], pitch };
};
const stepGear = (map: (v: V) => V): Gear => ({ kind: "block", at: map([0, STEP / 2, 10]), size: [56, STEP, 24] });
const calfCues = (source: string): Cue[] => [
  { says: "Put the balls of your feet on the edge of the step.", source },
  {
    says: "Lower your heels below the step under control.",
    source,
    check: (s, t) => {
      const l = s.legs[0]!;
      return t === 0 && l.heel![1] > l.tip[1] - 3 ? `heel ${f1(l.heel![1] - l.tip[1])} above the toes` : undefined;
    },
  },
  {
    says: "Push up onto your toes by extending your ankles, as high as you can.",
    source,
    check: (s, t) => {
      const l = s.legs[0]!;
      return t === 1 && l.heel![1] < l.tip[1] + 8 ? `heel only ${f1(l.heel![1] - l.tip[1])} above the toes` : undefined;
    },
  },
];
const standingCalfPose = (pitch: number): Pose => {
  const l = onStep(pitch);
  return { torso: 0, head: 0, hip: [0, l.ankle[1] + 81.5, l.ankle[2] - 1], legs: l, arms: { hand: [23, 52, 5], pole: [1, -0.8, -0.2] } };
};
const standingCalfRaise: Demo = (() => {
  const start = standingCalfPose(-22);
  const map = inFrame(start);
  return {
    start,
    end: standingCalfPose(42),
    frame: "pose",
    prop: "none",
    gear: [stepGear(map), { kind: "pad", on: "shoulders" }, { kind: "block", at: map([0, 86, -32]), size: [8, 172, 8] }],
    palm: [
      [0, 0, 1],
      [0, 0, 1],
    ],
    cues: [{ says: "Stand with your shoulders under the pads.", source: SL_STANDING_CALF }, ...calfCues(SL_STANDING_CALF)],
  };
})();

const SEATED_CALF_HIP: V = [0, 56, -44];
// Held by the hips, so the body stays in the middle of the seat; the feet are placed so the balls of
// the model's feet, whose legs differ a little from the skeleton's, stay put on the step.
const seatedCalfFeet = (pitch: number): LegPlant => {
  const p = onStep(pitch, 13);
  const k = (pitch + 22) / 62;
  return { ...p, ankle: add(p.ankle, [1.1 * k, 0.3 * k * (1 - k), 0.7 * k + 4.2 * k * k]) };
};
const seatedCalfPose = (pitch: number): Pose => ({ torso: 0, head: 10, hip: SEATED_CALF_HIP, legs: seatedCalfFeet(pitch), arms: { hand: [15, 6.5, 41], pole: [1, -0.5, 0] } });
const seatedCalfRaise: Demo = (() => {
  const start = seatedCalfPose(-22);
  const map = inFrame(start);
  return {
    ...fromKeys([-22, 9, 40].map(seatedCalfPose)),
    frame: "hips",
    prop: "none",
    gear: [...machineSeat(start, map, false), { kind: "block", at: map([0, 4.8, 2]), size: [56, 9.6, 24] },
      { kind: "block", at: map([0, 73.6, -7.4]), size: [42, 3, 3] }, // the handle bar, on a post between the knees
      { kind: "block", at: map([0, 41.6, -7.4]), size: [4, 64, 4] }, { kind: "pad", on: "thighs" }],
    palm: [
      [0, -1, 0],
      [0, -1, 0],
    ],
    cues: [{ says: "Sit with the pad set snugly on top of your lower thighs.", source: SL_SEATED_CALF }, ...calfCues(SL_SEATED_CALF)],
  };
})();

// Hip abduction and adduction: seated, holding the handles; the legs push the pads apart as far
// as they go, or together, and return with control.
const HIP_MACHINE_HIP: V = [0, 52, 0];
const HIP_MACHINE_LEAN = -12;
const hipMachinePose = (abd: number): Pose => ({
  torso: HIP_MACHINE_LEAN,
  head: 6,
  hip: HIP_MACHINE_HIP,
  legs: { flex: 90 + HIP_MACHINE_LEAN, abd, knee: 85, ankle: 5 },
  arms: SEAT_HANDLES,
});
const kneesApart = (s: Skeleton) => Math.abs(s.legs[0]!.mid[0] - s.legs[1]!.mid[0]);
const hipAbductor: Demo = (() => {
  const start = hipMachinePose(5);
  return {
    start,
    end: hipMachinePose(32),
    frame: "hips",
    prop: "none",
    gear: [...seatWithHandles(start, [-2.7, -7.3], [2.5, 2.5]).gear, { kind: "pad", on: "kneesOut" }],
    palm: [
      [-1, 0, 0],
      [-1, 0, 0],
    ],
    cues: [
      { says: "Sit down and grip the handles, the pads on the outside of your knees.", source: SL_ABDUCTION },
      { says: "Push the pads out by moving your legs apart as far as you can.", source: SL_ABDUCTION, check: (s, t) => (t === 1 && kneesApart(s) < 50 ? `knees only ${f1(kneesApart(s))} apart` : undefined) },
      { says: "Let them come back together with control.", source: SL_ABDUCTION },
    ],
  };
})();
const hipAdductor: Demo = (() => {
  const start = hipMachinePose(32);
  return {
    start,
    end: hipMachinePose(5),
    frame: "hips",
    prop: "none",
    gear: [...seatWithHandles(start, [-2.7, -6.2], [2.7, 1.5]).gear, { kind: "pad", on: "kneesIn" }],
    palm: [
      [-1, 0, 0],
      [-1, 0, 0],
    ],
    cues: [
      { says: "Sit down with your legs outside the pads and grip the handles.", source: SL_ADDUCTION },
      { says: "Push the pads together by bringing your legs together.", source: SL_ADDUCTION, check: (s, t) => (t === 1 && kneesApart(s) > 32 ? `knees still ${f1(kneesApart(s))} apart` : undefined) },
      { says: "Let them open back up with control.", source: SL_ADDUCTION },
    ],
  };
})();

// Glute kickback machine: kneeling with the knees near the bottom of the pad, forearms on the
// upper pad gripping the handles, the machine's arm under the working knee; the leg pushes up as
// far as it goes without the hips turning; one side, then the other.
const KICK_MACHINE_LEAN = 72;
const KICK_MACHINE_HIP: V = [0, 64, 0];
const kickMachinePose = (flex: number, knee: number): Pose => ({
  torso: KICK_MACHINE_LEAN,
  head: -30,
  hip: KICK_MACHINE_HIP,
  legs: { flex, abd: 3, knee, ankle: 10 },
  legsR: { flex: KICK_MACHINE_LEAN, abd: 3, knee: 92, ankle: 55 },
  arms: { abd: 10, flex: KICK_MACHINE_LEAN - 2, turn: 0, elbow: 92 },
});
const gluteKickbackMachine: Demo = (() => {
  const start = kickMachinePose(KICK_MACHINE_LEAN + 10, 95);
  const s = skeleton(start);
  const placed = inFrame(start);
  const map = (v: V) => placed(add(v, [0, 7.3, -2.4])); // held by the hips, the model kneels this much higher than the skeleton
  const right = s.legs[1]!;
  const fore = s.arms[0]!;
  return {
    start,
    end: kickMachinePose(-24, 85),
    frame: "hips",
    prop: "none",
    oneSide: true,
    viewFrom: "left",
    gear: [
      { kind: "pad", on: "kneeL" },
      beam(map(add(right.mid, [0, -8, 4])), map(add(lerpV(right.mid, right.end, 0.75), [0, -8, 0])), 22, 5), // the knee pad
      beam(map([0, fore.mid[1] - 7, fore.mid[2] - 6]), map([0, fore.end[1] - 7, fore.end[2] + 6]), 50, 5), // the forearm pad
      { kind: "block", at: map([0, (fore.mid[1] - 17.3) / 2, fore.mid[2] + 4]), size: [6, fore.mid[1] - 2.7, 6] },
      ...[1, -1].flatMap((side): Gear[] => {
        const x = side * (fore.end[0] - 2.4);
        return [
          { kind: "block", at: map([x, fore.end[1] - 2, fore.end[2] + 16]), size: [3, 17, 3] }, // a handle through the fist
          { kind: "block", at: map([x, fore.end[1] - 9, fore.end[2] + 11.2]), size: [3, 3, 12] },
        ];
      }),
    ],
    palm: [
      [-1, 0, 0],
      [-1, 0, 0],
    ],
    cues: [
      { says: "Kneel with your forearms on the upper pad, gripping the handles, the machine's arm under your knee.", source: SL_KICKBACK_MACHINE },
      {
        says: "Push the leg up as far as you can without turning your hips.",
        source: SL_KICKBACK_MACHINE,
        check: (s, t) => (t === 1 && s.legs[0]!.mid[1] < s.hip[1] ? `knee ${f1(s.hip[1] - s.legs[0]!.mid[1])} below the hips` : undefined),
      },
      { says: "Keep your body still, then return with control. Finish the set, then switch legs.", source: SL_KICKBACK_MACHINE },
    ],
  };
})();

// Machine chest press: seated against the pad, gripping the handles; pressed forward to straight
// arms and back with control.
// The forearms point straight ahead, behind the handles, whose arms come down outside the hands.
const chestPressStart: Pose = { ...SEATED, torso: -8, arms: { hand: [36, 34, 18], pole: [0.6, -0.4, -1] } };
const chestPressMachine: Demo = {
  start: chestPressStart,
  end: { ...SEATED, torso: -8, arms: reachAlong([0.12, -0.08, 1], [0.6, -0.4, -0.2], 61.1) },
  prop: "none",
  gear: [seat(chestPressStart), ...backPad(chestPressStart, 0.1, 1.05), sideLevers(chestPressStart, 165, -30, 48)],
  palm: [
    [0, -1, 0],
    [0, -1, 0],
  ],
  cues: [
    { says: "Sit down with your back against the pad and grip the handles.", source: SL_MACHINE_CHEST },
    { says: "Press the handles forward until your arms are straight.", source: SL_MACHINE_CHEST, check: (s, t) => (t === 1 ? straightArms(s) : undefined) },
    { says: "Let them come back with control.", source: SL_MACHINE_CHEST },
  ],
};

// Smith machine bench press: shoulder blades together and down, chest up; a grip slightly
// wider than the shoulders; the bar lowered on its straight path until it touches the chest.
const smithBenchPress: Demo = {
  start: benchStart,
  end: { ...FLAT, arms: onChest(0.64, BENCH_GRIP, BENCH_POLE) },
  prop: "barbell",
  gear: [flatBench(benchStart), { kind: "smith" }],
  palm: [
    [0, 0, 1],
    [0, 0, 1],
  ],
  cues: [
    { says: "Lie on the bench, pull your shoulder blades together and down, and hold your chest up.", source: SL_SMITH_BENCH },
    {
      says: "Grip the bar slightly wider than your shoulders.",
      source: SL_SMITH_BENCH,
      check: (s) => {
        const w = gripHalf(s);
        return w < 22 || w > 36 ? `hands ${f1(w)} from the middle` : undefined;
      },
    },
    { says: "Lower the bar with control until it touches your chest.", source: SL_SMITH_BENCH, check: touches(0.64, 1, "chest") },
    { says: "Push it back up on its straight path.", source: SL_SMITH_BENCH, check: (s, t) => (t === 0 ? straightArms(s) : undefined) },
  ],
};

// Pec deck: back against the backrest, chest up, gripping the handles at shoulder height; with
// a slight bend in the arms, the handles come forward until they meet in front.
const FLY_MACHINE = { ...SEATED, torso: -6 };
const FLY_OPEN: V = [1, -0.05, -0.12];
const FLY_SHUT: V = [-0.24, -0.05, 1];
const flyLevers = (p: Pose): Gear => ({ kind: "lever", pivots: [nearHips(p, 142, -10, 27), nearHips(p, 142, -10, -27)] });
const pecDeck: Demo = (() => {
  const keys = sweep({ ...FLY_MACHINE, arms: { hand: [0, 0, 0], pole: [0, 0, 1] } }, FLY_OPEN, FLY_SHUT, 58.5, [0.4, -1, -0.2]);
  return {
    ...fromKeys(keys),
    prop: "none",
    gear: [seat(keys[0]!), ...backPad(keys[0]!, 0.1, 1.05), flyLevers(keys[0]!)],
    palm: [
      [0, 0, 1],
      [-1, 0, 0],
    ],
    cues: [
      { says: "Sit with your back against the backrest, chest up, and grip the handles at shoulder height.", source: SL_MACHINE_FLY },
      { ...softFly, source: SL_MACHINE_FLY },
      {
        says: "Bring the handles forward until they meet in front of you, then let them back with control.",
        source: SL_MACHINE_FLY,
        check: (s, t) => (t === 1 && gripHalf(s) > 8 ? `hands ${f1(gripHalf(s))} from the middle` : undefined),
      },
    ],
  };
})();

// Machine shoulder press: seated, gripping the handles at shoulder height; pressed up to
// straight arms and lowered with control.
const shoulderMachineStart: Pose = { ...SEATED, torso: -6, arms: { hand: [33, 50, 8], pole: [1, -0.6, 0.1] } };
const shoulderPressMachine: Demo = {
  start: shoulderMachineStart,
  end: { ...SEATED, torso: -6, arms: overShoulder(-6, 24, [1, -0.3, 0]) },
  prop: "none",
  gear: [seat(shoulderMachineStart), ...backPad(shoulderMachineStart, 0.1, 1.05), sideLevers(shoulderMachineStart, 62, -42, 54)],
  palm: [
    [0, 0, 1],
    [0, 0, 1],
  ],
  cues: [
    {
      says: "Sit down and grip the handles at about shoulder height.",
      source: SL_MACHINE_SHOULDER,
      check: (s, t) => {
        if (t !== 0) return undefined;
        const h = handAlong(s);
        return h.up < 42 || h.up > 60 ? `hands ${f1(h.up)} up the torso` : undefined;
      },
    },
    { says: "Press the handles up until your arms are straight.", source: SL_MACHINE_SHOULDER, check: (s, t) => (t === 1 ? straightArms(s) : undefined) },
    { says: "Lower them with control.", source: SL_MACHINE_SHOULDER },
  ],
};

/** A pad in front of the chest on an arm and post, for machines you sit facing. */
function chestPad(p: Pose): Gear[] {
  const s = bodyOf(p);
  const pad = add(add(s.hip, mul(s.axes.y, BODY.torso * 0.62)), mul(s.axes.z, CHEST + 6.7));
  return [
    { kind: "block", at: pad, size: [20, 36, 6], tilt: p.torso },
    { kind: "block", at: [pad[0], pad[1] - 16, pad[2] + 10], size: [6, 6, 20] },
    { kind: "block", at: [pad[0], (pad[1] - 16) / 2, pad[2] + 20], size: [6, pad[1] - 16, 6] },
  ];
}

// Reverse pec deck: chest against the pad, gripping the handles at shoulder height; with a
// slight bend in the arms, they move out to the sides and back.
const REAR_MACHINE = { ...SEATED, torso: 4, head: 0 };
const REAR_SHUT: V = [-0.2, -0.05, 1];
const REAR_OPEN: V = [1, -0.05, -0.1];
const reversePecDeck: Demo = (() => {
  const keys = sweep({ ...REAR_MACHINE, arms: { hand: [0, 0, 0], pole: [0, 0, 1] } }, REAR_SHUT, REAR_OPEN, 58.5, [0.5, -1, 0.3]);
  return {
    ...fromKeys(keys),
    prop: "none",
    // The same machine as the pec deck, sat the other way: the arms' pivots are in front.
    gear: [seat(keys[0]!), ...chestPad(keys[0]!), { kind: "lever", pivots: [nearHips(keys[0]!, 142, 80, 27), nearHips(keys[0]!, 142, 80, -27)] }],
    palm: [
      [-1, 0, 0],
      [0, 0, 1],
    ],
    cues: [
      { says: "Sit with your chest against the pad and grip the handles at shoulder height.", source: SL_REVERSE_FLY },
      { says: "Keep just a slight bend in your arms.", source: SL_REVERSE_FLY, check: softElbows(10, 40) },
      {
        says: "Pull the handles back by bringing your arms out to the sides, then let them return.",
        source: SL_REVERSE_FLY,
        check: (s, t) => (t === 1 && s.arms[0]!.tip[2] > s.arms[0]!.root[2] + 12 ? "hands still in front of the shoulders" : undefined),
      },
    ],
  };
})();

// Machine lat pulldown: thighs under the snug knee pad, chest up, looking at the bar; an
// overhand grip a little wider than the shoulders; the bar pulled down to below the chin,
// elbows leading, shoulder blades squeezed, then let back up slowly.
const PULLDOWN = { ...SEATED, torso: -12, head: -14 };
const pulldownTop: Pose = { ...PULLDOWN, arms: overShoulder(-12, 31, [1, -0.3, 0]) };
const pulldownBottom: Pose = { ...PULLDOWN, arms: { hand: [30, 49, 13], pole: [1, -0.9, -0.3] } };
const latPulldown: Demo = {
  start: pulldownTop,
  end: pulldownBottom,
  prop: "none",
  gear: [seat(pulldownTop), { kind: "pad", on: "thighs" }, { kind: "cable", pulley: nearHips(pulldownTop, 222, 4), grip: "bar", stack: [1, 0, 0], post: 75 }],
  palm: [
    [0, 0, 1],
    [0, 0, 1],
  ],
  cues: [
    { says: "Sit with your thighs under the knee pad, set snugly.", source: SL_LAT_PULLDOWN },
    {
      says: "Grip the bar overhand, a little wider than your shoulders.",
      source: SL_LAT_PULLDOWN,
      check: (s) => {
        const w = gripHalf(s);
        return w < 24 || w > 38 ? `hands ${f1(w)} from the middle` : undefined;
      },
    },
    { says: "Keep your chest up and look at the bar.", source: SL_LAT_PULLDOWN },
    {
      says: "Pull it down toward your chest, leading with your elbows, until it's below your chin.",
      source: SL_LAT_PULLDOWN,
      check: (s, t) => (t === 1 && barAt(s)[1] > chinOf(s)[1] ? `bar ${f1(barAt(s)[1] - chinOf(s)[1])} above the chin` : undefined),
    },
    { says: "Squeeze your shoulder blades together at the bottom, then let the bar back up slowly.", source: SL_LAT_PULLDOWN },
  ],
};

// Seated machine row: seated with the chest on the pad, handles pulled toward the body as far
// as they go and returned slowly.
const MACHINE_ROW = { ...SEATED, torso: 4, head: 0 };
const machineRowStart: Pose = { ...MACHINE_ROW, arms: reachAlong([0.05, -0.1, 1], [1, -0.5, -0.3], 61.1) };
const seatedRowMachine: Demo = {
  start: machineRowStart,
  end: { ...MACHINE_ROW, arms: { hand: [22, 34, 16], pole: [0.6, -0.6, -1] } },
  prop: "none",
  gear: [seat(machineRowStart), ...chestPad(machineRowStart), sideLevers(machineRowStart, 30, 100, 30)],
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Sit with your chest against the pad and grip the handles with straight arms.", source: SL_MACHINE_ROW, check: armsStraightAtStart },
    {
      says: "Pull the handles toward you as far as you can.",
      source: SL_MACHINE_ROW,
      check: (s, t) => (t === 1 && s.arms[0]!.mid[2] > s.arms[0]!.root[2] ? "elbows not behind the shoulders" : undefined),
    },
    { says: "Return them slowly until your arms are straight.", source: SL_MACHINE_ROW },
  ],
};

// T-bar row: astride a barbell anchored behind the feet, a V-handle hooked under it by the plate.
const TBAR_LEAN = 48;
const TBAR_LEGS: LegPlant = { ankle: [15, BODY.ankle, 0], pole: [0.2, 0, 1] };
const TBAR_HIP: V = [0, 86, -16];
const tBarPose = (arms: ArmPlace): Pose => ({ torso: TBAR_LEAN, head: -30, hip: TBAR_HIP, legs: TBAR_LEGS, arms });
const tBarStart = tBarPose({ hand: [6, ...(belowShoulder(TBAR_LEAN, 60).slice(1) as [number, number])], pole: [0.9, -0.3, -1] });
const tBarRow: Demo = {
  start: tBarStart,
  end: tBarPose({ hand: [6, 13, 22], pole: [0.9, -0.3, -1] }),
  prop: "none",
  gear: [{ kind: "landmine", at: nearHips(tBarStart, 3, -122), grip: "v" }],
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Anchor one end of a barbell in a landmine or a corner, load the other, and hook a V-handle under the bar by the plate.", source: GGR_T_BAR },
    {
      says: "Stand over the bar, feet about shoulder width apart, and lean forward from your hips with a straight back.",
      source: GGR_T_BAR,
      check: (s) => (leanOf(s) < 35 ? `torso only ${f1(leanOf(s))}° from upright` : undefined),
    },
    { says: "Hold the handle in both hands with straight arms.", source: GGR_T_BAR, check: (s, t) => (t === 0 ? straightArms(s) : undefined) },
    {
      says: "Pull it toward your lower chest, squeezing your shoulder blades and driving your elbows back.",
      source: GGR_T_BAR,
      check: (s, t) => (t === 1 && dot(sub(s.arms[0]!.mid, s.arms[0]!.root), s.axes.z) > 0 ? "elbows not drawn up past the torso" : undefined),
    },
    { says: "Lower it with control.", source: SL_T_BAR },
  ],
};

// Assisted pull-up: knees on the pad, which sinks until the arms hang straight; an overhand
// grip a little wider than the shoulders; chest up, looking at the bar; up until the chin is
// over the bar, then down until the arms are straight again.
const KNEEL_HANG = { flex: 0, abd: 3, knee: 88, ankle: 0 };
const assistedBottom: Pose = { ...pullUpBottom, legs: KNEEL_HANG };
const assistedTop: Pose = { ...pullUpTop, legs: KNEEL_HANG };
const assistedPullUp: Demo = (() => {
  const bar = pullUpBar([assistedBottom, assistedTop], 30);
  return {
    start: assistedBottom,
    end: assistedTop,
    prop: "none",
    hold: bar.hold,
    gear: [...bar.gear, { kind: "pad", on: "knees" }],
    palm: [
      [0, 0, 1],
      [0, 0, 1],
    ],
    cues: [
      { says: "Put your knees on the pad and let it sink until you hang with straight arms.", source: SL_ASSISTED_PULL_UP },
      ...hangCues(SL_ASSISTED_PULL_UP, "Grip overhand, palms away, a little wider than your shoulders.", 22, 34),
    ],
  };
})();

// Machine biceps curl: the upper arms on the pad, elbows in line with the machine's pivot, an
// underhand grip about shoulder width; curled up as far as they go and lowered under control,
// stopping just before the weights touch.
const MACHINE_CURL_BASE: Pose = { ...SEATED, torso: 18, head: 8, arms: { hand: [0, 0, 0], pole: [0, 0, 1] } };
const machineCurlElbow = (): V => {
  const s = skeleton(MACHINE_CURL_BASE);
  return add(s.arms[0]!.root, mul(norm(add(mul(s.axes.y, -0.55), s.axes.z)), BODY.upperArm));
};
const preacherCurlMachine: Demo = (() => {
  const e = machineCurlElbow();
  const sh = skeleton(MACHINE_CURL_BASE).arms[0]!.root;
  const keys = swing(MACHINE_CURL_BASE, e, sub(e, sh), [0, 1, 0.15]);
  // The pad under the upper arms, from the posed start (on the floor frame).
  const s = bodyOf(keys[0]!);
  const [arm, armR] = s.arms;
  const out = norm(sub(arm!.mid, arm!.root));
  const under: V = norm([0, -out[2], out[1]]);
  const x = s.hip[0];
  // Its top meets the chest and its slope the upper arms to just past the elbows, touching both
  // without sinking in (Grant, 2026-12-23), measured on the drawn arms, which sit above the pose's.
  const onPad = (along: number) => add([x, arm!.root[1], arm!.root[2]], add(mul(out, along), mul(under, -7.1)));
  const [a, b] = [onPad(17), onPad(34)];
  return {
    ...fromKeys(keys),
    prop: "none",
    gear: [
      { kind: "bench", top: [x, s.hip[1] - BACK, s.hip[2] + 7], size: [28, 34] },
      beam(a, b, 50, 5),
      { kind: "block", at: [x, (b[1] - 1) / 2, b[2] - 2], size: [6, b[1] - 1, 6] },
      // The handles' arms turn about pivots beside the elbows; drawn, they'd cut through the
      // shoulders at the top of the curl, so only the handles show.
      { kind: "lever", pivots: [add(arm!.mid, [12, 0, 0]), add(armR!.mid, [-12, 0, 0])], bare: true },
    ],
    palm: [
      [0, 1, 0.2],
      [0, -0.4, -1],
    ],
    cues: [
      { says: "Rest your upper arms on the pad, elbows in line with the machine's pivot.", source: SL_MACHINE_CURL },
      { says: "Grip the handles underhand, about shoulder width.", source: SL_MACHINE_CURL },
      { says: "Curl the weight up as far as you can.", source: SL_MACHINE_CURL, check: curledUp },
      { says: "Lower it under control, stopping just before the weights touch.", source: SL_MACHINE_CURL },
    ],
  };
})();

// Dips: held up on parallel bars, knees a little bent, leaning forward slightly.
const DIP_LEGS = { flex: 10, abd: -2.5, knee: 35, ankle: 15 };
const DIP_GRIP = 22;
/** Hands under the shoulders on straight arms. */
const dipTop = (lean: number): ArmPlace => ({
  hand: add(SHOULDER, inTorso([DIP_GRIP - BODY.shoulderSpan, -Math.sqrt(HANG * HANG - (DIP_GRIP - BODY.shoulderSpan) ** 2), 0], lean)),
  pole: [0.2, 0, -1],
});
/** Upper arm pointing back, the elbow just above the shoulder; forearm straight down. */
function dipBottom(lean: number): ArmPlace {
  const up = norm([0.13, 0.08, -1]);
  const fore: V = [0, -1, 0.08];
  return {
    hand: add(SHOULDER, inTorso(add(mul(up, BODY.upperArm), mul(norm(fore), BODY.forearm + BODY.hand / 2 - 0.2)), lean)),
    pole: [0.2, 0, -1],
  };
}
const dipStart: Pose = { torso: 10, head: 0, arms: dipTop(10), legs: DIP_LEGS };
const dipEnd: Pose = { torso: 25, head: 5, arms: dipBottom(25), legs: DIP_LEGS };
/** How high the bars are: the feet clear the floor at the bottom. */
const DIP_BARS = Math.round(
  Math.max(
    ...[dipStart, dipEnd].map((p) => {
      const s = bodyOf(p);
      return s.arms[0]!.tip[1] - Math.min(...s.legs.flatMap((l) => [l.tip[1], l.end[1] - BODY.ankle]));
    }),
  ) + 22, // the model's proportions differ a little from BODY's
);
const DIP_WIDTH = bodyOf(dipStart).arms[0]!.tip[0] - bodyOf(dipStart).arms[1]!.tip[0];
const DIP_HOLD: V = [DIP_WIDTH / 2, DIP_BARS, 0];
const dip: Demo = {
  start: dipStart,
  end: dipEnd,
  prop: "none",
  hold: DIP_HOLD,
  gear: [DIP_WIDTH / 2, -DIP_WIDTH / 2].flatMap((x): Gear[] => [
    { kind: "block", at: [x, DIP_BARS, 0], size: [4, 4, 70] },
    { kind: "block", at: [x, (DIP_BARS - 2) / 2, 32], size: [5, DIP_BARS - 2, 5] },
    { kind: "block", at: [x, (DIP_BARS - 2) / 2, -32], size: [5, DIP_BARS - 2, 5] },
  ]),
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    {
      says: "Grip the bars about shoulder width and hold yourself up on straight arms.",
      source: SL_DIP,
      check: (s, t) => {
        const w = gripHalf(s);
        if (w < 16 || w > 28) return `hands ${f1(w)} from the middle`;
        return t === 0 ? straightArms(s) : undefined;
      },
    },
    {
      says: "Lower yourself under control until your shoulders are below your elbows.",
      source: SL_DIP,
      check: (s, t) => (t === 1 && s.arms[0]!.root[1] >= s.arms[0]!.mid[1] ? "shoulders not below the elbows" : undefined),
    },
    {
      says: "Your elbows go backward, not out.",
      source: SL_DIP,
      check: (s, t) => {
        if (t !== 1) return undefined;
        const a = s.arms[0]!;
        const out = a.mid[0] - a.root[0];
        return a.mid[2] > a.root[2] - 15 || out > 10 ? "elbows not back" : undefined;
      },
    },
    {
      says: "Keep a slight bend in your knees.",
      source: SL_DIP,
      check: (s) => {
        const k = kneeBend(s);
        return k < 10 || k > 60 ? `knee bent ${f1(k)}°` : undefined;
      },
    },
  ],
};

// Muscle-up on a bar, strict: from a hang, the pull goes round the bar to the lower chest, the
// shoulders tip over it as the elbows turn up behind, and the arms press out straight.
const MUSCLE_UP_GRIP = 26;
/** Moments of the rep: the torso's lean, how far the hand is above and in front of the shoulder
 * (world, cm; the bar stays put and the body moves round it), and the elbow's side. */
const MUSCLE_UP: { lean: number; up: number; out: number; pole: V; flex: number }[] = [
  { lean: 0, up: 60.6, out: 0, pole: [0.8, -0.2, 0.8], flex: 6 },
  { lean: -10, up: 45, out: 15, pole: [0.8, -0.7, 0.5], flex: 10 },
  { lean: -14, up: 25, out: 26, pole: [0.7, -1, 0], flex: 16 },
  { lean: -4, up: 2, out: 31, pole: [0.6, -1, -0.5], flex: 18 },
  { lean: 14, up: -16, out: 27, pole: [0.5, -0.4, -1], flex: 24 },
  { lean: 24, up: -30, out: 19, pole: [0.3, 0.1, -1], flex: 26 },
  { lean: 18, up: -47, out: 11, pole: [0.2, 0, -1], flex: 18 },
  { lean: 10, up: -60.8, out: 5, pole: [0.2, 0, -1], flex: 10 },
];
const muscleUp: Demo = (() => {
  // Smoothly through the moments (Catmull-Rom).
  const at = (t: number): Pose => {
    const x = t * (MUSCLE_UP.length - 1);
    const i = Math.min(MUSCLE_UP.length - 2, Math.floor(x));
    const f = x - i;
    const k = (n: number) => MUSCLE_UP[Math.max(0, Math.min(MUSCLE_UP.length - 1, i + n))]!;
    const curve = (get: (m: (typeof MUSCLE_UP)[number]) => number) => {
      const [a, b, c, d] = [get(k(-1)), get(k(0)), get(k(1)), get(k(2))] as [number, number, number, number];
      return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
    };
    const lean = curve((m) => m.lean);
    const off: V = [MUSCLE_UP_GRIP - BODY.shoulderSpan, curve((m) => m.up), curve((m) => m.out)];
    const reach = Math.min(HANG, len(off));
    return {
      torso: lean,
      head: -lean * 0.5,
      arms: { hand: add(SHOULDER, inTorso(mul(norm(off), reach), lean)), pole: [curve((m) => m.pole[0]), curve((m) => m.pole[1]), curve((m) => m.pole[2])] },
      legs: { ...HANG_LEGS, flex: curve((m) => m.flex) },
    };
  };
  const keys = Array.from({ length: 21 }, (_, i) => at(i / 20));
  /** The fists roll over the bar with the forearms. */
  const palm = [0, 5, 10, 15, 20].map((i): V => {
    const a = bodyOf(keys[i]!).arms[0]!;
    const d = norm(sub(a.end, a.mid));
    return norm([0, -d[2], d[1]]);
  }) as [V, V, V, V, V];
  return {
    ...fromKeys(keys),
    prop: "none",
    ...pullUpBar(keys),
    palm,
    cues: [
      { says: "Hang from the bar with your hands just wider than your shoulders and your arms straight.", source: GYMSHARK_MUSCLE_UP, check: (s, t) => gripBetween(19, 32)(s) ?? (t === 0 ? straightArms(s) : undefined) },
      {
        says: "Pull hard, driving your elbows down and back, to bring the bar to your lower chest.",
        source: GYMSHARK_MUSCLE_UP,
        check: (s, t) => (Math.abs(t - 0.45) < 0.01 && Math.abs(handAlong(s).up - 42) > 14 ? `bar ${f1(handAlong(s).up)} up the torso` : undefined),
      },
      {
        says: "Lean forward and go around the bar, not straight up, so your shoulders come over it.",
        source: SL_BAR_MUSCLE_UP,
        check: (s, t) => (t >= 0.6 && s.arms[0]!.root[1] < s.arms[0]!.tip[1] ? "shoulders still under the bar" : undefined),
      },
      { says: "Press up until your arms are straight.", source: SL_BAR_MUSCLE_UP, check: (s, t) => (t === 1 ? straightArms(s) : undefined) },
      { says: "Lower yourself with control, back to a full hang.", source: GYMSHARK_MUSCLE_UP },
    ],
  };
})();

// Seated triceps dip machine: sitting upright, hands on the handles with the elbows bent about
// 90°; the handles pushed down until the arms are straight, then back up slowly.
const DIP_MACHINE = { ...SEATED, torso: -4 };
const dipMachineTop: Pose = { ...DIP_MACHINE, arms: { hand: [24, 13, 25], pole: [0.3, 0, -1] } };
const tricepsDipMachine: Demo = {
  start: dipMachineTop,
  end: { ...DIP_MACHINE, arms: { hand: [24, -16.6, 4], pole: [0.3, 0, -1] } },
  prop: "none",
  gear: [seat(dipMachineTop), ...backPad(dipMachineTop, 0.1, 1.05), sideLevers(dipMachineTop, 88, 55, 34)],
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    {
      says: "Sit upright with your hands on the handles, elbows bent about 90°.",
      source: PHYSITRACK_SEATED_DIP,
      check: (s, t) => (t === 0 && Math.abs(elbowBend(s) - 90) > 20 ? `elbows bent ${f1(elbowBend(s))}°` : undefined),
    },
    { says: "Push the handles down until your arms are straight.", source: PHYSITRACK_SEATED_DIP, check: (s, t) => (t === 1 ? straightArms(s) : undefined) },
    { says: "Hold briefly, then let your arms come back up slowly.", source: PHYSITRACK_SEATED_DIP },
  ],
};

// Machine crunch: seated, gripping the handles over the shoulders; the torso bends forward as
// the abs contract, then comes back with control.
const crunchMachinePose = (torso: number): Pose => ({ ...SEATED, torso, head: torso / 3, arms: { hand: [15, 56, 7], pole: [1, -0.6, 0.3] } });
const abCrunchMachine: Demo = {
  start: crunchMachinePose(-6),
  end: crunchMachinePose(34),
  prop: "none",
  gear: [seat(crunchMachinePose(-6)), { kind: "pad", on: "shoulders" }, { ...sideLevers(crunchMachinePose(-6), 128, -34, 34), bare: true } as Gear],
  palm: [
    [0, -1, 0],
    [0, -1, 0],
  ],
  cues: [
    { says: "Sit down and grip the handles.", source: SL_MACHINE_CRUNCH },
    { says: "Bend forward by contracting your abs.", source: SL_MACHINE_CRUNCH, check: leanAt(1, 25, 50, "forward at the end") },
    { says: "Return to the start with control.", source: SL_MACHINE_CRUNCH },
  ],
};

// --- Chest: imported barbell and dumbbell presses, flys and pullovers -------------------------

const BARBEND_NEUTRAL = "BarBend, Neutral-Grip Dumbbell Bench Press: https://barbend.com/neutral-grip-dumbbell-bench-press/";
const BARBEND_ONE_ARM = "BarBend, Single-Arm Dumbbell Bench Press: https://barbend.com/single-arm-dumbbell-bench-press/";
const BARBEND_PULLOVER = "BarBend, Dumbbell Pullover: https://barbend.com/dumbbell-pullover/";
const BM_PULLOVER = "Breaking Muscle, Dumbbell Pullover: https://breakingmuscle.com/dumbbell-pullover/";
const SL_WIDE_GRIP =
  "StrengthLog, Wide vs Close-Grip Bench Press: https://www.strengthlog.com/wide-vs-close-grip-bench-press-strength-ratio-muscles-worked/";
const PG_DECLINE_PRESS =
  "PureGym, Decline Dumbbell Bench Press: https://www.puregym.com/exercises/chest/bench-press/decline-dumbbell-bench-press/";
const PG_DECLINE_FLY = "PureGym, Decline Dumbbell Fly: https://www.puregym.com/exercises/chest/chest-fly/decline-dumbbell-fly/";
const PG_INCLINE_FLY = "PureGym, Incline Dumbbell Fly: https://www.puregym.com/exercises/chest/chest-fly/incline-dumbbell-chest-fly/";
const FV_AROUND = "Fitness Volt, Dumbbell Around the World: https://fitnessvolt.com/dumbbell-around-the-world-exercise/";
const JEFIT_RAISE_PULLOVER = "JEFIT, Barbell Front Raise Pullover: https://www.jefit.com/exercises/162/barbell-front-raise-pullover";
const JEFIT_DECLINE_PULLOVER =
  "JEFIT, Barbell Decline Pullover (Wide Grip): https://www.jefit.com/exercises/168/barbell-decline-pullover-wide-grip";

/** The palms of an overhand grip on a bar over a lying figure: toward the feet. */
const TO_FEET: Demo["palm"] = [
  [0, 0, 1],
  [0, 0, 1],
];
const FACING: V = [-1, 0, 0];
/** No arms yet: `sweep` puts them in. */
const ARMS_LATER: ArmPlace = { hand: [0, 0, 0], pole: [0, 0, 1] };
const gripBetween = (lo: number, hi: number) => (s: Skeleton) => {
  const w = gripHalf(s);
  return w < lo || w > hi ? `hands ${f1(w)} from the middle` : undefined;
};
const headLow = (s: Skeleton) => (s.axes.y[1] > -0.1 ? "the head isn't below the hips" : undefined);
/** At the bottom of a fly the arms are about level with the floor, the hands near shoulder height. */
const armsLevel = (s: Skeleton, t: number) => {
  if (t !== 1) return undefined;
  const h = s.arms[0]!.tip[1] - s.arms[0]!.root[1];
  return Math.abs(h) > 8 ? `hands ${f1(h)} from shoulder height at the bottom` : undefined;
};
/** Keyframes of a weight pressed on a straight line, so the hands stay as wide on a bar all the way (a
 * blend swings them about the shoulders, and a wide grip bows out). The elbow bends evenly. */
function lowerBar(base: Pose, from: ArmPlace, to: ArmPlace, steps = 6): Pose[] {
  const at = (k: number): Pose => ({ ...base, arms: { hand: lerpV(from.hand, to.hand, k), pole: lerpV(from.pole, to.pole, k) } });
  const bend = (k: number) => elbowBend(skeleton(at(k)));
  const [b0, b1] = [bend(0), bend(1)];
  return Array.from({ length: steps + 1 }, (_, i) => {
    let [lo, hi] = [0, 1];
    for (let n = 0; n < 30; n++) {
      const k = (lo + hi) / 2;
      if (bend(k) < b0 + ((b1 - b0) * i) / steps) lo = k;
      else hi = k;
    }
    return at(i === 0 ? 0 : i === steps ? 1 : hi);
  });
}
/** Keyframes of both hands swinging in an arc straight over the head, as wide apart all the way:
 * `from` and `to` are degrees up from the line of the spine past the head (90: in front of the
 * chest). `out`: how far the arm slants outward; `pole`: where the elbow points at 0 (it turns with the arm). */
function overhead(base: Pose, from: number, to: number, out: number, reach: number, pole: V, steps = 4): Pose[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const turn = (v: V) => rot(v, [1, 0, 0], from + ((to - from) * i) / steps);
    return { ...base, arms: { hand: add(SHOULDER, mul(norm(turn([out, 1, 0])), reach)), pole: turn(pole) } };
  });
}
const handOver = (s: Skeleton, t: number) => {
  if (t !== 0) return undefined;
  const a = s.arms[0]!;
  const d = len(flat(sub(a.tip, a.root)));
  return d > 5 ? `dumbbell ${f1(d)} off the shoulder` : straightArms(s);
};

// Wide grip: 1.5 to 2 times the shoulders' width, hand to hand.
const WIDE_GRIP = 35;
const FLAT_BASE: Pose = { ...FLAT, arms: ARMS_LATER };
const WIDE_POLE: V = [0.8, -0.45, -1];
const wideCues = (k: number, where: string): Cue[] => [
  { says: "Grip the bar wide: about one and a half to two times your shoulder width between your hands.", source: SL_WIDE_GRIP, check: gripBetween(27, 37) },
  { says: "Pull your shoulder blades together and down before you start.", source: SL_WIDE_GRIP },
  { says: `Lower the bar until it touches your ${where}, then press it back up.`, source: k > 0.6 ? SL_WIDE_GRIP : SL_DECLINE, check: touches(k, 1, where) },
];
const wideStart: Pose = { ...FLAT, arms: overShoulder(-90, WIDE_GRIP, WIDE_POLE) };
const wideGripBenchPress: Demo = {
  ...fromKeys(lowerBar(FLAT_BASE, overShoulder(-90, WIDE_GRIP, WIDE_POLE), onChest(0.66, WIDE_GRIP, WIDE_POLE))),
  prop: "barbell",
  gear: [flatBench(wideStart)],
  palm: TO_FEET,
  cues: wideCues(0.66, "mid-chest"),
};
const DECLINE_GEAR = declineBenchPress.gear;
const wideGripDeclineBenchPress: Demo = {
  ...fromKeys(lowerBar(declineStart, overShoulder(-105, WIDE_GRIP, WIDE_POLE), onChest(0.55, WIDE_GRIP, WIDE_POLE))),
  prop: "barbell",
  raise: DECLINE_RAISE,
  gear: DECLINE_GEAR,
  palm: TO_FEET,
  cues: [{ says: "Set the bench in a decline and hook your legs under the pads.", source: SL_DECLINE, check: headLow }, ...wideCues(0.55, "lower chest")],
};

// Front raise and pullover: the bar goes from the thighs right over to behind the head.
const LONG_ARMS = 61.1;
const raisePulloverKeys = overhead(FLAT_BASE, 165, 4, 0.02, LONG_ARMS, [1, 0, 0], 6);
const frontRaiseAndPullover: Demo = {
  ...fromKeys(raisePulloverKeys),
  prop: "barbell",
  gear: [flatBench(FLAT_BASE, 2)],
  palm: [
    [0, -1, 0],
    [0, 0, 1],
    [0, 1, 0],
  ],
  cues: [
    {
      says: "Lie on a flat bench with the bar on your upper thighs, a medium grip and your arms straight.",
      source: JEFIT_RAISE_PULLOVER,
      check: (s, t) => {
        if (t !== 0) return undefined;
        const h = handAlong(s);
        return h.up > -5 || h.out > 22 ? "the bar isn't on the thighs" : gripBetween(15, 24)(s);
      },
    },
    { says: "Keep your arms straight the whole way.", source: JEFIT_RAISE_PULLOVER, check: straightArms },
    {
      says: "Raise the bar slowly up and over in one arc until it's behind your head, then bring it back the same way.",
      source: JEFIT_RAISE_PULLOVER,
      check: (s, t) => (t === 1 && dot(sub(barAt(s), s.head), s.axes.y) < 10 ? "the bar isn't behind the head" : undefined),
    },
  ],
};

const wideDeclinePullover: Demo = {
  ...fromKeys(overhead(declineStart, 105, 15, 0.32, LONG_ARMS, [1, 0, 0])),
  prop: "barbell",
  raise: DECLINE_RAISE,
  gear: DECLINE_GEAR,
  palm: [
    [0, 0, 1],
    [0, 1, 0],
  ],
  cues: [
    { says: "Lie on a decline bench with your feet higher than your head.", source: JEFIT_DECLINE_PULLOVER, check: headLow },
    { says: "Take a wide grip on the bar.", source: JEFIT_DECLINE_PULLOVER, check: gripBetween(30, 45) },
    {
      says: "Lower the bar in an arc over your head toward the floor until you feel a stretch in your chest, then bring it back.",
      source: JEFIT_DECLINE_PULLOVER,
      check: (s, t) => {
        if (t !== 1) return straightArms(s);
        const drop = Math.abs(barAt(s)[1] - s.arms[0]!.root[1]);
        return drop > 6 ? `arms ${f1(drop)} off level at the bottom` : straightArms(s);
      },
    },
  ],
};

// Pullover across the bench: only the shoulders on it, the hips a little lower, elbows bent.
const ACROSS_LEAN = -84;
const ACROSS_BENCH = 45;
const ACROSS_K = 0.68; // how far up the spine the bench's near edge meets the back
const ACROSS_BASE: Pose = {
  torso: ACROSS_LEAN,
  head: 0,
  hip: sub([0, ACROSS_BENCH, -76], rot([0, BODY.torso * ACROSS_K, -BACK + 1], [1, 0, 0], ACROSS_LEAN)),
  legs: BENCH_FEET,
  arms: ARMS_LATER,
};
const ACROSS_REACH = 56.8; // shoulder to grip: elbows bent about 45°
const bentArmPullover: Demo = {
  // The elbows point toward the feet over the chest and up at the ceiling behind the head.
  ...fromKeys(overhead(ACROSS_BASE, 80, 20, -0.24, ACROSS_REACH, [0.6, 0, 1])),
  prop: "goblet-dumbbell",
  gear: [{ kind: "bench", top: [-20, ACROSS_BENCH, -76 - 13], size: [110, 26] }],
  palm: [
    [-0.6, 0.8, 0.3],
    [-0.8, 0.2, -0.6],
  ],
  cues: [
    {
      says: "Lie across the bench with only your shoulders on it, holding your hips up in a bridge.",
      source: BM_PULLOVER,
      check: (s) => (leanOf(s) < 75 || leanOf(s) > 95 ? `torso ${f1(leanOf(s))}° from upright` : undefined),
    },
    { says: "Plant your feet and hold one dumbbell by its end over your chest, in both hands.", source: BARBEND_PULLOVER },
    { says: "Keep your elbows bent by the same amount the whole way.", source: BARBEND_PULLOVER, check: softElbows(35, 55) },
    {
      says: "Lower the dumbbell back behind your head until you feel a stretch, as far as is comfortable, then pull it back over your chest.",
      source: BARBEND_PULLOVER,
      check: (s, t) => (t === 1 && dot(sub(barAt(s), s.head), s.axes.y) < 0 ? "the dumbbell isn't behind the head" : undefined),
    },
  ],
};

// Around the worlds: the arms sweep level with the floor from beside the thighs to overhead.
const aroundTheWorlds: Demo = {
  ...fromKeys(sweep(FLAT_BASE, [0.35, -1, 0], [0.05, 1, 0], FLY_REACH, [0, 0, -1], 6)),
  prop: "dumbbells",
  gear: [flatBench(FLAT_BASE)],
  palm: [
    [0, 1, 0],
    [0, 1, 0],
  ],
  cues: [
    { says: "Lie on a flat bench with a light dumbbell in each hand, palms facing up.", source: FV_AROUND },
    { says: "Keep your elbows slightly bent, the same bend the whole way.", source: FV_AROUND, check: softElbows(10, 40) },
    {
      says: "Sweep the dumbbells round from your hips until they meet above your head, then back, keeping them level with the floor.",
      source: FV_AROUND,
      check: (s, t) => {
        const h = s.arms[0]!.tip[1] - s.arms[0]!.root[1];
        if (Math.abs(h) > 8) return `hands ${f1(h)} from shoulder height`;
        return t === 1 && gripHalf(s) > 24 ? `hands ${f1(gripHalf(s))} from the middle overhead` : undefined;
      },
    },
  ],
};

// Dumbbell presses.
/** Keyframes of a dumbbell press with the forearms near upright: the upper arm swings from straight
 * up to `bottom` (which way it points at the bottom, figure frame) and the dumbbell stays over the elbow. */
function pressOver(base: Pose, bottom: V, steps = 6): Pose[] {
  const up: V = [0, 1, 0];
  const b = norm(bottom);
  const axis = norm(cross(up, b));
  const total = deg(up, b);
  return Array.from({ length: steps + 1 }, (_, i) => {
    const u = i / steps;
    const upper = rot(up, axis, 6 + (total - 6) * u);
    // On the way the hands stay nearer the line over the shoulders than the elbows do.
    const fore = rot(up, axis, -6 * (1 - u) - 16 * Math.sin(Math.PI * u));
    const [e, f] = [mul(inTorso(upper, base.torso), BODY.upperArm), mul(inTorso(fore, base.torso), FORE_GRIP)];
    const reachTo = add(e, f);
    const line = norm(reachTo);
    return { ...base, arms: { hand: add(SHOULDER, reachTo), pole: sub(e, mul(line, dot(e, line))) } };
  });
}
const declineDumbbellPress: Demo = {
  ...fromKeys(pressOver(declineStart, [0.6, -0.6, 0.53])),
  prop: "dumbbells",
  raise: DECLINE_RAISE,
  gear: DECLINE_GEAR,
  palm: TO_FEET,
  cues: [
    { says: "Lie back on a decline bench and hold the dumbbells above you on straight arms.", source: PG_DECLINE_PRESS, check: (s, t) => headLow(s) ?? handOver(s, t) },
    {
      says: "Lower them to either side of your mid-chest, elbows tucked in rather than flared, like an arrow with your head as the point.",
      source: PG_DECLINE_PRESS,
      check: (s, t) => {
        if (t !== 1) return undefined;
        const [h, e] = [handAlong(s), elbowOut(s)];
        if (h.up < 25 || h.up > 40) return `dumbbells ${f1(h.up)} up the torso`;
        return e > 70 ? `elbows ${f1(e)}° out from the sides` : undefined;
      },
    },
    { says: "Press them back up above your chest.", source: PG_DECLINE_PRESS },
  ],
};

const TUCKED: V = [0.34, -0.67, 0.66]; // the upper arms at the bottom: down, toward the feet, a little out
const neutralCues: Cue[] = [
  { says: "Hold the dumbbells with your palms facing each other and press them up to straight arms over your shoulders.", source: BARBEND_NEUTRAL, check: handOver },
  {
    says: "Lower them until they just touch the sides of your lower chest, elbows tucked toward your body and under your wrists.",
    source: BARBEND_NEUTRAL,
    check: (s, t) => {
      if (t !== 1) return undefined;
      const [h, e] = [handAlong(s), elbowOut(s)];
      if (h.up < 22 || h.up > 38) return `dumbbells ${f1(h.up)} up the torso`;
      return e > 50 ? `elbows ${f1(e)}° out from the sides` : undefined;
    },
  },
  { says: "Press back up, keeping your shoulders on the bench.", source: BARBEND_NEUTRAL },
];
const neutralGripPress: Demo = {
  ...fromKeys(pressOver(FLAT_BASE, TUCKED)),
  prop: "dumbbells",
  gear: [flatBench(FLAT_BASE)],
  palm: [FACING, FACING],
  cues: neutralCues,
};
const NEUTRAL_INCLINE: Pose = { ...INCLINE, arms: ARMS_LATER };
const neutralGripInclinePress: Demo = {
  ...fromKeys(pressOver(NEUTRAL_INCLINE, TUCKED)),
  prop: "dumbbells",
  gear: [seat(NEUTRAL_INCLINE), ...backPad(NEUTRAL_INCLINE, 0.05, 1.3)],
  palm: [FACING, FACING],
  cues: [{ says: "Set the bench to 30–45°.", source: SL_DB_INCLINE, check: benchAngle }, ...neutralCues],
};

const oneArmStart: Pose = { ...FLAT, arms: overShoulder(-90, BODY.shoulderSpan, DB_BENCH_POLE), armsR: HANG_AT_SIDES };
const oneArmDumbbellPress: Demo = {
  start: oneArmStart,
  end: { ...oneArmStart, arms: { hand: [42, 31, 28], pole: DB_BENCH_POLE } },
  prop: "dumbbell",
  oneSide: true,
  viewFrom: "left",
  gear: [flatBench(oneArmStart)],
  palmR: FACING,
  palm: TO_FEET,
  cues: [
    { says: "Lie on a flat bench with both feet flat on the floor and your head, shoulder blades and butt on the bench.", source: BARBEND_ONE_ARM },
    { says: "Keep your free arm straight for the whole set.", source: BARBEND_ONE_ARM },
    { says: "Press the dumbbell to a straight arm.", source: BARBEND_ONE_ARM, check: handOver },
    {
      says: "Lower it until your upper arm is about level with the floor, without letting your body turn toward the weight.",
      source: BARBEND_ONE_ARM,
      check: (s, t) => {
        if (t !== 1) return undefined;
        const a = s.arms[0]!;
        const off = Math.abs(90 - deg(sub(a.mid, a.root), [0, 1, 0]));
        return off > 25 ? `upper arm ${f1(off)}° off level` : undefined;
      },
    },
  ],
};

// Flys.
const flyKeys = (base: Pose) => fromKeys(sweep(base, add([-0.1, 0, 0], inTorso([0, 1, 0], base.torso)), [1, 0, -0.02], FLY_REACH, [0.6, -0.2, -0.8]));
const FLY_PALM: Demo["palm"] = [FACING, [0, 1, 0]];
const flyCues = (source: string): Cue[] => [
  {
    says: "Start with the dumbbells above your chest, palms facing each other.",
    source,
    check: (s, t) => (t === 0 ? gripBetween(6, 18)(s) : undefined),
  },
  { says: "Keep a soft bend in your elbows, the same bend the whole way.", source, check: softElbows(10, 40) },
  { says: "Lower the dumbbells in an arc until your arms are almost level with the floor and no further, then bring them back together.", source, check: armsLevel },
];
const declineDumbbellFly: Demo = {
  ...flyKeys({ ...declineStart, arms: ARMS_LATER }),
  prop: "dumbbells",
  raise: DECLINE_RAISE,
  gear: DECLINE_GEAR,
  palm: FLY_PALM,
  cues: [{ says: "Lie back on a decline bench with your feet secured and your head and back on the bench.", source: PG_DECLINE_FLY, check: headLow }, ...flyCues(PG_DECLINE_FLY)],
};
const FLY_INCLINE: Pose = { ...lying(-62, [0, BODY.ankle + 47, -40]), arms: ARMS_LATER };
const flyBench: Cue = {
  says: "Set the bench to 15–30°, with your head and back on it and your feet flat on the floor.",
  source: PG_INCLINE_FLY,
  check: (s) => {
    const a = 90 - leanOf(s);
    return a < 15 || a > 30 ? `bench at ${f1(a)}°` : undefined;
  },
};
const inclineDumbbellFly: Demo = {
  ...flyKeys(FLY_INCLINE),
  prop: "dumbbells",
  gear: [seat(FLY_INCLINE), ...backPad(FLY_INCLINE, 0.05, 1.3)],
  palm: FLY_PALM,
  cues: [flyBench, ...flyCues(PG_INCLINE_FLY)],
};
// The twist: at the top the palms turn to face the head, little fingers together.
const inclineTwistFly: Demo = {
  ...inclineDumbbellFly,
  // The whole arm turns with the palms: the elbows point toward the feet at the top, then out and down.
  ...fromKeys(
    keyframes(inclineDumbbellFly).map((p, i, all) => ({
      ...p,
      arms: { ...(p.arms as ArmPlace), pole: lerpV([0.4, -0.9, 0.1], [0.6, -0.2, -0.8], i / (all.length - 1)) },
    })),
  ),
  palm: [
    [-0.6, 0, -0.8],
    [-0.8, 0.5, -0.4],
    [0, 1, 0],
  ],
  cues: [
    flyBench,
    ...flyCues(PG_INCLINE_FLY).slice(1),
  ],
};
const oneArmFlyBase: Pose = { ...FLAT, arms: ARMS_LATER, armsR: { hand: [21, -5, -13], pole: [0.6, 0, -1] } };
const oneArmDumbbellFly: Demo = {
  ...flyKeys(oneArmFlyBase),
  prop: "dumbbell",
  oneSide: true,
  viewFrom: "left",
  gear: [flatBench(oneArmFlyBase, 1.2)],
  palmR: FACING,
  palm: FLY_PALM,
  cues: [
    { says: "Lie flat on the bench with your whole feet on the ground.", source: SL_FLY },
    { says: "Keep your elbow slightly bent, the same bend the whole way.", source: SL_FLY, check: softElbows(10, 40) },
    { says: "Lower the dumbbell out to your side in a wide arc, as deep as is comfortable.", source: SL_FLY, check: armsLevel },
    { says: "Tuck your shoulder blades and keep your chest up.", source: SL_FLY },
  ],
};

// --- Chest: imported cable and machine presses and flys ---------------------------------------

const FV_STANDING_PRESS = "Fitness Volt, Cable Standing Chest Press: https://fitnessvolt.com/cable-standing-chest-press-guide/";
const ORIGYM_CABLE_PRESS = "OriGym, Cable Chest Press: https://www.origym.co.uk/blog/cable-chest-press/";
const ACE_INCLINE_CABLE = "ACE Exercise Library, Seated Incline Cable Press: https://www.acefitness.org/resources/everyone/exercise-library/167/seated-incline-cable-press/";
const LIFTOSAUR_INCLINE_CABLE = "Liftosaur, Cable Incline Bench Press: https://www.liftosaur.com/exercises/cable-incline-bench-press";
const FV_LYING_FLY = "Fitness Volt, Lying Cable Fly: https://fitnessvolt.com/lying-cable-fly/";
const FV_INCLINE_FLY = "Fitness Volt, Incline Cable Fly: https://fitnessvolt.com/incline-cable-fly/";
const LEGION_LOW_FLY = "Legion Athletics, Low-to-High Cable Fly: https://legionathletics.com/low-to-high-cable-fly/";
const BARBEND_CROSSOVER = "BarBend, Cable Crossover: https://barbend.com/cable-crossover/";
const COACH_ONE_ARM_FLY = "Coach, How To Do The One-Arm Cable Flye: https://www.coachweb.com/exercises/2256/one-arm-cable-flye";
const FV_HIGH_LOW = "Fitness Volt, High to Low Cable Crossover: https://fitnessvolt.com/high-to-low-crossover-guide/";
const SL_SMITH_INCLINE = "StrengthLog, Smith Machine Incline Bench Press: https://www.strengthlog.com/smith-machine-incline-bench-press/";
const JEFIT_DECLINE_MACHINE = "JEFIT, Machine Decline Chest Press: https://www.jefit.com/exercises/179/machine-decline-chest-press";
const WESTERN_INCLINE = "Western University Recreation, Chest Equipment Guide: https://www.uwo.ca/campusrec/orientation/equipment_guides/chest.html";

/** A split stance: the left foot a step ahead of the right, both flat, the hips between them. */
const SPLIT_STANCE = {
  hip: [0, 88, -15] as V,
  legs: { ankle: [12, BODY.ankle, 0], pole: [0.1, 0, 1] } as LegPlant,
  legsR: { ankle: [12, BODY.ankle, -30], pole: [0.1, 0, 1] } as LegPlant,
};
const reversed = (keys: Pose[]): Pose[] => [...keys].reverse();
/** In a split stance, one foot is ahead of the other. */
const splitFeet = (s: Skeleton) => (s.legs[0]!.end[2] - s.legs[1]!.end[2] < 15 ? "feet side by side" : undefined);
const handsMeet = (within: number) => (s: Skeleton, t: number) => (t === 1 && gripHalf(s) > within ? `hands ${f1(gripHalf(s))} from the middle at the end` : undefined);
/** At t, the elbows are tucked partway: out from the sides, but not level with the shoulders. */
const elbowsBetween = (when: number, lo: number, hi: number) => (s: Skeleton, t: number) => {
  if (t !== when) return undefined;
  const e = elbowOut(s);
  return e < lo || e > hi ? `elbows ${f1(e)}° out from the sides` : undefined;
};
const straightAtEnd = (s: Skeleton, t: number) => (t === 1 ? straightArms(s) : undefined);

const standingPressBase: Pose = { torso: 3, head: 0, ...SPLIT_STANCE, arms: ARMS_LATER };
/** An arm by the way its upper arm and forearm point (torso frame). */
function armAlong(upper: V, fore: V): ArmPlace {
  const e = mul(norm(upper), BODY.upperArm);
  const to = add(e, mul(norm(fore), FORE_GRIP));
  const line = norm(to);
  return { hand: add(SHOULDER, to), pole: sub(e, mul(line, dot(e, line))) };
}
/** Keyframes of handles pressed away. Half way between moving the hands evenly and straightening the
 * elbows evenly, since the first snaps the elbows at the end and the second jumps the hands at the start;
 * the hands stay wide at first and come in late, so the forearms keep behind the handles. */
function pressAway(base: Pose, from: ArmPlace, to: ArmPlace, steps = 8) {
  const whole = len(sub(to.hand, from.hand));
  const even = reversed(lowerBar(base, to, from, steps)).map((p) => len(sub((p.arms as ArmPlace).hand, from.hand)) / whole);
  return fromKeys(
    even.map((k, i) => {
      const u = (k + i / steps) / 2;
      const hand = lerpV(from.hand, to.hand, u);
      hand[0] = from.hand[0] + (to.hand[0] - from.hand[0]) * u * u;
      return { ...base, arms: { hand, pole: lerpV(from.pole, to.pole, u) } };
    }),
  );
}
// The forearms point straight ahead, behind the handles.
const CABLE_PRESS_LOW = armAlong([0.58, -0.6, -0.55], [-0.05, 0.05, 1]);
const CABLE_PRESS_END = reachAlong([-0.18, -0.06, 1], [0.7, -0.5, -0.2]);
const standingCablePress: Demo = {
  ...pressAway(standingPressBase, CABLE_PRESS_LOW, CABLE_PRESS_END),
  prop: "none",
  gear: twoCables(standingPressBase, 112, -30, 85),
  palm: [
    [0, -1, 0],
    [0, -1, 0],
  ],
  cues: [
    { says: "Stand centred between the pulleys in a split stance, a few small steps forward so the cables are tight.", source: FV_STANDING_PRESS, check: splitFeet },
    { says: "Keep your elbows about 45–70° out from your body, not level with your shoulders.", source: FV_STANDING_PRESS, check: elbowsBetween(0, 40, 72) },
    { says: "Press the handles forward until they meet, without leaning into it.", source: ORIGYM_CABLE_PRESS, check: (s, t) => (leanOf(s) > 10 ? `torso ${f1(leanOf(s))}° forward` : handsMeet(10)(s, t)) },
    { says: "Let your arms come back slowly until you feel a stretch in your chest.", source: FV_STANDING_PRESS },
  ],
};

const seatedPressBase: Pose = { ...SEATED, torso: -8, arms: ARMS_LATER };
const seatedCablePress: Demo = {
  ...pressAway(seatedPressBase, armAlong([0.58, -0.75, -0.2], [-0.05, 0.05, 1]), CABLE_PRESS_END),
  prop: "none",
  gear: [seat(seatedPressBase), ...backPad(seatedPressBase, 0.1, 1.05), ...twoCables(seatedPressBase, 88, -30, 85)],
  palm: [
    [0, -1, 0],
    [0, -1, 0],
  ],
  cues: [
    { says: "Sit between the pulleys with your back tight against the bench and the handles at about chest height.", source: ORIGYM_CABLE_PRESS },
    { says: "Start with your elbows bent to about 90°.", source: ORIGYM_CABLE_PRESS, check: (s, t) => (t === 0 && Math.abs(elbowBend(s) - 90) > 25 ? `elbow bent ${f1(elbowBend(s))}°` : undefined) },
    { says: "Press the handles forward and together until your arms are straight, without snapping your elbows locked.", source: ORIGYM_CABLE_PRESS, check: (s, t) => straightAtEnd(s, t) ?? handsMeet(10)(s, t) },
  ],
};

const inclineCableBase: Pose = { ...INCLINE, arms: ARMS_LATER };
const inclineCablePress: Demo = {
  ...fromKeys(reversed(pressOver(inclineCableBase, [0.72, -0.62, 0.3]))),
  prop: "none",
  gear: [seat(inclineCableBase), ...backPad(inclineCableBase, 0.05, 1.3), ...twoCables(inclineCableBase, 12, -34, 85)],
  palm: [
    [0, 0, 1],
    [0, 0, 1],
  ],
  cues: [
    { says: "Set the bench to 30–45° between two pulleys at their lowest setting.", source: LIFTOSAUR_INCLINE_CABLE, check: benchAngle },
    { says: "Start with the handles beside your upper chest, elbows partway out from your body.", source: ACE_INCLINE_CABLE, check: elbowsBetween(0, 35, 75) },
    { says: "Pull your shoulder blades down and back and keep them there, your whole back on the pad.", source: ACE_INCLINE_CABLE },
    {
      says: "Press up until your arms are straight but not locked, the handles about level with the top of your head.",
      source: ACE_INCLINE_CABLE,
      check: (s, t) => (t === 1 && s.arms[0]!.tip[1] < s.head[1] ? "hands below the head at the end" : straightAtEnd(s, t)),
    },
  ],
};

const flatCableFly: Demo = {
  ...fromKeys(reversed(sweep(FLAT_BASE, [-0.2, 0, 1], [1, 0, -0.02], FLY_REACH, [0.6, -0.2, -0.8]))),
  prop: "none",
  gear: [flatBench(FLAT_BASE), ...twoCables(FLAT_BASE, 12, -44, 100)],
  palm: [
    [0, 1, 0],
    [-1, 0, 0],
  ],
  cues: [
    {
      says: "Lie flat on a bench between two low pulleys, arms out to your sides in a T.",
      source: FV_LYING_FLY,
      check: (s, t) => (t === 0 ? armsLevel(s, 1) : undefined),
    },
    { ...softFly, source: FV_LYING_FLY },
    { says: "Bring the handles together over your chest and pause.", source: FV_LYING_FLY, check: handsMeet(12) },
    { says: "Lower until you feel a slight stretch in your chest, your back flat and your feet planted.", source: FV_LYING_FLY },
  ],
};

const inclineCableFly: Demo = {
  ...fromKeys(sweep(inclineCableBase, add([-0.2, 0, 0], inTorso([0, 1, 0], -50)), [1, 0, -0.02], FLY_REACH, [0.6, -0.2, -0.8])),
  prop: "none",
  gear: [seat(inclineCableBase), ...backPad(inclineCableBase, 0.05, 1.3), ...twoCables(inclineCableBase, 12, -34, 100)],
  palm: FLY_PALM,
  cues: [
    { says: "Set the bench to 30–45° between two low pulleys.", source: FV_INCLINE_FLY, check: benchAngle },
    { ...softFly, source: FV_INCLINE_FLY },
    {
      says: "Hold your hands together above your upper chest, arms pointing at the ceiling.",
      source: FV_INCLINE_FLY,
      check: (s, t) => (t === 0 && gripHalf(s) > 12 ? `hands ${f1(gripHalf(s))} from the middle` : undefined),
    },
    { says: "Lower your arms out to the sides until you feel a slight stretch in your chest, then bring them back together.", source: FV_INCLINE_FLY, check: armsLevel },
  ],
};

const lowCrossoverBase: Pose = { torso: 8, head: -6, ...SPLIT_STANCE, arms: ARMS_LATER };
const lowCableCrossover: Demo = {
  ...fromKeys(sweep(lowCrossoverBase, [0.5, -1, -0.3], [-0.2, -0.12, 1], FLY_REACH, [0.3, -0.6, -1])),
  prop: "none",
  gear: twoCables(lowCrossoverBase, 12, -30, 85),
  palm: [
    [0, 0, 1],
    [-0.4, 0.9, 0],
  ],
  cues: [
    { says: "Set the pulleys at their lowest, step forward into a split stance and lean slightly forward.", source: LEGION_LOW_FLY, check: splitFeet },
    {
      says: "Start with your arms slightly behind your body, palms facing forward.",
      source: LEGION_LOW_FLY,
      check: (s, t) => (t === 0 && handAlong(s).out > 0 ? "hands in front of the body at the start" : undefined),
    },
    { says: "Keep a slight bend in your elbows, no more than about 30°.", source: LEGION_LOW_FLY, check: softElbows(10, 32) },
    {
      says: "Bring your hands up and together in front of your chest. There's no need to go as high as your chin.",
      source: LEGION_LOW_FLY,
      check: (s, t) => {
        if (t !== 1) return undefined;
        const up = handAlong(s).up;
        return up < 28 || up > 48 ? `hands ${f1(up)} up the torso` : handsMeet(12)(s, t);
      },
    },
  ],
};

// One high cable, on the working (left) side; the other arm rests (Grant, 2026-12-23: not a cable in
// each hand). The leg further from the machine is forward.
const singleCrossoverBase: Pose = {
  torso: 8,
  head: -6,
  hip: [0, 88, -15],
  legs: SPLIT_STANCE.legsR,
  legsR: SPLIT_STANCE.legs,
  arms: ARMS_LATER,
  armsR: { abd: 9, flex: 6, turn: 0, elbow: 10 },
};
const singleArmCrossover: Demo = {
  ...fromKeys(sweep(singleCrossoverBase, [1, 0.04, -0.05], [-0.45, -0.5, 1], FLY_REACH, [0.3, -0.6, -0.8])),
  prop: "none",
  oneSide: true,
  viewFrom: "left",
  gear: [{ kind: "cable", pulley: nearHips(singleCrossoverBase, 190, -15, 85), grip: "left", stack: [1, 0, 0], post: true }],
  palmR: [-1, 0, 0],
  palm: [
    [0, 0, 1],
    [-1, 0, 0],
  ],
  cues: [
    {
      says: "Stand side-on to one high cable and hold it in the hand nearest the machine, the leg further away in front.",
      source: COACH_ONE_ARM_FLY,
      check: (s) => (s.legs[1]!.end[2] - s.legs[0]!.end[2] < 15 ? "the far leg isn't in front" : undefined),
    },
    { says: "Use your free arm to help you stay steady.", source: BARBEND_CROSSOVER },
    { says: "Keep a slight bend in your elbow, the same the whole way.", source: FV_HIGH_LOW, check: softElbows(10, 40) },
    {
      says: "Pull the cable slowly down and across your body, then let it back with control.",
      source: COACH_ONE_ARM_FLY,
      check: (s, t) => {
        const a = s.arms[0]!;
        const down = a.root[1] - a.tip[1];
        if (t === 0) return Math.abs(down) > 8 ? `hand ${f1(-down)} from shoulder height` : undefined;
        if (t !== 1) return undefined;
        return down < 10 || a.tip[0] > s.hip[0] ? "the hand isn't down and across the body" : undefined;
      },
    },
    { says: "Brace your middle so the cable can't turn you.", source: COACH_ONE_ARM_FLY },
  ],
};

// Iron cross: from a T, straight arms pulled down to the sides.
const ironCrossBase: Pose = { torso: 0, head: 0, arms: ARMS_LATER, legs: { flex: 0, abd: 6, knee: 4, ankle: 0 } };
const cableIronCross: Demo = {
  ...fromKeys(sweep(ironCrossBase, [1, 0, 0.04], [0.24, -1, 0.1], LONG_ARMS, [0, 0, -1])),
  prop: "none",
  gear: twoCables(ironCrossBase, 195, 0, 100),
  palm: [
    [0, -1, 0],
    [-1, 0, 0],
  ],
  cues: [
    {
      says: "Stand in the middle of two high pulleys, a handle in each hand, your hands at shoulder height.",
      source: FV_HIGH_LOW,
      check: (s, t) => {
        if (t !== 0) return undefined;
        const h = s.arms[0]!.tip[1] - s.arms[0]!.root[1];
        return Math.abs(h) > 6 ? `hands ${f1(h)} from shoulder height` : undefined;
      },
    },
    { says: "Brace your middle and stay upright: only your arms move, not your body.", source: FV_HIGH_LOW, check: (s) => (leanOf(s) > 5 ? `torso ${f1(leanOf(s))}° off upright` : undefined) },
    { says: "Hold your elbows rigid the whole way, so your chest does the pulling.", source: FV_HIGH_LOW, check: straightArms },
  ],
};

/** A Smith machine's bar rides straight up and down: straight arms directly over `low`, where it touches. */
function smithKeys(base: Pose, low: ArmPlace): Pose[] {
  const up = inTorso([0, 1, 0], base.torso);
  const from = sub(low.hand, SHOULDER);
  const b = dot(from, up);
  const rise = -b + Math.sqrt(b * b + HANG * HANG - dot(from, from));
  return lowerBar(base, { hand: add(low.hand, mul(up, rise)), pole: low.pole }, low);
}
const straightPath = (s: Skeleton, t: number) => (t === 0 ? straightArms(s) : undefined);
const smithGrip = (source: string): Cue => ({ says: "Grip the bar slightly wider than your shoulders.", source, check: gripBetween(22, 36) });
const smithInclinePress: Demo = {
  ...fromKeys(smithKeys(inclineStart, onChest(0.8, BENCH_GRIP, BENCH_POLE))),
  prop: "barbell",
  gear: [...inclineBenchPress.gear!, { kind: "smith" }],
  palm: inclineBenchPress.palm,
  cues: [
    { says: "Lie back on the incline bench, pull your shoulder blades together and down, and hold your chest up.", source: SL_SMITH_INCLINE, check: benchAngle },
    smithGrip(SL_SMITH_INCLINE),
    { says: "Lower the bar with control until it touches your upper chest.", source: SL_SMITH_INCLINE, check: touches(0.8, 1, "upper chest") },
    { says: "Press it back up on its straight path.", source: SL_SMITH_INCLINE, check: straightPath },
  ],
};
const smithDeclinePress: Demo = {
  ...fromKeys(smithKeys(declineStart, onChest(0.55, BENCH_GRIP, BENCH_POLE))),
  prop: "barbell",
  raise: DECLINE_RAISE,
  gear: [...DECLINE_GEAR!, { kind: "smith" }],
  palm: TO_FEET,
  cues: [
    { says: "Set the bench in a decline and hook your legs under the pads.", source: SL_DECLINE, check: headLow },
    smithGrip(SL_SMITH_BENCH),
    { says: "Lower the bar under control until it touches the bottom of your chest.", source: SL_DECLINE, check: touches(0.55, 1, "bottom of the chest") },
    { says: "Press it back up on its straight path.", source: SL_SMITH_BENCH, check: straightPath },
  ],
};

// Plate-loaded presses: a reclined seat pressing up and away, and an upright one pressing down and away.
const handlesAt = (lo: number, hi: number) => (s: Skeleton, t: number) => {
  if (t !== 0) return undefined;
  const up = handAlong(s).up / BODY.torso;
  return up < lo || up > hi ? `handles ${f1(up * 100)}% up the torso` : undefined;
};
const leverageInclineBase: Pose = { ...SEATED, torso: -32, arms: ARMS_LATER };
const leverageIncline: Demo = {
  ...pressAway(leverageInclineBase, armAlong([0.65, -0.42, -0.55], [-0.02, 0.2, 1]), reachAlong([0.08, 0.14, 1], [0.7, -0.6, -0.2], LONG_ARMS)),
  prop: "none",
  gear: [seat(leverageInclineBase), ...backPad(leverageInclineBase, 0.05, 1.3), sideLevers(leverageInclineBase, 130, -75, 50)],
  palm: [
    [0, -0.8, 0.6],
    [0, -0.6, 0.8],
  ],
  cues: [
    { says: "Set the seat so the handles line up with your upper chest.", source: WESTERN_INCLINE, check: handlesAt(0.7, 0.95) },
    { says: "Keep your back flat on the pad and your feet planted, and take an overhand grip.", source: WESTERN_INCLINE },
    { says: "Press the handles away with control, stopping just short of locking your elbows, then lower them slowly.", source: WESTERN_INCLINE, check: straightAtEnd },
  ],
};
const leverageDeclineBase: Pose = { ...SEATED, torso: -10, arms: ARMS_LATER };
const leverageDecline: Demo = {
  ...pressAway(leverageDeclineBase, armAlong([0.55, -0.62, -0.5], [-0.02, -0.02, 1]), reachAlong([0.1, -0.42, 1], [0.7, -0.2, -0.2], LONG_ARMS)),
  prop: "none",
  gear: [seat(leverageDeclineBase), ...backPad(leverageDeclineBase, 0.1, 1.05), sideLevers(leverageDeclineBase, 160, -30, 50)],
  palm: [
    [0, -1, 0],
    [0, -1, -0.4],
  ],
  cues: [
    { says: "Set the seat so the handles line up with your lower chest, your back against the pad.", source: JEFIT_DECLINE_MACHINE, check: handlesAt(0.45, 0.62) },
    { says: "Press the handles forward until your arms are extended, without locking your elbows.", source: JEFIT_DECLINE_MACHINE, check: straightAtEnd },
    { says: "Hold briefly, then return to the start.", source: JEFIT_DECLINE_MACHINE },
  ],
};

// --- Chest: imported push-ups (and a palm press) --------------------------------------------------
const NASM_DECLINE_PUSH_UP = "NASM, Decline Push-Up: https://www.nasm.org/resource-center/exercise-library/decline-push-up";
const SL_DECLINE_PUSH_UP = "StrengthLog, How to Do Decline Push-Up: https://www.strengthlog.com/decline-push-up/";
const NASM_INCLINE_PUSH_UP = "NASM, Incline Push-Up: https://www.nasm.org/resource-center/exercise-library/incline-push-up";
const SHRED_INCLINE_PUSH_UP = "University of Calgary (SHRED injuries), Incline push-ups: https://ucalgary.ca/shred-injuries/all-sports/ice-hockey/scap-push-ups";
const PUREGYM_WIDE_PUSH_UP = "PureGym, How To Do Wide Grip Push Ups: https://puregym.com/exercises/chest/press-up/wide-grip-push-ups";
const HEALTHLINE_WIDE_PUSH_UP = "Healthline, Wide Pushups: https://www.healthline.com/health/exercise-fitness/wide-pushups";
const WORKOUTLABS_REVERSE_PUSH_UP = "WorkoutLabs, Reverse Grip Barbell Push Ups: https://workoutlabs.com/exercise-guide/reverse-grip-barbell-push-ups-press-ups/";
const SUSSEX_BAR_PUSH_UP = "University of Sussex Sport, Olympic or Smith Machine Push Up: https://www.sussex.ac.uk/sport/documents/olympic-smith-machine-push-up.pdf";
const FV_ONE_ARM_PUSH_UP = "Fitness Volt, Single Arm Push Up: https://fitnessvolt.com/one-arm-push-up/";
const NASM_ARCHER = "NASM, Archer Push-Up: https://www.nasm.org/resource-center/exercise-library/archer-push-up";
const PUREGYM_ARCHER = "PureGym, How To Do Archer Push Ups: https://www.puregym.com/exercises/chest/press-up/archer-push-ups/";
const TRX_PUSH_UP = "TRX, How to Do a TRX Pushup: https://www.trxtraining.com/blogs/news/trx-push-up";
const JEFIT_SQUEEZE = "JEFIT, Isometric Chest Press: https://www.jefit.com/exercises/849/Isometric-Chest-Squeeze";
const GREATIST_ISOMETRIC = "Greatist, Isometric Exercises (prayer pose): https://greatist.com/move/isometric-exercises";

interface PushUpSetup {
  /** Each hand's distance from the middle. */
  grip: number;
  /** How high the hands are: the surface they lie on, or the middle of the bar or handles. */
  hands?: number;
  /** How high the box under the toes is. */
  feet?: number;
  /** Fists around a bar or handles, not hands lying flat. */
  bar?: true;
  /** The gap left between the chest and the hands' height at the bottom. */
  gap: number;
  /** Which part of the torso comes down between the hands (0 hips, 1 the top). */
  touch?: number;
  /** Each leg's angle out to its side. */
  abd?: number;
  /** How much nearer the shoulders the model's hands are held than the skeleton's: a closed fist
   * reaches less far than the skeleton's, and a steep body stands further back on its toes. */
  near?: number;
  /** How far short of straight the arms stop at the top. */
  slack?: number;
  pole: V;
}
/** A push-up with the hands and feet anywhere: the bottom puts the chest at the hands, the top
 * straightens the arms, and the body turns about the balls of the feet between them. */
function pushUpFrom(o: PushUpSetup) {
  const { grip, hands = 0, feet = 0, touch = 0.68, abd = 3 } = o;
  const body = (lean: number, shift = 0): Pose => {
    const legs = { ...PUSH_UP_LEGS, abd: abd + shift };
    return { torso: lean, head: 0, arms: HANG_AT_SIDES, legs, legsR: { ...legs, abd: abd - shift } };
  };
  /** A point from the ball of the left foot, y from the floor. */
  const fromBall = (s: Skeleton, v: V): V => add(sub(v, ballOf(s)), [0, BALL_UP + feet, 0]);
  const solve = (tooHigh: (s: Skeleton) => boolean): number => {
    let [lo, hi] = [25, 115];
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (tooHigh(bodyOf(body(mid)))) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  };
  const chest = (s: Skeleton) => fromBall(s, onTorso(s, touch, CHEST + o.gap));
  const bottom = solve((s) => chest(s)[1] > hands);
  const low = bodyOf(body(bottom));
  const middle = low.hip[0] - ballOf(low)[0];
  const holdAt = (side: 1 | -1): V => [middle + side * grip, hands - (o.bar ? 0 : FLAT_HAND), chest(low)[2]];
  const reach = (s: Skeleton) => len(sub(fromBall(s, s.arms[0]!.root), holdAt(1)));
  const top = solve((s) => reach(s) > HANG - 0.14 - (o.slack ?? 0));
  /** The pose at a lean, the body moved `shift` degrees of leg angle to its left, the hands `lift`
   * off the floor. */
  const at = (lean: number, shift = 0, lift = 0): Pose => {
    const p = body(lean, shift);
    const s = bodyOf(p);
    const hand = (side: 1 | -1): ArmPlace => {
      const v = inTorso(sub(add(add(holdAt(side), [0, lift, 0]), sub(ballOf(s), [0, BALL_UP + feet, 0])), s.hip), lean);
      return { hand: side === 1 ? v : mirrorX(v), pole: o.pole };
    };
    return { ...p, arms: hand(1), armsR: hand(-1) };
  };
  const high = bodyOf(body(top));
  const up = sub(fromBall(high, high.arms[0]!.root), holdAt(1));
  const near = mul(norm([0, up[1], up[2]]), o.near ?? 0);
  const z = holdAt(1)[2] + TOE_Z + near[2];
  const y = hands + near[1];
  return {
    at,
    top,
    bottom,
    /** Where the model's hands are (floor frame): the wrists of flat hands on `y`, or the bar. */
    z,
    y,
    rep: {
      ...fromKeys([at(top), at((top + bottom) / 2), at(bottom)]),
      prop: "none" as const,
      hold: [grip, y + (o.bar ? 0 : 5), z + (o.bar ? 0 : PALM_AHEAD)] as V,
      toes: true as const,
      ...(o.bar ? {} : { hands: "flat" as const }),
      ...(feet ? { raise: feet } : {}),
      palm: [
        [0, -1, 0],
        [0, -1, 0],
      ] as [V, V],
    },
  };
}
const bodyLine = (s: Skeleton) => (hipBendOff(s) > 6 ? `hips ${f1(hipBendOff(s))}° out of line` : undefined);
/** At the bottom: the chest within `gap` of the hands' height (their wrists, for flat hands). */
const chestDown = (gap: number, flatHands = true) => (s: Skeleton, t: number) => {
  if (t !== 1) return undefined;
  const off = chestOf(s)[1] - s.arms[0]!.tip[1] - (flatHands ? FLAT_HAND : 0);
  return off > gap ? `chest ${f1(off)} above the hands` : undefined;
};
const handsBetween = (lo: number, hi: number) => (s: Skeleton) => {
  const w = gripHalf(s);
  return w < lo || w > hi ? `hands ${f1(w)} from the middle` : undefined;
};
/** At the bottom, how far the upper arm points out from the body's sides. */
const elbowsOut = (lo: number, hi: number) => (s: Skeleton, t: number) => {
  if (t !== 1) return undefined;
  const a = s.arms[0]!;
  const d = sub(a.mid, a.root);
  const out = (Math.atan2(Math.abs(dot(d, s.axes.x)), -dot(d, s.axes.y)) * 180) / Math.PI;
  return out < lo || out > hi ? `elbows ${f1(out)}° out from the body` : undefined;
};
const straightAtTop = (s: Skeleton, t: number) => (t === 0 ? straightArms(s) : undefined);

const BOX = 30; // 12 inches
const declinePushUpAt = pushUpFrom({ grip: 26, feet: BOX, gap: 7, pole: [0.8, -0.7, -1] });
const declinePushUp: Demo = {
  ...declinePushUpAt.rep,
  gear: [{ kind: "bench", top: [0, BOX, 1], size: [60, 42] }],
  cues: [
    { says: "Hands on the floor a little wider than your shoulders, feet up on a low box or bench.", source: NASM_DECLINE_PUSH_UP, check: handsBetween(22, 30) },
    { says: "Make a straight line from head to feet, stomach braced.", source: SL_DECLINE_PUSH_UP, check: bodyLine },
    { says: "Lower until your chest nearly touches the floor, elbows about 45° from your body.", source: NASM_DECLINE_PUSH_UP, check: (s, t) => chestDown(10)(s, t) ?? elbowsOut(35, 65)(s, t) },
    { says: "Push back up until your arms are straight.", source: SL_DECLINE_PUSH_UP, check: straightAtTop },
    { says: "Don't let your hips sag.", source: NASM_DECLINE_PUSH_UP },
  ],
};

const PUSH_UP_BENCH = 45;
const inclinePushUpAt = pushUpFrom({ grip: 25, hands: PUSH_UP_BENCH, gap: 2, near: 2.5, abd: 0, pole: [0.8, -0.7, -1] });
const inclinePushUp: Demo = {
  ...inclinePushUpAt.rep,
  gear: [{ kind: "bench", top: [0, inclinePushUpAt.y, inclinePushUpAt.z + 14], size: [110, 32] }],
  cues: [
    { says: "Hands on the edge of a bench, a little wider than your shoulders, toes on the floor.", source: NASM_INCLINE_PUSH_UP, check: handsBetween(22, 30) },
    { says: "Make a straight line from head to ankles.", source: SHRED_INCLINE_PUSH_UP, check: bodyLine },
    { says: "Lower your chest to the edge of the bench, elbows about 45° from your body.", source: SHRED_INCLINE_PUSH_UP, check: (s, t) => chestDown(6)(s, t) ?? elbowsOut(35, 65)(s, t) },
    { says: "Tuck your chin and keep your neck long, in line with your back.", source: SHRED_INCLINE_PUSH_UP },
  ],
};

/** A fixed bar at waist height across two posts, to push up from. */
const PUSH_UP_BAR = 75;
const pushUpBar = ({ y, z }: { y: number; z: number }): Gear[] => [
  { kind: "block", at: [0, y, z], size: [130, 3, 3] },
  ...[63, -63].map((x): Gear => ({ kind: "block", at: [x, 60, z], size: [5, 120, 5] })),
];
const wideInclineAt = pushUpFrom({ grip: 38, hands: PUSH_UP_BAR, bar: true, gap: 6.5, near: 6, abd: 0, pole: [1, -0.25, -0.8] });
const wideInclinePushUp: Demo = {
  ...wideInclineAt.rep,
  gear: pushUpBar(wideInclineAt),
  palm: [
    [0, -0.8, -0.6],
    [0, -0.8, -0.6],
  ],
  cues: [
    { says: "Hold a fixed bar well wider than your shoulders, feet back so your body leans.", source: PUREGYM_WIDE_PUSH_UP, check: handsBetween(32, 46) },
    { says: "Keep your back straight and your head still, in one line with your legs.", source: SUSSEX_BAR_PUSH_UP, check: bodyLine },
    { says: "Bend your elbows out to the sides and lower your chest to the bar.", source: PUREGYM_WIDE_PUSH_UP, check: (s, t) => chestDown(6, false)(s, t) ?? elbowsOut(55, 90)(s, t) },
    { says: "Control the way down, then push until your arms are straight.", source: PUREGYM_WIDE_PUSH_UP, check: straightAtTop },
  ],
};
const reverseInclineAt = pushUpFrom({ grip: 20, hands: PUSH_UP_BAR, bar: true, gap: 5, near: 4.5, slack: 1, abd: 0, touch: 0.55, pole: [0.25, -1, -0.8] });
const reverseInclinePushUp: Demo = {
  ...reverseInclineAt.rep,
  gear: pushUpBar(reverseInclineAt),
  palm: [
    [0, 0.8, 0.6],
    [0, 0.8, 0.6],
  ],
  cues: [
    { says: "Hold a fixed bar underhand, and check it can't roll or slide.", source: WORKOUTLABS_REVERSE_PUSH_UP },
    { says: "Keep your back straight and your head still, in one line with your legs.", source: SUSSEX_BAR_PUSH_UP, check: bodyLine },
    { says: "Lower slowly until your chest barely touches the bar, elbows passing close to your ribs.", source: WORKOUTLABS_REVERSE_PUSH_UP, check: (s, t) => chestDown(9, false)(s, t) ?? elbowsOut(0, 35)(s, t) },
    { says: "Push back up by squeezing your chest.", source: WORKOUTLABS_REVERSE_PUSH_UP },
  ],
};

const widePushUpAt = pushUpFrom({ grip: 40, gap: 6, touch: 0.74, pole: [1, -0.25, -1] });
const widePushUp: Demo = {
  ...widePushUpAt.rep,
  cues: [
    { says: "Hands wider than your shoulders, fingers forward or turned out a little.", source: HEALTHLINE_WIDE_PUSH_UP, check: handsBetween(32, 46) },
    { says: "Keep a straight line from head to heels: hips neither sagging nor pointing up.", source: HEALTHLINE_WIDE_PUSH_UP, check: bodyLine },
    { says: "Bend your elbows out to the sides and lower your chest close to the floor.", source: PUREGYM_WIDE_PUSH_UP, check: (s, t) => chestDown(9)(s, t) ?? elbowsOut(55, 90)(s, t) },
    { says: "Control the way down, then push until your arms are straight.", source: PUREGYM_WIDE_PUSH_UP, check: straightAtTop },
  ],
};

const singlePushUpAt = pushUpFrom({ grip: 20, gap: 9, abd: 17, pole: [0.8, -0.7, -1] });
/** The free hand rests in the small of the back. */
const behindBack = (p: Pose): Pose => ({ ...p, armsR: { hand: [1, 5, -12.5], pole: [1, -0.4, 0.1] } });
const singleArmPushUp: Demo = {
  ...singlePushUpAt.rep,
  ...fromKeys([singlePushUpAt.top, (singlePushUpAt.top + singlePushUpAt.bottom) / 2, singlePushUpAt.bottom].map((l) => behindBack(singlePushUpAt.at(l)))),
  oneHand: true,
  oneSide: true,
  viewFrom: "left",
  palmR: [0, 1, 0],
  cues: [
    {
      says: "Set your feet wide apart, for a steadier base.",
      source: FV_ONE_ARM_PUSH_UP,
      check: (s) => (len(sub(s.legs[0]!.end, s.legs[1]!.end)) < 50 ? "feet close together" : undefined),
    },
    { says: "Put your free arm behind your back.", source: FV_ONE_ARM_PUSH_UP },
    { says: "Keep your body straight, without letting your hips sink.", source: FV_ONE_ARM_PUSH_UP },
    {
      says: "Lower until your upper arm is about level with the floor, elbow about 45° from your body.",
      source: FV_ONE_ARM_PUSH_UP,
      check: (s, t) => {
        if (t !== 1) return undefined;
        const a = s.arms[0]!;
        const up = (Math.asin((a.mid[1] - a.root[1]) / BODY.upperArm) * 180) / Math.PI;
        return up < -20 ? `upper arm still ${f1(-up)}° below level` : elbowsOut(30, 65)(s, t);
      },
    },
    { says: "Build up to about 20 good two-arm push-ups first.", source: FV_ONE_ARM_PUSH_UP },
  ],
};

// Side to side: low over one hand, up through the middle, low over the other.
const wiperAt = pushUpFrom({ grip: 52, gap: 8, touch: 0.74, abd: 0, slack: 5, pole: [1, -0.4, -1] });
const WIPER_SHIFT = 9;
const isometricWipers: Demo = {
  ...wiperAt.rep,
  ...fromKeys([wiperAt.at(wiperAt.bottom, WIPER_SHIFT), wiperAt.at(wiperAt.top), wiperAt.at(wiperAt.bottom, -WIPER_SHIFT)]),
  cues: [
    { says: "Start in a push-up with your hands wider than your shoulders, and leave them there.", source: PUREGYM_ARCHER, check: handsBetween(40, 56) },
    {
      says: "Shift your weight to one side and lower over that hand: that elbow bends, the other arm stays nearly straight.",
      source: NASM_ARCHER,
      check: (s, t) => {
        if (t !== 0 && t !== 1) return undefined;
        const bend = (i: number) => deg(sub(s.arms[i]!.mid, s.arms[i]!.root), sub(s.arms[i]!.tip, s.arms[i]!.mid));
        const [low, far] = t === 0 ? [bend(1), bend(0)] : [bend(0), bend(1)];
        return low < 80 || far > 50 ? `elbows bent ${f1(low)}° and ${f1(far)}°` : undefined;
      },
    },
    { says: "Push up through the bent arm, then go down to the other side.", source: PUREGYM_ARCHER },
    { says: "Keep a straight line from head to heels, without twisting.", source: NASM_ARCHER, check: (s) => (hipBendOff(s) > 13 ? `hips ${f1(hipBendOff(s))}° out of line` : undefined) },
  ],
};

const STRAP_HANDLES = 15;
const suspendedAt = pushUpFrom({ grip: 30, hands: STRAP_HANDLES, bar: true, gap: 0, near: 6, abd: 0, touch: 0.74, pole: [0.8, -0.7, -1] });
const suspendedPushUp: Demo = {
  ...suspendedAt.rep,
  // Two straps from the top of a rack, clear of the arms, its posts ahead of the head.
  gear: ([1, -1] as const).map((side): Gear => ({ kind: "cable", pulley: [side * 64, 195, suspendedAt.z + 45], grip: side === 1 ? "left" : "right", stack: [0, 0, 1], post: 100 })),
  palm: [
    [0, -0.3, -1],
    [0, -0.3, -1],
  ],
  cues: [
    { says: "Hold the handles about shoulder width apart, wrists straight, straps fully let out from a sturdy anchor.", source: TRX_PUSH_UP, check: handsBetween(16, 32) },
    { says: "Keep your head, neck and back in one line, on the balls of your feet.", source: TRX_PUSH_UP, check: bodyLine },
    { says: "Lower until your chest is between your hands, elbows about 45° from your body.", source: TRX_PUSH_UP, check: (s, t) => chestDown(4, false)(s, t) ?? elbowsOut(35, 65)(s, t) },
    { says: "Press back up without swinging or letting your hips sag.", source: TRX_PUSH_UP },
  ],
};

const squeezePose: Pose = {
  torso: 0,
  head: 0,
  legs: { flex: 0, abd: 4, knee: 0, ankle: 0 },
  arms: { hand: [-1.8, BODY.torso * 0.58, 36], pole: [1, -0.5, -0.3] },
};
const isometricSqueeze: Demo = {
  start: squeezePose,
  end: squeezePose,
  prop: "none",
  hands: "open",
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    {
      says: "Bend your arms to about 90° in front of your chest, palms together.",
      source: JEFIT_SQUEEZE,
      check: (s) => {
        const a = s.arms[0]!;
        const bend = deg(sub(a.mid, a.root), sub(a.tip, a.mid));
        return bend < 75 || bend > 105 ? `elbows bent ${f1(bend)}°` : undefined;
      },
    },
    { says: "Press your hands into each other until your chest tightens, and hold 15 to 30 seconds.", source: JEFIT_SQUEEZE },
    { says: "Keep your shoulders down and level.", source: GREATIST_ISOMETRIC },
    { says: "Keep breathing: don't hold your breath.", source: GREATIST_ISOMETRIC },
  ],
};

// --- Chest: imported kettlebell floor presses, bands and the Svend press ------------------------

const SL_KB_FLOOR = "StrengthLog, Kettlebell Floor Press: https://www.strengthlog.com/kettlebell-floor-press/";
const LYFTA_EXTENDED = "Lyfta, Kettlebell Extended Range One Arm Press on Floor: https://www.lyfta.app/exercise/kettlebell-extended-range-one-arm-press-on-floor-6o7";
const FV_FLOOR_PRESSES = "Fitness Volt, Leg-Over Floor Press and its alternatives: https://fitnessvolt.com/substitute-exercises/leg-over-floor-press-alternatives/";
const BREAKING_KB_WRIST = "Breaking Muscle, The Proper Wrist Position for the Kettlebell Press: https://breakingmuscle.com/the-proper-wrist-position-for-the-kettlebell-press/";
const LIFTOSAUR_BAND_BENCH = "Liftosaur, Band Bench Press: https://www.liftosaur.com/exercises/band-bench-press";
const SWEAT_BAND_BENCH = "Sweat, Resistance Band Bench Press: https://sweat.com/exercises/resistance-band-bench-press";
const SL_BAND_FLY = "StrengthLog, Standing Resistance Band Chest Fly: https://www.strengthlog.com/?p=19728";
const CENTR_BAND_FLY = "Centr, Standing Banded Chest Fly: https://shop.hyroxequipment.centr.com/blogs/thewarmup/cpah-tutorial-standing-banded-chest-fly";
const BARBEND_SVEND = "BarBend, Svend Press: https://barbend.com/svend-press/";
const GGR_SVEND = "Garage Gym Reviews, Svend Press: https://www.garagegymreviews.com/svend-press";

/** Keyframes of a press from the floor: the upper arm resting on it `out` degrees from the side, the
 * forearm upright, then up to a straight arm over the shoulder. */
function floorPress(base: Pose, out = 45, steps = 6): Pose[] {
  const s = skeleton(base);
  const root = s.arms[0]!.root;
  const local = (v: V): V => [dot(v, s.axes.x), dot(v, s.axes.y), dot(v, s.axes.z)];
  const up: V = [0, 1, 0];
  const drop = (root[1] - s.hip[1] + ELBOW_UNDER) / BODY.upperArm;
  const across = Math.sqrt(1 - drop * drop);
  const a = (out * Math.PI) / 180;
  const low: V = [across * Math.sin(a), -drop, across * Math.cos(a)];
  const axis = norm(cross(up, low));
  const total = deg(up, low);
  return Array.from({ length: steps + 1 }, (_, i) => {
    const u = 1 - i / steps; // 1 on the floor, 0 pressed out
    const upper = rot(up, axis, 6 + (total - 6) * u);
    const fore = rot(up, axis, -6 * (1 - u) - 12 * Math.sin(Math.PI * u));
    return { ...base, arms: armAlong(local(upper), local(fore)) };
  });
}
const ELBOW_UNDER = 5; // how far below the hips' joints a resting elbow is
/** The hips' height, lying with the feet planted: the model's back rests on the floor here
 * (demo-clash.test.ts), its legs being a little longer than the skeleton's. */
const ON_BACK = 4.5;
const FLOOR_LEGS: LegPlant = { ankle: [14, BODY.ankle, 0], pole: [0.1, 1, 0.2] };
/** The free arm on the floor beside the body, or out to the side. */
const restingArm = (abd: number): ArmAngles => ({ abd, flex: 0, turn: 0, elbow: 5 });
const PALM_DOWN: V = [0, -1, 0];
const KB_TURN: Demo["palm"] = [FACING, [-0.5, 0, 1]];
const upperArmDown = (i: 0 | 1, when: number) => (s: Skeleton, t: number) => {
  if (t !== when) return undefined;
  const h = s.arms[i]!.mid[1] - s.hip[1];
  return h > -2 ? `elbow ${f1(h)} above the line of the back` : undefined;
};
const bellOverElbow = (s: Skeleton, t: number) => {
  if (t !== 0) return undefined;
  const d = len(flat(sub(s.arms[0]!.end, s.arms[0]!.mid)));
  return d > 5 ? `wrist ${f1(d)} off the elbow` : undefined;
};
const pressedOut = (s: Skeleton, t: number) => {
  if (t !== 1) return undefined;
  const d = len(flat(sub(s.arms[0]!.tip, s.arms[0]!.root)));
  return d > 8 ? `hand ${f1(d)} off the shoulder` : straightArms(s);
};
const straightWrist: Cue = { says: "Keep your wrist straight, in line with your forearm.", source: BREAKING_KB_WRIST };

const floorBase: Pose = { torso: -90, head: 0, hip: [0, ON_BACK, -50], legs: FLOOR_LEGS, arms: ARMS_LATER, armsR: restingArm(20) };
const oneArm = { prop: "kettlebell-rack", ground: true, oneSide: true, viewFrom: "left", palm: KB_TURN, palmR: PALM_DOWN } as const;
const oneArmFloorPress: Demo = {
  ...fromKeys(floorPress(floorBase)),
  ...oneArm,
  cues: [
    { says: "Lie on your back with your knees bent and your feet flat on the floor.", source: SL_KB_FLOOR },
    { says: "Start with your upper arm on the floor, about 45° out from your side, palm facing in.", source: FV_FLOOR_PRESSES, check: (s, t) => upperArmDown(0, 0)(s, t) ?? elbowsBetween(0, 30, 60)(s, t) },
    straightWrist,
    { says: "Press straight up to a straight arm, turning your wrist as you go.", source: FV_FLOOR_PRESSES, check: pressedOut },
    { says: "Lower slowly until your upper arm touches the floor.", source: SL_KB_FLOOR, check: bellOverElbow },
  ],
};

// The bent leg crosses over, rolling the body so the working shoulder lifts and the arm has further to go.
const extendedBase: Pose = {
  ...floorBase,
  hip: [0, ON_BACK + 1, -50],
  roll: -14,
  armsR: { ...restingArm(20), flex: 3 }, // that shoulder is the lower one
  legs: { ankle: [-27, BODY.ankle, -4], pole: [-0.5, 1, 0.2] },
  legsR: { ankle: [8, -0.5, 33], pole: [0, 1, 0.1], pitch: -72 },
};
const extendedFloorPress: Demo = {
  ...fromKeys(floorPress(extendedBase)),
  ...oneArm,
  cues: [
    {
      says: "Bend the leg on your working side and let that knee cross over your body; keep the other leg straight.",
      source: FV_FLOOR_PRESSES,
      check: (s) => (s.legs[0]!.mid[0] > s.hip[0] ? "knee not across the middle" : undefined),
    },
    { says: "Rest your free arm on the floor beside you to stay steady.", source: LYFTA_EXTENDED },
    { says: "Press straight up toward the ceiling.", source: LYFTA_EXTENDED, check: pressedOut },
    straightWrist,
    { says: "Lower all the way until your upper arm rests on the floor.", source: LYFTA_EXTENDED, check: (s, t) => upperArmDown(0, 0)(s, t) ?? bellOverElbow(s, t) },
  ],
};

const legOverBase: Pose = {
  ...floorBase,
  legs: { flex: 5.5, abd: -8, knee: 4, ankle: 0 },
  legsR: { flex: -3.5, abd: -2, knee: 0, ankle: 0 },
  armsR: restingArm(75),
};
const legOverFloorPress: Demo = {
  ...fromKeys(floorPress(legOverBase)),
  ...oneArm,
  cues: [
    {
      says: "Lie on the floor with the leg on your working side stretched out over the other leg.",
      source: FV_FLOOR_PRESSES,
      check: (s) => (s.legs[0]!.end[0] > s.hip[0] || s.legs[0]!.end[1] < s.legs[1]!.end[1] + 5 ? "the leg isn't over the other" : undefined),
    },
    { says: "Put your free arm out to the side for support.", source: FV_FLOOR_PRESSES },
    { says: "Press the kettlebell until your arm is straight.", source: FV_FLOOR_PRESSES, check: pressedOut },
    { says: "Lower until your elbow touches the floor, keeping the kettlebell above it.", source: FV_FLOOR_PRESSES, check: (s, t) => upperArmDown(0, 0)(s, t) ?? bellOverElbow(s, t) },
    straightWrist,
  ],
};

// One arm locked out while the other goes: left up, right down, right up, left down, and round again,
// slowing at each end.
const alternatingKeys = (() => {
  const press = fromKeys(floorPress({ ...floorBase, armsR: undefined }));
  const up = Array.from({ length: 9 }, (_, i) => poseAt(press as Demo, (1 - Math.cos((Math.PI * i) / 8)) / 2));
  const out = up.at(-1)!.arms;
  const left = up.map((k) => ({ ...k, armsR: out }));
  const right = up.map((k) => ({ ...k, arms: out, armsR: k.arms }));
  return [...left, ...reversed(right).slice(1), ...right.slice(1), ...reversed(left).slice(1)];
})();
const alternatingFloorPress: Demo = {
  ...fromKeys(alternatingKeys),
  prop: "kettlebell-racks",
  ground: true,
  cycle: true,
  palm: [FACING, KB_TURN[1]!, KB_TURN[1]!, KB_TURN[1]!, FACING],
  palmR: [KB_TURN[1]!, KB_TURN[1]!, FACING, KB_TURN[1]!, KB_TURN[1]!],
  cues: [
    { says: "Lie on your back, knees bent and feet flat, and press both kettlebells to straight arms.", source: SL_KB_FLOOR, check: (s, t) => (t === 0.5 ? straightArms(s) : undefined) },
    {
      says: "Lower one kettlebell until that upper arm touches the floor, the other staying locked out.",
      source: FV_FLOOR_PRESSES,
      check: (s, t) => {
        const off = upperArmDown(0, 0)(s, t) ?? upperArmDown(1, 0.5)(s, t);
        if (off || t !== 0) return off;
        const a = s.arms[1]!;
        const bend = deg(sub(a.mid, a.root), sub(a.end, a.mid));
        return bend > 15 ? `the other arm bent ${f1(bend)}°` : undefined;
      },
    },
    { says: "Press it back up, then lower the other one.", source: FV_FLOOR_PRESSES },
    { says: "Keep your elbows about 45° out from your sides.", source: FV_FLOOR_PRESSES, check: elbowsBetween(0, 30, 60) },
    straightWrist,
  ],
};

const bandBenchPress: Demo = {
  ...fromKeys(pressOver(FLAT_BASE, [0.62, -0.4, 0.62])),
  prop: "none",
  // Under the bench's legs at the head end.
  gear: [flatBench(FLAT_BASE), ...([1, -1] as const).map((side): Gear => ({ kind: "band", at: add(bodyOf(FLAT_BASE).hip, [side * 15, 5 - bodyOf(FLAT_BASE).hip[1], -88]), hand: side === 1 ? "left" : "right" }))],
  palm: TO_FEET,
  cues: [
    { says: "Run the band under the legs of the bench at the head end, and lie back with your feet firmly on the floor.", source: LIFTOSAUR_BAND_BENCH },
    { says: "Hold the handles over your chest about shoulder width apart, palms facing your feet, wrists straight.", source: LIFTOSAUR_BAND_BENCH, check: handOver },
    {
      says: "Lower your hands slowly until they're level with your chest, elbows about 45° from your body.",
      source: SWEAT_BAND_BENCH,
      check: (s, t) => {
        if (t !== 1) return undefined;
        const out = handAlong(s).out;
        return out < 4 || out > 22 ? `hands ${f1(out)} in front of the spine` : elbowsBetween(1, 30, 65)(s, t);
      },
    },
    { says: "Press back up. The band should stay stretched the whole way.", source: SWEAT_BAND_BENCH },
  ],
};

const bandCrossBase: Pose = { torso: 3, head: 0, ...SPLIT_STANCE, arms: ARMS_LATER };
const BAND_POST = -95;
const bandCrossover: Demo = {
  ...fromKeys(sweep(bandCrossBase, [1, 0, -0.08], [-0.24, 0, 1], FLY_REACH, [0.6, -0.4, -0.8], 6)),
  prop: "none",
  gear: [
    { kind: "block", at: nearHips(bandCrossBase, 95, BAND_POST), size: [8, 190, 8] },
    ...([1, -1] as const).map((side): Gear => ({ kind: "band", at: nearHips(bandCrossBase, 128, BAND_POST + 4, side * 3), hand: side === 1 ? "left" : "right", around: true })),
  ],
  palm: [
    [0, 0, 1],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Fix the band behind you at about chest height, and step forward until it's tight.", source: SL_BAND_FLY },
    { says: "Stand with one foot in front of the other for balance.", source: CENTR_BAND_FLY, check: splitFeet },
    { says: "Start with your arms out to the sides at chest height, no further back than your shoulders.", source: CENTR_BAND_FLY, check: (s, t) => (t === 0 ? armsLevel(s, 1) : undefined) },
    { says: "Bring your hands together in front of your chest, as if hugging a big ball.", source: CENTR_BAND_FLY, check: handsMeet(12) },
    { ...softFly, source: SL_BAND_FLY },
  ],
};

const svendBase: Pose = { torso: 0, head: 0, legs: { flex: 0, abd: 6, knee: 0, ankle: 0 }, arms: ARMS_LATER };
const SVEND_HALF = 1.2; // the skeleton's hands, a plate's thickness either side of the middle
const svendPress: Demo = {
  ...fromKeys(
    // Worked out from straight arms in, as lowerBar does, then played outward.
    reversed(lowerBar(svendBase, { hand: [SVEND_HALF, 40, 58.6], pole: [1, -0.6, -0.2] }, { hand: [SVEND_HALF, 34, 27], pole: [1, -0.6, -0.5] })),
  ),
  prop: "plates",
  hands: "open",
  palm: [FACING, FACING],
  cues: [
    { says: "Stand tall with your shoulder blades pulled back.", source: BARBEND_SVEND, check: (s) => (leanOf(s) > 5 ? `torso ${f1(leanOf(s))}° off upright` : undefined) },
    {
      says: "Squeeze two light plates together between your open palms, right against your chest.",
      source: GGR_SVEND,
      check: (s, t) => (t === 0 && handAlong(s).out > CHEST + 14 ? `hands ${f1(handAlong(s).out)} from the spine` : undefined),
    },
    { says: "Keep squeezing and slowly press them straight out in front of you until your arms are straight.", source: BARBEND_SVEND, check: straightAtEnd },
    { says: "Pause, then bring them back to your chest under control.", source: GGR_SVEND },
    { says: "Go light: no more than about 20 lb in total.", source: BARBEND_SVEND },
  ],
};

// --- Chest: imported plyometric push-up and medicine ball throws ------------------------------

const SL_CLAP_PUSH_UP = "StrengthLog, Clap Push-Up: https://www.strengthlog.com/clap-push-up/";
const NASM_PLYO_PUSH_UP = "NASM, Plyometric Push-Up: https://www.nasm.org/resource-center/exercise-library/plyometric-push-up";
const SL_CHEST_PASS = "StrengthLog, Medicine Ball Chest Pass: https://www.strengthlog.com/medicine-ball-chest-pass/";
const ELITEFTS_CHEST_PASS = "elitefts, Med Ball Chest Pass: https://elitefts.com/blogs/motivation/med-ball-chest-pass";

/** 0 before `from`, 1 after `to`, easing between. */
const easeOver = (t: number, from: number, to: number) => (1 - Math.cos(Math.PI * Math.min(1, Math.max(0, (t - from) / (to - from))))) / 2;
/** A loop drawn from a pose at every moment. */
const timeline = (steps: number, at: (t: number) => Pose) => fromKeys(Array.from({ length: steps + 1 }, (_, i) => at(i / steps)));

// Plyo push-up: from the bottom, pushed up hard enough for the hands to leave the floor.
const PLYO_STEPS = 40;
const PLYO_AIR = [0.3, 0.42] as const;
const PLYO_LIFT = 14; // cm
const plyoHeight = (t: number) => {
  const k = (t - PLYO_AIR[0]) / (PLYO_AIR[1] - PLYO_AIR[0]);
  return k <= 0 || k >= 1 ? 0 : 4 * k * (1 - k);
};
const plyoAt = pushUpFrom({ grip: 25, gap: 7, slack: 0.6, pole: [0.8, -0.7, -1] });
const plyoPushUp: Demo = {
  ...plyoAt.rep,
  ...timeline(PLYO_STEPS, (t) => {
    const up = easeOver(t, 0.08, PLYO_AIR[0]) - easeOver(t, PLYO_AIR[1], 0.85);
    // The shoulders go up a little further than the hands.
    return plyoAt.at(plyoAt.bottom + (plyoAt.top - plyoAt.bottom) * up - 7 * plyoHeight(t), 0, PLYO_LIFT * plyoHeight(t));
  }),
  cycle: true,
  lift: Array.from({ length: PLYO_STEPS + 1 }, (_, i) => PLYO_LIFT * plyoHeight(i / PLYO_STEPS)),
  cues: [
    { says: "Set your hands slightly wider than your shoulders, your body straight from head to heels.", source: SL_CLAP_PUSH_UP, check: (s) => handsBetween(20, 30)(s) ?? bodyLine(s) },
    { says: "Lower until your chest is just above the floor.", source: SL_CLAP_PUSH_UP, check: chestDown(9) },
    { says: "Push up hard enough for your hands to leave the floor.", source: NASM_PLYO_PUSH_UP },
    { says: "Land softly with your elbows bent, and go straight into the next one.", source: NASM_PLYO_PUSH_UP, check: (s, t) => (t === 0.6 && elbowBend(s) < 20 ? "elbows straight after landing" : undefined) },
    { says: "Don't let your hips sag as you push off or land.", source: NASM_PLYO_PUSH_UP },
    { says: "Stop the set before you're too tired to land with control.", source: NASM_PLYO_PUSH_UP },
  ],
};

// Medicine ball chest pass: against a wall, the ball out and back while the arms stay long.
const PASS_LEGS: LegPlant = { ankle: [14, BODY.ankle, 0], pole: [0.15, 0, 1] };
const PASS_WALL = 150; // about 5 feet
const passPose = (torso: number, hipY: number, arms: ArmPlace): Pose => ({ torso, head: 0, hip: [0, hipY, -3], arms, legs: PASS_LEGS });
const PASS_ELBOWS: V = [0.8, -0.8, -0.3];
const passLoad = passPose(4, 85, { hand: [13, 34, 25], pole: PASS_ELBOWS });
const passOut = passPose(8, 87.5, { hand: [11, 42, 60.6], pole: PASS_ELBOWS });
const passBack = lowerBar(passOut, passOut.arms as ArmPlace, passLoad.arms as ArmPlace, 4).map((p, i) => ({ ...mix(passOut, passLoad, i / 4), arms: p.arms }));
const chestPass: Demo = {
  ...fromKeys([...reversed(passBack), ...Array<Pose>(3).fill(passOut), ...passBack, ...Array<Pose>(4).fill(passLoad)]),
  cycle: true,
  flight: { from: 1 / 4, to: 1 / 2, at: (() => {
    const s = bodyOf(passOut);
    return [s.hip[0], 128, PASS_WALL - 12];
  })() },
  prop: "medicine-ball",
  hands: "open",
  gear: [{ kind: "wall", z: PASS_WALL + 4, height: 200 }],
  palm: [
    [-1, 0, 0.25],
    [-1, 0, 0.25],
  ],
  cues: [
    { says: "Face a wall from 3 to 6 feet away, feet about shoulder width apart and knees slightly bent.", source: SL_CHEST_PASS, check: (s) => (kneeBend(s) < 5 || kneeBend(s) > 45 ? `knees bent ${f1(kneeBend(s))}°` : undefined) },
    {
      says: "Hold the ball at your chest with both hands, elbows bent and about 45° out.",
      source: ELITEFTS_CHEST_PASS,
      check: (s, t) => (t === 0 ? (elbowBend(s) < 80 ? `elbows bent only ${f1(elbowBend(s))}°` : elbowsBetween(0, 25, 60)(s, t)) : undefined),
    },
    { says: "Brace your stomach and keep your back straight.", source: SL_CHEST_PASS },
    { says: "Push the ball hard from your chest until your arms are straight, and let it go at the wall.", source: SL_CHEST_PASS, check: (s, t) => (t === 0.4 ? straightArms(s) : undefined) },
    { says: "Catch it as it bounces back, bring it to your chest and go again.", source: ELITEFTS_CHEST_PASS },
  ],
};

// --- Back: imported pulldowns and cable work ---------------------------------------------------

const SL_CLOSE_PULLDOWN = "StrengthLog, Close-Grip Lat Pulldown: https://www.strengthlog.com/close-grip-lat-pulldown/";
const SL_NEUTRAL_PULLDOWN = "StrengthLog, Neutral Close-Grip Lat Pulldown: https://www.strengthlog.com/neutral-close-grip-lat-pulldown/";
const BARBEND_REVERSE_PULLDOWN = "BarBend, Reverse-Grip Lat Pulldown: https://barbend.com/reverse-grip-lat-pulldown/";
const PUREGYM_ONE_ARM_PULLDOWN = "PureGym, Single Arm Lat Pulldown: https://www.puregym.com/exercises/back/lat-exercises/single-arm-lat-pulldown/";
const LEGION_ONE_ARM_PULLDOWN = "Legion, Single-Arm Lat Pulldown: https://legionathletics.com/single-arm-lat-pulldown/";
const AX_STRAIGHT_ARM = "ATHLEAN-X, Straight Arm Pulldown: https://learn.athleanx.com/articles/back-for-men/how-to-do-a-straight-arm-pulldown";
const SWEAT_ONE_ARM_ROW = "Sweat, Single-Arm Seated Cable Row: https://sweat.com/exercises/single-arm-seated-cable-row";
const FV_KNEELING_ROW = "Fitness Volt, Kneeling High Pulley Row: https://fitnessvolt.com/substitute-exercises/kneeling-high-pulley-row-alternatives";
const ACE_HIGH_ROW = "ACE, High Row: https://www.acefitness.org/resources/everyone/exercise-library/336/high-row";
const FV_CABLE_SHRUG = "Fitness Volt, Cable Shrug: https://fitnessvolt.com/how-to-do-the-cable-shrug/";

/** Keyframes of the hands moving in a straight line, spaced so the arm turns evenly: `lowerBar` spaces them
 * by the elbow's bend, which swings the upper arms down in a rush at the end of a narrow pull. */
function evenArms(base: Pose, from: ArmPlace, to: ArmPlace, steps = 8): Pose[] {
  const at = (k: number): Pose => ({ ...base, arms: { hand: lerpV(from.hand, to.hand, k), pole: lerpV(from.pole, to.pole, k) } });
  const n = 200;
  const turned = [0];
  let last = skeleton(at(0)).dirs;
  for (let i = 1; i <= n; i++) {
    const next = skeleton(at(i / n)).dirs;
    turned.push(turned[i - 1]! + Math.max(deg(last["upper_arm.L"]!, next["upper_arm.L"]!), deg(last["forearm.L"]!, next["forearm.L"]!)));
    last = next;
  }
  return Array.from({ length: steps + 1 }, (_, i) => at(turned.findIndex((a) => a >= (turned[n]! * i) / steps - 1e-9) / n));
}
/** A pulldown to the upper chest with the hands `half` from the middle, `palm` the way they face. */
function pulldownWith(half: number, palm: V, bottom: V, pole: V, grip: "bar" | "v" = "bar"): Omit<Demo, "cues"> {
  const top: Pose = { ...PULLDOWN, arms: overShoulder(-12, half, [0.6, -0.3, 1]) };
  return {
    ...fromKeys(evenArms(top, top.arms as ArmPlace, { hand: bottom, pole })),
    prop: "none",
    gear: [seat(top), { kind: "pad", on: "thighs" }, { kind: "cable", pulley: nearHips(top, 222, 4), grip, stack: [1, 0, 0], post: 75 }],
    palm: [palm, palm],
  };
}
/** The bar below the chin at the bottom, close in front of the chest. */
const barAtChest = (s: Skeleton, t: number) => {
  if (t !== 1) return undefined;
  if (barAt(s)[1] > chinOf(s)[1]) return `bar ${f1(barAt(s)[1] - chinOf(s)[1])} above the chin`;
  const out = handAlong(s).out;
  return out > CHEST + 9 ? `bar ${f1(out - CHEST)} in front of the chest` : undefined;
};
const straightAtStart = (s: Skeleton, t: number) => (t === 0 ? straightArms(s) : undefined);

const closeGripPulldown: Demo = {
  ...pulldownWith(13, [0, 0, 1], [13, 43, 20], [0.8, -1, -0.2]),
  cues: [
    { says: "Sit with your thighs under the pad and grip the bar overhand, hands closer than your shoulders.", source: SL_CLOSE_PULLDOWN, check: handsBetween(8, 17) },
    { says: "Keep your chest up and look at the bar.", source: SL_CLOSE_PULLDOWN },
    { says: "Pull the bar down until it's below your chin or touches your upper chest.", source: SL_CLOSE_PULLDOWN, check: barAtChest },
    { says: "Let it back up slowly until your arms are straight.", source: SL_CLOSE_PULLDOWN, check: straightAtStart },
  ],
};
const underhandPulldown: Demo = {
  ...pulldownWith(15, [0, 0, -1], [15, 42, 20], [0.35, -1, -0.5]),
  cues: [
    { says: "Grip the bar with your palms facing you, hands a little closer than your shoulders.", source: BARBEND_REVERSE_PULLDOWN, check: handsBetween(10, 18) },
    { says: "Sit tall, leaning back only slightly to clear your chin.", source: BARBEND_REVERSE_PULLDOWN, check: (s) => leanAt(0, -20, 0, "at the top")(s, 0) },
    { says: "Drive your elbows down and slightly back to bring the bar to your chest.", source: BARBEND_REVERSE_PULLDOWN, check: barAtChest },
    { says: "Pull with your back, not your forearms, and don't swing backward.", source: BARBEND_REVERSE_PULLDOWN },
    { says: "Control the bar on the way up and let your lats stretch at the top.", source: BARBEND_REVERSE_PULLDOWN, check: straightAtStart },
  ],
};
const vBarPulldown: Demo = {
  ...pulldownWith(7, [-1, 0, 0], [7, 41, 21], [0.7, -1, -0.3], "v"),
  cues: [
    { says: "Attach a V-bar and hold it with your palms facing each other, thighs under the pad.", source: SL_NEUTRAL_PULLDOWN, check: handsBetween(4, 10) },
    { says: "Keep your chest up and look at the handle.", source: SL_NEUTRAL_PULLDOWN },
    { says: "Pull it down until it's below your chin or touches your upper chest.", source: SL_NEUTRAL_PULLDOWN, check: barAtChest },
    { says: "Let it back up slowly until your arms are straight.", source: SL_NEUTRAL_PULLDOWN, check: straightAtStart },
  ],
};

// One arm: a single handle over the working (left) shoulder; the other hand rests on the thigh.
const oneArmPulldownTop: Pose = { ...PULLDOWN, torso: -8, head: -8, arms: overShoulder(-8, 20, [0.6, -0.3, 1]), armsR: { hand: [12, -6, 26], pole: [0.5, -0.3, -1] } };
const oneArmPulldown: Demo = {
  ...fromKeys(evenArms(oneArmPulldownTop, oneArmPulldownTop.arms as ArmPlace, { hand: [21, 42, 14], pole: [0.5, -1, -0.4] })),
  prop: "none",
  oneSide: true,
  viewFrom: "left",
  gear: [seat(oneArmPulldownTop), { kind: "pad", on: "thighs" }, { kind: "cable", pulley: nearHips(oneArmPulldownTop, 222, 4, 20), grip: "left", stack: [1, 0, 0], post: 60 }],
  palm: [
    [0, 0, 1],
    [0, 0, 1],
  ],
  palmR: [0, -1, 0],
  cues: [
    { says: "Hold a single handle in one hand and sit with your thighs snug under the pad.", source: PUREGYM_ONE_ARM_PULLDOWN },
    { says: "Start with your arm straight overhead, chest up, so your lat gets a full stretch.", source: LEGION_ONE_ARM_PULLDOWN, check: (s, t) => (t === 0 ? straightArms(s) : undefined) },
    {
      says: "Drive your elbow back and down toward your back pocket until the handle passes your chin.",
      source: PUREGYM_ONE_ARM_PULLDOWN,
      check: (s, t) => (t === 1 && s.arms[0]!.tip[1] > chinOf(s)[1] ? "handle above the chin" : undefined),
    },
    {
      says: "Keep the handle in line with your shoulder, not swinging out wide.",
      source: LEGION_ONE_ARM_PULLDOWN,
      check: (s) => (Math.abs(s.arms[0]!.tip[0] - s.arms[0]!.root[0]) > 8 ? "handle out of line with the shoulder" : undefined),
    },
    { says: "Don't let the weight twist or swing your body: go lighter if it does.", source: PUREGYM_ONE_ARM_PULLDOWN },
    { says: "Finish one side, then switch.", source: LEGION_ONE_ARM_PULLDOWN },
  ],
};

const ropeSapKeys = sweep(sapPose(118), [-0.14, 0.5, 0.86], [0.08, -1, 0.22], 61, [1, -0.3, -0.5]);
const ropeStraightArmPulldown: Demo = {
  ...fromKeys(ropeSapKeys),
  prop: "none",
  gear: [{ kind: "cable", pulley: nearHips(ropeSapKeys[0]!, 205, 100), stack: [0, 0, 1], post: true }],
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Set a rope on the highest pulley and hold it with your palms facing each other.", source: AX_STRAIGHT_ARM },
    {
      says: "Step back until the cable is tight, knees soft, and hinge slightly forward at your hips.",
      source: AX_STRAIGHT_ARM,
      check: (s) => (leanOf(s) < 10 || leanOf(s) > 35 ? `torso ${f1(leanOf(s))}° forward` : kneeBend(s) < 5 ? "knees straight" : undefined),
    },
    {
      says: "With your arms nearly straight, sweep the rope down to the front of your thighs.",
      source: AX_STRAIGHT_ARM,
      check: (s, t) => straightArms(s) ?? (t === 1 && barToLeg(s) > 18 ? `hands ${f1(barToLeg(s))} in front of the thighs` : undefined),
    },
    { says: "Part the ends of the rope at the bottom.", source: AX_STRAIGHT_ARM, check: (s, t) => (t === 1 && gripHalf(s) < 16 ? "hands together at the bottom" : undefined) },
    { says: "Guide the weight back up slowly and feel your lats stretch.", source: AX_STRAIGHT_ARM },
  ],
};

// One-arm seated row: the seated row's seat and footplate, one handle in the left hand.
const REST_ON_THIGH: ArmPlace = { hand: [12, 1, 32], pole: [0.5, -0.4, -1] };
const oneArmRowPose = (torso: number, arms: ArmPlace): Pose => ({ ...seatedRowPose(torso, arms), armsR: REST_ON_THIGH });
const oneArmRowStart = oneArmRowPose(3, reachAlong([-0.1, -0.34, 1], [0.4, -0.5, -1]));
const oneArmCableRow: Demo = {
  ...fromKeys(lowerBar(oneArmRowStart, oneArmRowStart.arms as ArmPlace, { hand: [18.5, 17, 12], pole: [0.1, -0.3, -1] })),
  prop: "none",
  oneSide: true,
  viewFrom: "left",
  gear: [
    { kind: "cable", pulley: nearHips(oneArmRowStart, 32, 110, 8), grip: "left", stack: [0, 0, 1], post: true },
    seat(oneArmRowStart),
    { kind: "block", at: [nearHips(oneArmRowStart, 0, 0)[0], 12, 11], size: [44, 24, 4] },
  ],
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  palmR: [0, -1, 0],
  cues: [
    { says: "Sit with both feet on the footplates and hold a single handle, palm facing in, arm straight.", source: SWEAT_ONE_ARM_ROW, check: (s, t) => (t === 0 ? straightArms(s) : undefined) },
    { says: "Keep your chest up and don't let your body turn: if it twists, the weight's too heavy.", source: SWEAT_ONE_ARM_ROW, check: (s) => (leanOf(s) > 10 ? `torso ${f1(leanOf(s))}° off upright` : undefined) },
    {
      says: "Pull the handle toward your hip on the same side, elbow close to your body.",
      source: SWEAT_ONE_ARM_ROW,
      check: (s, t) => {
        if (t !== 1) return undefined;
        const a = s.arms[0]!;
        return a.mid[2] > a.root[2] ? "elbow not behind the shoulder" : a.mid[0] - a.root[0] > 14 ? "elbow out from the body" : undefined;
      },
    },
    { says: "Return with control, without letting the cable pull your arm forward.", source: SWEAT_ONE_ARM_ROW },
  ],
};

const kneelRowPose = (arms: ArmPlace): Pose => ({ torso: -4, head: -4, hip: KNEEL_HIP, legs: KNEEL_LEGS, arms });
const kneelRowStart = kneelRowPose(reachAlong([-0.2, 0.62, 1], [1, -0.4, -0.2]));
const kneelingHighRow: Demo = {
  ...fromKeys(lowerBar(kneelRowStart, kneelRowStart.arms as ArmPlace, { hand: [15, 45, 21], pole: [1, -0.35, -0.5] })),
  prop: "none",
  ground: true,
  gear: [{ kind: "cable", pulley: nearHips(kneelRowStart, 185, 125), stack: [0, 0, 1], post: true }],
  palm: [
    [0, -1, 0.5],
    [0, -1, 0.5],
  ],
  cues: [
    {
      says: "Fix a rope to a pulley above head height and kneel a couple of feet away, arms straight out in front.",
      source: FV_KNEELING_ROW,
      check: (s, t) => (kneeBend(s) < 70 ? "not kneeling" : straightAtStart(s, t)),
    },
    { says: "Lift your chest before you pull.", source: ACE_HIGH_ROW },
    {
      says: "Pull the rope to your upper chest, elbows out.",
      source: FV_KNEELING_ROW,
      check: (s, t) => {
        if (t !== 1) return undefined;
        const { up, out } = handAlong(s);
        if (up < 36 || up > 52 || out > CHEST + 12) return `hands ${f1(up)} up the torso, ${f1(out)} out`;
        return elbowsBetween(1, 40, 95)(s, t);
      },
    },
    { says: "Pause briefly, then straighten your arms slowly.", source: FV_KNEELING_ROW },
  ],
};

const cableShrug: Demo = {
  start: barbellShrug.start,
  end: barbellShrug.end,
  prop: "none",
  gear: [{ kind: "cable", pulley: nearHips(barbellShrug.start, 12, 45), grip: "bar", stack: [0, 0, 1], post: true }],
  palm: barbellShrug.palm,
  cues: [
    { says: "Fix a bar to the low pulley and hold it at about shoulder width, standing upright.", source: FV_CABLE_SHRUG, check: (s) => handsBetween(16, 30)(s) ?? (leanOf(s) > 5 ? "leaning" : undefined) },
    {
      says: "Shrug your shoulders up and squeeze for a second at the top.",
      source: FV_CABLE_SHRUG,
      check: (s, t) => (t === 1 && shrugOf(s) < SHRUG - 0.5 ? `shoulders up only ${f1(shrugOf(s))}` : straightArms(s)),
    },
    { says: "Don't push with your legs.", source: FV_CABLE_SHRUG, check: (s) => (kneeBend(s) > 12 ? "knees bent" : undefined) },
    { says: "Lower until you feel a slight stretch in your traps.", source: FV_CABLE_SHRUG },
  ],
};

// --- Back: imported free-weight rows ------------------------------------------------------------

const PUREGYM_DB_ROW = "PureGym, Dumbbell Bent Over Row: https://www.puregym.com/exercises/back/rows/dumbbell-bent-over-row/";
const SL_CHEST_SUPPORTED_ROW = "StrengthLog, Chest-Supported Dumbbell Row: https://www.strengthlog.com/chest-supported-dumbbell-row/";
const COACH_KB_ROW = "Coach, Kettlebell Row: https://www.coachweb.com/kettlebell-exercises/8342/kettlebell-row";
const SWEAT_KB_ROW = "Sweat, One-Arm Kettlebell Row: https://sweat.com/blogs/exercises/one-arm-kettlebell-row";
const NUFFIELD_KB_ROW = "Nuffield Health, Kettlebell Row: https://www.nuffieldhealth.com/article/how-to-kettlebell-row";
const ELITEFTS_KB_ROWS = "EliteFTS, Double Bent Over Kettlebell Rows: https://elitefts.com/education/exercise-index/double-bent-over-kettlebell-rows";
const ONNIT_LANDMINE_ROW = "Onnit, Landmine Row: https://www.onnit.com/academy/the-experts-guide-to-the-landmine-row-exercise";
const FV_LANDMINE_ROW = "Fitness Volt, Landmine Row: https://fitnessvolt.com/landmine-row-back/";

/** A straight arm hanging from the shoulder when bent over, the hand `x` out (torso frame). */
const hangAt = (lean: number, x: number): V => {
  const [, y, z] = belowShoulder(lean, Math.sqrt(61.1 ** 2 - (x - BODY.shoulderSpan) ** 2));
  return [x, y, z];
};
/** Bent over with the arms hanging, the hands `x` out: rowed to `top` (torso frame), elbows toward `pole`. */
function bentRow(lean: number, x: number, top: V, pole: V, hip: V = ROW_HIP): { start: Pose; via: Pose[]; end: Pose } {
  const base: Pose = { torso: lean, head: -40, hip, legs: ROW_LEGS, arms: ARMS_LATER };
  const hang = hangAt(lean, x);
  return fromKeys(evenArms(base, { hand: hang, pole }, { hand: top, pole }));
}
const leaning = (lo: number, hi: number) => (s: Skeleton) => (leanOf(s) < lo || leanOf(s) > hi ? `torso ${f1(leanOf(s))}° from upright` : undefined);
/** At the top, the hands level with a stretch of the spine: `lo` to `hi` cm up from the hips. */
const rowedTo = (lo: number, hi: number) => (s: Skeleton, t: number) => {
  if (t !== 1) return undefined;
  const { up } = handAlong(s);
  return up < lo || up > hi ? `hands ${f1(up)} up from the hips` : undefined;
};
const elbowsBack = (s: Skeleton, t: number) => (t === 1 && dot(sub(s.arms[0]!.mid, s.arms[0]!.root), s.axes.z) > 0 ? "elbows not drawn up past the body" : undefined);
const armsHang = (s: Skeleton, t: number) => (t === 0 ? straightArms(s) : undefined);

const dumbbellRowCues = (grip: Cue): Cue[] => [
  { says: "Hinge at your hips with a flat back, the dumbbells hanging in front of your shins.", source: PUREGYM_DB_ROW, check: (s, t) => leaning(45, 75)(s) ?? armsHang(s, t) },
  grip,
  { says: "Pull the dumbbells toward your hips, your elbows going back in an arc.", source: PUREGYM_DB_ROW, check: (s, t) => rowedTo(8, 26)(s, t) ?? elbowsBack(s, t) },
  { says: "Lower slowly until your arms are straight.", source: PUREGYM_DB_ROW },
  { says: "If your legs or lower back tire first, try a row with your chest on a bench.", source: PUREGYM_DB_ROW },
];
const bentDumbbellRow: Demo = {
  ...bentRow(62, 23, [29, 22, 13], [0.6, -0.3, -1]),
  prop: "dumbbells",
  palm: [
    [0, 0, -1],
    [0, -0.4, -1],
  ],
  cues: dumbbellRowCues({ says: "Palms face back toward you: this grip works your lats more. Don't turn the dumbbells as you pull.", source: PUREGYM_DB_ROW }),
};
const neutralDumbbellRow: Demo = {
  ...bentRow(62, 22, [25, 17, 12], [0.3, -0.3, -1]),
  prop: "dumbbells",
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: dumbbellRowCues({ says: "Keep your palms facing each other the whole way: many people find this easier on the shoulders.", source: PUREGYM_DB_ROW }),
};

// Chest on a bench set to 45°, feet on the floor behind it.
const CHEST_ROW_LEAN = 45;
const chestRow = bentRow(CHEST_ROW_LEAN, 23, [26, 19, 10], [0.3, -0.3, -1], [0, 86, 8]);
const inclineUnder = (p: Pose): Gear[] => {
  const s = bodyOf(p);
  const c = add(add(s.hip, mul(s.axes.y, BODY.torso * 0.62)), mul(s.axes.z, CHEST + 4.8));
  return [
    { kind: "block", at: c, size: [26, BODY.torso * 0.7, 5], tilt: p.torso },
    { kind: "block", at: [c[0], (c[1] - 0.5) / 2, c[2] + 5], size: [6, c[1] - 0.5, 6] },
  ];
};
const inclineDumbbellRow: Demo = {
  ...chestRow,
  prop: "dumbbells",
  gear: inclineUnder(chestRow.start),
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Set a bench to 30–45° and lie chest down on it, feet firmly on the floor.", source: SL_CHEST_SUPPORTED_ROW, check: leaning(44, 61) },
    { says: "Let the dumbbells hang straight down.", source: SL_CHEST_SUPPORTED_ROW, check: armsHang },
    { says: "Pull them up and back toward your waist, elbows close to your body.", source: SL_CHEST_SUPPORTED_ROW, check: (s, t) => rowedTo(8, 26)(s, t) ?? elbowsBack(s, t) },
    { says: "Squeeze your shoulder blades together at the top. Don't shrug.", source: SL_CHEST_SUPPORTED_ROW },
    { says: "Lower slowly. If you have to jerk the weight, go lighter.", source: SL_CHEST_SUPPORTED_ROW },
  ],
};

// A long split stance: the right leg in front, that elbow resting on its knee; the left arm rows.
const splitRowBase: Pose = {
  torso: 76,
  head: -40,
  roll: -8, // the free shoulder a little lower, so that elbow reaches the knee
  hip: [0, 65.5, 46],
  legs: { ankle: [11, 14, 0], pole: [0.1, 0, 1], pitch: 40 },
  legsR: { ankle: [11, BODY.ankle, 80], pole: [0.1, 0, 1] },
  arms: ARMS_LATER,
};
/** The right arm folded, its elbow on the right knee and the forearm across in front. The model's
 * shoulders are further forward than the skeleton's, so it aims behind the knee (demo-clash.test.ts
 * checks they touch). */
const elbowOnKnee = (p: Pose): ArmPlace => {
  const s = skeleton(p);
  const sh = s.arms[1]!.root;
  const knee = s.legs[1]!.mid;
  const elbow = add(sh, mul(norm(sub(add(knee, [0, 9, -18]), sh)), BODY.upperArm));
  const hand = toTorso(p, add(elbow, mul(norm([0.75, -0.2, 0.5]), 33)));
  const bend = toTorso(p, elbow);
  return { hand: [-hand[0], hand[1], hand[2]], pole: sub([-bend[0], bend[1], bend[2]], mul(add([-hand[0], hand[1], hand[2]], SHOULDER), 0.5)) };
};
const oneArmKettlebellRow: Demo = (() => {
  const armsR = elbowOnKnee(splitRowBase);
  const keys = evenArms(splitRowBase, { hand: hangAt(76, 22), pole: [0.3, -0.3, -1] }, { hand: [23, 20, 11], pole: [0.3, -0.3, -1] });
  return {
    ...fromKeys(keys.map((k) => ({ ...k, armsR }))),
    prop: "kettlebell-carry",
    ground: true,
    oneSide: true,
    viewFrom: "left",
    palm: [
      [-1, 0, 0],
      [-1, 0, 0],
    ],
    palmR: [0, -1, 0],
    cues: [
      {
        says: "Take a big step back with the leg on your working side, and rest your other elbow on your front knee.",
        source: COACH_KB_ROW, // demo-clash.test.ts checks the elbow on the model
      },
      { says: "Get your back close to level and keep it straight.", source: COACH_KB_ROW, check: leaning(60, 90) },
      { says: "Hold the kettlebell with your palm facing in.", source: SWEAT_KB_ROW, check: armsHang },
      { says: "Pull it up with your elbow passing close to your ribs. Don't twist your chest.", source: COACH_KB_ROW, check: elbowsBack },
      { says: "Lower it slowly. Finish one side, then switch.", source: COACH_KB_ROW },
    ],
  };
})();
const twoArmKettlebellRow: Demo = {
  ...bentRow(62, 25, [30, 19, 14], [0.45, -0.3, -1]),
  prop: "kettlebells",
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Bend your knees slightly and hinge at your hips, back straight, a kettlebell in each hand.", source: NUFFIELD_KB_ROW, check: (s, t) => leaning(45, 75)(s) ?? armsHang(s, t) },
    { says: "Turn your palms whichever way is easiest on your shoulders; shown facing each other.", source: ELITEFTS_KB_ROWS },
    { says: "Pull both kettlebells up by bending your elbows.", source: NUFFIELD_KB_ROW, check: (s, t) => rowedTo(8, 28)(s, t) ?? elbowsBack(s, t) },
    { says: "Stay bent over: don't stand up into the pull.", source: ELITEFTS_KB_ROWS },
  ],
};

// A barbell with its far end on the floor behind the lifter.
const oneArmLongBarRow: Demo = (() => {
  const keys = bentRow(55, 25, [26, 18, 13], [0.3, -0.3, -1]);
  const s = skeleton(keys.start);
  const thigh = s.legs[1]!;
  const on = toTorso(keys.start, add(lerpV(thigh.root, thigh.mid, 0.82), [0, 5, 1]));
  const armsR: ArmPlace = { hand: [-on[0], on[1] - 1.5, on[2] - 0.5], pole: [0.8, 0, -0.6] };
  const brace = (p: Pose): Pose => ({ ...p, armsR });
  return {
    start: brace(keys.start),
    via: keys.via.map(brace),
    end: brace(keys.end),
    prop: "none",
    gear: [{ kind: "landmine", at: nearHips(keys.start, 3, -122, 25), grip: "left" }],
    oneSide: true,
    viewFrom: "left",
    palm: [
      [-1, 0, 0],
      [-1, 0, 0],
    ],
    palmR: [0, -0.6, -1],
    cues: [
      { says: "Wedge one end of the bar in a corner or landmine. Stand beside it and hold it near the loaded end with the closer hand.", source: ONNIT_LANDMINE_ROW },
      { says: "Hinge forward with a flat back, shoulders square, your free hand braced.", source: ONNIT_LANDMINE_ROW, check: (st, t) => leaning(40, 65)(st) ?? armsHang(st, t) },
      { says: "Row the bar toward your hip, elbow close to your body.", source: FV_LANDMINE_ROW, check: (st, t) => rowedTo(8, 26)(st, t) ?? elbowsBack(st, t) },
      { says: "Don't twist. Lower with control, then switch sides.", source: ONNIT_LANDMINE_ROW },
    ],
  };
})();
const longBarRow: Demo = (() => {
  const keys = bentRow(52, 6, [6, 14, 22], [0.9, -0.3, -1]);
  return {
    ...keys,
    prop: "none",
    gear: [{ kind: "landmine", at: nearHips(keys.start, 3, -122), grip: "v" }],
    palm: [
      [-1, 0, 0],
      [-1, 0, 0],
    ],
    cues: [
      { says: "Wedge one end of the bar in a corner or landmine and stand over it, facing away from that end. Hook a V-handle under the bar by the plate.", source: ONNIT_LANDMINE_ROW, check: handsBetween(3, 10) },
      { says: "Hinge at your hips with a long, flat back.", source: ONNIT_LANDMINE_ROW, check: (s, t) => leaning(45, 65)(s) ?? armsHang(s, t) },
      { says: "Row until your shoulder blades squeeze together, elbows close to your sides.", source: ONNIT_LANDMINE_ROW, check: elbowsBack },
      { says: "Lower until your arms are straight, without resting the weight on the floor.", source: ONNIT_LANDMINE_ROW },
      { says: "Use small plates (25 lb or less): big ones hit your chest or the floor.", source: ONNIT_LANDMINE_ROW },
    ],
  };
})();

// --- Back: imported pull-ups and straps -----------------------------------------------------------

const FV_V_BAR_PULL_UP = "Fitness Volt, V-Bar Pull-Up: https://fitnessvolt.com/substitute-exercises/v-bar-pullup-alternatives";
const EXERCISE_V_BAR_PULL_UP = "Exercise.com, V-Bar Pull-Up: https://www.exercise.com/exercises/v-bar-pull-up";
const LEGION_SCAP_PULL_UP = "Legion, Scapular Pull-Ups: https://legionathletics.com/scapular-pull-ups/";
const NASM_BAND_PULL_UP = "NASM, Band-Assisted Pull-Up: https://www.nasm.org/resource-center/exercise-library/band-assisted-pull-up";
const FV_BAND_PULL_UP = "Fitness Volt, Band-Assisted Pull-Up: https://fitnessvolt.com/band-assisted-pull-up/";
const FV_STRAP_ROW = "Fitness Volt, Suspension Inverted Row: https://fitnessvolt.com/suspension-inverted-row/";
const COACH_TRX_ROW = "Coach, TRX Row: https://www.coachweb.com/back-exercises/8346/trx-row";

// Leaning back a little throughout, so the head clears the bar the handle hangs from.
const vBarPullUp: Demo = (() => {
  const base: Pose = { torso: -14, head: -8, arms: ARMS_LATER, legs: { ...HANG_LEGS, flex: 2 } };
  const keys = evenArms(base, overShoulder(-14, 7, [0.6, -0.3, 1]), { hand: [7, 39, 20], pole: [0.7, -1, -0.3] });
  const under = pullUpBar(keys);
  const V_BAR = 15; // from the hands up to the bar
  const bar = under.hold[1] + V_BAR;
  return {
    ...fromKeys(keys),
    prop: "none",
    hold: under.hold,
    gear: [
      { kind: "block", at: [0, bar, 0], size: [130, 3, 3] },
      ...[63, -63].map((x): Gear => ({ kind: "block", at: [x, bar / 2, 0], size: [5, bar, 5] })),
      { kind: "cable", pulley: [0, bar, 0], grip: "v", hung: true },
    ],
    palm: [
      [-1, 0, 0],
      [-1, 0, 0],
    ],
    cues: [
      { says: "Hang a V-bar over the pull-up bar and hold it with your palms facing each other.", source: EXERCISE_V_BAR_PULL_UP, check: handsBetween(4, 10) },
      { says: "Start from a hang, chest out, leaning back slightly.", source: FV_V_BAR_PULL_UP, check: (s, t) => (leanOf(s) > 20 ? "leaning too far" : t === 0 ? straightArms(s) : undefined) },
      { says: "Pull until your chest nearly touches the handle, your head back so it clears the bar.", source: FV_V_BAR_PULL_UP, check: barAtChest },
      { says: "Pause, then lower yourself slowly until your arms are straight.", source: FV_V_BAR_PULL_UP },
    ],
  };
})();

// The arms stay straight: only the shoulder blades lift the body.
const scapularHang = (shrug: number, lean: number): Pose => {
  const arm = overShoulder(lean, 22, [1, -0.3, 0]);
  return { torso: lean, head: 0, arms: { ...arm, hand: add(arm.hand, [0, shrug, 0]) }, legs: HANG_LEGS, shrug };
};
const scapularPullUp: Demo = {
  start: scapularHang(3, 0),
  end: scapularHang(-3.5, -8),
  prop: "none",
  ...pullUpBar([scapularHang(3, 0), scapularHang(-3.5, -8)]),
  palm: [
    [0, 0, 1],
    [0, 0, 1],
  ],
  cues: [
    { says: "Grip the bar with your palms facing away, hands about shoulder width.", source: LEGION_SCAP_PULL_UP, check: handsBetween(17, 26) },
    { says: "Hang loose, letting your shoulders rise toward your ears.", source: LEGION_SCAP_PULL_UP, check: (s, t) => (t === 0 && shrugOf(s) < 2 ? "shoulders not raised" : undefined) },
    {
      says: "Draw your shoulder blades down and back to lift your chest. It's a short movement.",
      source: LEGION_SCAP_PULL_UP,
      check: (s, t) => (t === 1 && shrugOf(s) > -3 ? "shoulders not drawn down" : undefined),
    },
    { says: "Keep your elbows straight the whole time, and don't swing.", source: LEGION_SCAP_PULL_UP, check: straightArms },
    { says: "Pause at the top, then sink back into the hang.", source: LEGION_SCAP_PULL_UP },
  ],
};

// The band runs down in front of the body to the knees, so the body hangs a little behind the bar.
const bandPullUp: Demo = (() => {
  const legs = { flex: 48, abd: -5.8, knee: 105, ankle: 20 };
  const GRIP = 24;
  const dx = GRIP - BODY.shoulderSpan;
  const ahead = mul(norm([0, 1, 0.2]), Math.sqrt(HANG * HANG - dx * dx));
  const bottom: Pose = { torso: 0, head: -6, arms: { hand: add([GRIP, SHOULDER[1], 0], ahead), pole: [1, -0.3, 0] }, legs };
  const top: Pose = { ...pullUpTop, arms: { hand: [GRIP, 56, 15], pole: [1, -0.7, -0.1] }, legs };
  const bar = pullUpBar([bottom, top], 40);
  return {
    start: bottom,
    end: top,
    prop: "none",
    hold: bar.hold,
    gear: [...bar.gear, { kind: "kneeBand", at: [0, bar.hold[1] - 1, 0] }],
    palm: [
      [0, 0, 1],
      [0, 0, 1],
    ],
    cues: [
      { says: "Loop a band around the bar and put your bent knees in it.", source: NASM_BAND_PULL_UP, check: (s) => (kneeBend(s) < 80 ? "knees not bent" : undefined) },
      { says: "Grip overhand, shoulder width or a little wider.", source: FV_BAND_PULL_UP, check: handsBetween(17, 30) },
      {
        says: "Drive your elbows down and pull up until your head is above the bar.",
        source: FV_BAND_PULL_UP,
        check: (s, t) => (t === 1 && chinOf(s)[1] < barAt(s)[1] ? `chin ${f1(barAt(s)[1] - chinOf(s)[1])} below the bar` : undefined),
      },
      { says: "Lower slowly until your arms are straight. Don't drop or swing.", source: FV_BAND_PULL_UP, check: (s, t) => (t === 0 ? straightArms(s) : undefined) },
    ],
  };
})();

/** A row on two straps, the body one straight line turning about the ankles. The straps keep their
 * length and swing from `anchor` (ahead of the ankles, and up from the floor); at the start they
 * run in line with the straight arms, and at the end the hands are at `top` (torso frame). */
function strapRow(lean: number, anchor: [ahead: number, up: number], top: V, pitch: number): Pick<Demo, "start" | "via" | "end" | "gear"> {
  const LEG = BODY.thigh + BODY.shin - 0.3; // not locked
  const X_HAND = 21;
  const from: V = [X_HAND, anchor[1], anchor[0]];
  const body = (a: number, arms: ArmPlace): Pose => {
    const r = (a * Math.PI) / 180;
    return { torso: -a, head: 0, hip: [0, BODY.ankle + LEG * Math.cos(r), -LEG * Math.sin(r)], legs: { ankle: [BODY.hipSpan, BODY.ankle, 0], pole: [0, 0, 1], pitch, toeOut: 0 }, arms };
  };
  const place = (a: number, hand: V, pole: V) => body(a, { hand, pole });
  const world = (p: Pose, h: V) => add(p.hip!, rot(h, [1, 0, 0], p.torso));
  const low = body(lean, ARMS_LATER);
  const shoulder = world(low, SHOULDER);
  const out = mul(norm(sub(from, shoulder)), 61.1);
  const start = toTorso(low, add(shoulder, out));
  const strap = len(sub(from, shoulder)) - 61.1;
  // The lean at which the hands, there on the body, are a strap's length from the anchor.
  const leanFor = (hand: V, steepest: number) => {
    let [lo, hi] = [0, steepest];
    const far = (a: number) => len(sub(from, world(body(a, ARMS_LATER), hand)));
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (far(mid) > strap) hi = mid;
      else lo = mid;
    }
    return (lo + hi) / 2;
  };
  const keys = evenArms(low, { hand: start, pole: [0.35, -1, -0.2] }, { hand: top, pole: [0.35, -0.6, -1] }).map((k) => {
    const a = k.arms as ArmPlace;
    return place(Math.min(lean, leanFor(a.hand, lean + 5)), a.hand, a.pole);
  });
  // The floor frame has the left ankle at x 0.
  const mid = -BODY.hipSpan;
  return {
    ...fromKeys(keys),
    gear: [
      { kind: "block", at: [mid, anchor[1], anchor[0]], size: [130, 4, 4] },
      ...[63, -63].map((x): Gear => ({ kind: "block", at: [mid + x, anchor[1] / 2, anchor[0]], size: [5, anchor[1], 5] })),
      ...([1, -1] as const).map((side): Gear => ({ kind: "cable", pulley: [mid + side * X_HAND, anchor[1], anchor[0]], grip: side === 1 ? "left" : "right", hung: true })),
    ],
  };
}
const strapElbows = (s: Skeleton, t: number) => elbowsBack(s, t) ?? (t === 1 && elbowOut(s) > 60 ? `elbows ${f1(elbowOut(s))}° out` : undefined);
const strapInvertedRow: Demo = {
  ...strapRow(77, [-98, 195], [22, 29, 16], -62),
  prop: "none",
  ground: true,
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    {
      says: "Set the straps so that, hanging on straight arms with your heels on the floor, your body is close to level.",
      source: FV_STRAP_ROW,
      check: (s, t) => (t !== 0 ? undefined : leanOf(s) < 70 ? `body ${f1(90 - leanOf(s))}° from level` : straightArms(s)),
    },
    { says: "Keep one straight line from head to heels, knees not quite locked.", source: FV_STRAP_ROW, check: bodyLine },
    { says: "Pull yourself up, driving your elbows behind you, neither tucked nor flared.", source: FV_STRAP_ROW, check: strapElbows },
    { says: "Squeeze at the top, then straighten both arms evenly to lower.", source: FV_STRAP_ROW },
  ],
};
const suspendedRow: Demo = {
  ...strapRow(48, [45, 205], [22, 29, 16], 0),
  prop: "none",
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Hold the handles with your palms facing each other, feet hip width apart.", source: COACH_TRX_ROW },
    { says: "Lean back until your arms are straight, your body in one line from head to heels.", source: COACH_TRX_ROW, check: (s, t) => bodyLine(s) ?? (t === 0 ? straightArms(s) : undefined) },
    { says: "Pull your chest up between your hands, elbows close to your body.", source: COACH_TRX_ROW, check: strapElbows },
    { says: "Squeeze your shoulder blades together, pause, then lower until your arms are straight.", source: COACH_TRX_ROW },
    { says: "Step your feet forward to make it harder, back to make it easier.", source: COACH_TRX_ROW },
  ],
};

// --- Back: imported deadlifts, shrug and slam ----------------------------------------------------

const SL_RACK_PULL = "StrengthLog, Rack Pull: https://www.strengthlog.com/rack-pull/";
const SL_DEFICIT = "StrengthLog, Deficit Deadlift: https://www.strengthlog.com/deficit-deadlift/";
const BARBEND_DEFICIT = "BarBend, Deficit Deadlift: https://barbend.com/deficit-deadlift/";
const ORIGYM_SHRUG = "OriGym, Barbell Shrug: https://www.origym.co.uk/blog/barbell-shrug/";
const SWEAT_SLAM = "Sweat, Medicine Ball Slams: https://www.sweat.com/blogs/exercises/medicine-ball-slams";
const TRX_SLAM = "TRX, Medicine Ball Slams: https://trxtraining.com/blogs/news/medicine-ball-slams";

const overMidFoot = (s: Skeleton) => {
  const off = barAt(s)[2] - midFoot(s)[2];
  return Math.abs(off) > 6 ? `bar ${f1(off)} in front of mid-foot` : undefined;
};
const standsTall = (s: Skeleton, t: number) => {
  if (t !== 1) return undefined;
  if (s.axes.y[2] < 0) return "leaning back at the top";
  return kneeBend(s) > 10 ? `knee bent ${f1(kneeBend(s))}° at the top` : undefined;
};

// Rack pull: the top of a deadlift, off supports that hold the bar just below the knees.
const RACK_PULL_BAR = 41;
const rackPull: Demo = {
  start: hang({ lean: 52, head: -10, grip: deadliftGrip(RACK_PULL_BAR), ahead: 3, legs: DEADLIFT_LEGS }),
  via: [hang({ lean: 32, head: -6, grip: deadliftGrip(0), ahead: 0, hipY: 89, legs: DEADLIFT_LEGS }), hang({ lean: 16, head: -4, grip: deadliftGrip(0), ahead: -5, hipY: 90.3, legs: DEADLIFT_LEGS })],
  end: hang({ lean: 2, head: 0, grip: deadliftGrip(0), ahead: -13, hipY: 91.3, legs: DEADLIFT_LEGS }),
  prop: "barbell",
  gear: ([1, -1] as const).map((k): Gear => ({ kind: "block", at: [-12 + k * 48, (RACK_PULL_BAR - 1.5) / 2, DEADLIFT_BAR], size: [7, RACK_PULL_BAR - 1.5, 16] })),
  palm: [
    [0, 0, -1],
    [0, 0, -1],
  ],
  cues: [
    {
      says: "Set the bar on supports, anywhere up to about knee height.",
      source: SL_RACK_PULL,
      check: (s, t) => (t === 0 && barAt(s)[1] > s.legs[0]!.mid[1] ? `bar ${f1(barAt(s)[1] - s.legs[0]!.mid[1])} above the knees` : undefined),
    },
    { says: "Step up so the bar is over the middle of your feet.", source: SL_RACK_PULL, check: overMidFoot },
    { says: "Lean forward with your knees slightly bent, grip the bar and brace.", source: SL_RACK_PULL, check: straightArms },
    { says: "Pull the bar close to your body, back straight, until you're standing tall.", source: SL_RACK_PULL, check: standsTall },
    { says: "Lower it back to the supports with control.", source: SL_RACK_PULL },
  ],
};

// Deficit deadlift: a deadlift standing on a low platform, so the bar starts lower on the shins.
const DEFICIT = 5; // two inches
const deficitDeadlift: Demo = {
  start: hang({ lean: 63, head: -10, grip: deadliftGrip(22 - DEFICIT), ahead: 3, legs: DEADLIFT_LEGS }),
  via: [
    hang({ lean: 59, head: -10, grip: deadliftGrip(43), ahead: 3, legs: DEADLIFT_LEGS }),
    hang({ lean: 36, head: -6, grip: deadliftGrip(0), ahead: 0, hipY: 89, legs: DEADLIFT_LEGS }),
    hang({ lean: 18, head: -4, grip: deadliftGrip(0), ahead: -5, hipY: 90.3, legs: DEADLIFT_LEGS }),
  ],
  end: hang({ lean: 2, head: 0, grip: deadliftGrip(0), ahead: -13, hipY: 91.3, legs: DEADLIFT_LEGS }),
  prop: "barbell",
  raise: DEFICIT,
  gear: [{ kind: "block", at: [-12, DEFICIT / 2, 4], size: [62, DEFICIT, 38] }],
  palm: [
    [0, 0, -1],
    [0, 0, -1],
  ],
  cues: [
    { says: "Stand on a low platform or a weight plate, about 2 inches high, with the bar over the middle of your feet.", source: BARBEND_DEFICIT, check: overMidFoot },
    {
      says: "Grip outside your legs, and bend your knees until your shins touch the bar.",
      source: BARBEND_DEFICIT,
      check: (s, t) => {
        if (t !== 0) return undefined;
        if (gripHalf(s) < 15) return `hands only ${f1(gripHalf(s))} from the middle`;
        return barToLeg(s) > 8 ? `bar ${f1(barToLeg(s))} in front of the shin` : undefined;
      },
    },
    { says: "Squeeze your chest up and flatten your back before you pull.", source: BARBEND_DEFICIT },
    { says: "Keep your back straight as you pull, until you're standing straight.", source: SL_DEFICIT, check: (s, t) => straightArms(s) ?? standsTall(s, t) },
    { says: "Don't rock back at the top. Lower the bar with control.", source: BARBEND_DEFICIT },
  ],
};

// Behind-the-back shrug: the bar against the back of the thighs, on straight arms.
const BEHIND_SHRUG_ARMS = { abd: 9, flex: -19, turn: 0, elbow: 3 };
const behindShrug: Demo = {
  start: { torso: 0, head: 0, arms: BEHIND_SHRUG_ARMS, legs: CURL_LEGS, shrug: 0 },
  end: { torso: 0, head: 0, arms: BEHIND_SHRUG_ARMS, legs: CURL_LEGS, shrug: SHRUG },
  prop: "barbell",
  palm: [
    [0, 0, -1],
    [0, 0, -1],
  ],
  cues: [
    {
      says: "Hold the bar behind you, palms facing back, hands wider than your shoulders.",
      source: ORIGYM_SHRUG,
      check: (s) => (barAt(s)[2] > s.hip[2] - 10 ? "bar not behind the body" : gripHalf(s) < 20 ? `hands only ${f1(gripHalf(s))} from the middle` : undefined),
    },
    { says: "Stand with your feet about shoulder width apart and your arms straight.", source: ORIGYM_SHRUG, check: straightArms },
    {
      says: "Drive your shoulders up toward your ears.",
      source: ORIGYM_SHRUG,
      check: (s, t) => (t === 1 && shrugOf(s) < SHRUG - 0.5 ? `shoulders up only ${f1(shrugOf(s))}` : undefined),
    },
    { says: "Squeeze at the top, then lower slowly.", source: ORIGYM_SHRUG },
    { says: "Use less weight than for a shrug with the bar in front.", source: ORIGYM_SHRUG },
  ],
};

// Medicine ball slam: up tall with the ball overhead, thrown at the floor in front of the feet as
// the hips and knees bend, picked up from a squat with a flat back, and up again.
const SLAM_LEGS: LegPlant = { ankle: [19, BODY.ankle, 0], pole: [0.35, 0, 1], toeOut: 15 };
const slamPose = (torso: number, hip: V, arms: ArmPlace, head = -torso / 3): Pose => ({ torso, head, hip, arms, legs: SLAM_LEGS });
const SLAM_ELBOWS: V = [1, -0.4, -0.3];
const slamOver = slamPose(-2, [0, 90.7, 1], { hand: [11, 99, 18], pole: SLAM_ELBOWS }, 0);
const slamThrow = slamPose(24, [0, 78, -12], { hand: [11, 52, 57], pole: SLAM_ELBOWS });
const slamLow = slamPose(46, [0, 60, -23], { hand: [13, 2, 40], pole: SLAM_ELBOWS });
const slamPick = (() => {
  const torso = 56;
  const hip: V = [0, 42, -25];
  return slamPose(torso, hip, { hand: rot(sub([11, 17, 32], hip), [1, 0, 0], -torso), pole: SLAM_ELBOWS });
})();
const slamChest = slamPose(16, [0, 78, -9], { hand: [11, 26, 26], pole: SLAM_ELBOWS });
const slamRise = slamPose(2, [0, 89, -1], { hand: [11, 66, 40], pole: SLAM_ELBOWS });
const slam: Demo = {
  ...fromKeys([slamOver, slamOver, slamThrow, slamLow, slamPick, slamPick, slamChest, slamRise, slamOver]),
  cycle: true,
  flight: { from: 2 / 8, to: 4 / 8, at: [-19, 12, 34] },
  prop: "medicine-ball",
  hands: "open",
  palm: [
    [-1, 0, 0.2],
    [-1, 0, 0.2],
  ],
  cues: [
    { says: "Stand with your feet slightly wider than your shoulders, toes turned out a little.", source: SWEAT_SLAM },
    {
      says: "Raise the ball above your head and stand up tall. Don't let it go behind you.",
      source: TRX_SLAM,
      check: (s, t) => (t === 0 && (barAt(s)[2] < s.neck[2] || kneeBend(s) > 15) ? "ball behind the head, or knees bent" : undefined),
    },
    {
      says: "Slam it into the floor in front of your feet as hard as you can, pushing your hips back and bending your knees.",
      source: TRX_SLAM,
      check: (s, t) => (t === 0.4 && kneeBend(s) < 40 ? `knees bent only ${f1(kneeBend(s))}°` : undefined),
    },
    { says: "Squat with a straight back to pick the ball up in both hands, and stand to go again.", source: SWEAT_SLAM, check: (s, t) => (t === 0.5 && kneeBend(s) < 70 ? `knees bent only ${f1(kneeBend(s))}°` : undefined) },
    { says: "Use a slam ball: other balls can bounce back at your face.", source: TRX_SLAM },
  ],
};

// --- Back: imported machines ---------------------------------------------------------------------

const SETFORSET_HIGH_ROW = "SET FOR SET, Machine High Row: https://www.setforset.com/blogs/news/machine-high-row";
const PLANFIT_ISO_ROW = "Planfit, Hammer Strength Iso-Lateral Row: https://planfit.ai/en/exercise/hammer-strength-iso-lateral-row";
const FV_CHEST_T_BAR = "Fitness Volt, Chest-Supported T-Bar Row: https://fitnessvolt.com/chest-supported-t-bar-row-guide/";
const REP_SMITH_ROW = "REP Fitness, Smith Machine Row: https://repfitness.com/blogs/training/smith-machine-row";

// High row: the chest on a pad and the thighs under one, the handles pulled from above and in front.
const HIGH_ROW = { ...SEATED, torso: 6, head: -4, arms: ARMS_LATER };
const HIGH_ROW_REACH = reachAlong([0.2, 0.72, 0.66], [1, -0.5, -0.2], 61.1);
const highRowKeys = evenArms(HIGH_ROW, HIGH_ROW_REACH, { hand: [27, 42, 17], pole: [0.8, -1, -0.5] });
const highRow: Demo = {
  ...fromKeys(highRowKeys),
  prop: "none",
  gear: [seat(highRowKeys[0]!), ...chestPad(highRowKeys[0]!), { kind: "pad", on: "thighs" }, sideLevers(highRowKeys[0]!, 175, 95, 34)],
  palm: [
    [-0.4, -0.5, 0.8],
    [-0.4, 0, 1],
  ],
  cues: [
    { says: "Sit with your chest against the pad, feet flat and the thigh pad snug on your legs.", source: SETFORSET_HIGH_ROW },
    { says: "Take the handles overhand with your arms straight.", source: SETFORSET_HIGH_ROW, check: armsStraightAtStart },
    { says: "Pull your shoulder blades back first, then drive your elbows down and back.", source: SETFORSET_HIGH_ROW, check: (s, t) => (t === 1 && s.arms[0]!.mid[1] > s.arms[0]!.root[1] ? "elbows not driven down" : undefined) },
    {
      says: "Pull until the handles reach chest height, squeeze briefly, and return slowly.",
      source: SETFORSET_HIGH_ROW,
      check: (s, t) => (t === 1 && (handAlong(s).up < 28 || handAlong(s).up > 48) ? `hands ${f1(handAlong(s).up)} up from the hips` : undefined),
    },
  ],
};

// Iso-lateral row: the arms of the machine swing from above, each on its own.
const isoRowKeys = evenArms({ ...MACHINE_ROW, arms: ARMS_LATER }, reachAlong([0.1, -0.16, 1], [1, -0.5, -0.3], 61), { hand: [22, 31, 15], pole: [0.5, -0.5, -1] });
const isoRow: Demo = {
  ...fromKeys(isoRowKeys),
  prop: "none",
  gear: [seat(isoRowKeys[0]!), ...chestPad(isoRowKeys[0]!), sideLevers(isoRowKeys[0]!, 170, 50, 32)],
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Sit with your chest against the pad and your back straight.", source: PLANFIT_ISO_ROW },
    { says: "Hold the handles with your arms stretched out in front of you.", source: PLANFIT_ISO_ROW, check: armsStraightAtStart },
    { says: "Pull the handles toward your body by drawing your elbows back, and squeeze your shoulder blades together.", source: PLANFIT_ISO_ROW, check: elbowsBack },
    { says: "Straighten your arms slowly. Don't lift or twist your upper body.", source: PLANFIT_ISO_ROW },
    { says: "Each side moves on its own, so you can also row one arm at a time.", source: PLANFIT_ISO_ROW },
  ],
};

// Machine shrug: standing between two handles, one at each side.
const LEVER_SHRUG_ARMS = { abd: 12, flex: 2, turn: 0, elbow: 6 };
const leverShrugStart: Pose = { torso: 0, head: 0, arms: LEVER_SHRUG_ARMS, legs: CURL_LEGS, shrug: 0 };
const leverShrug: Demo = {
  start: leverShrugStart,
  end: { ...leverShrugStart, shrug: SHRUG },
  prop: "none",
  gear: [sideLevers(leverShrugStart, 62, 95, 34)],
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    ...shrugCues(SL_DB_SHRUG, "Hold the handles at your sides on straight arms, as you would dumbbells."),
    { says: "Your shoulders go straight up and down, not forward or back.", source: SL_DB_SHRUG },
  ],
};

// Lying T-bar row: chest on a sloping pad, feet on the machine's platform.
const lyingTBar = bentRow(CHEST_ROW_LEAN, 22, [26, 14, 12], [0.6, -0.3, -1], [0, 86, 8]);
/** The pad on two uprights, with room for the bar to swing between them. */
const tBarPad = (p: Pose): Gear[] => {
  const pad = inclineUnder(p)[0] as Extract<Gear, { kind: "block" }>;
  const [x, y, z] = pad.at;
  const back = 7;
  const top = y - back / Math.tan((p.torso * Math.PI) / 180);
  return [pad, ...[5, -5].map((out): Gear => ({ kind: "block", at: [x + out, top / 2, z - back], size: [3, top, 3] }))];
};
const lyingTBarRow: Demo = {
  ...lyingTBar,
  prop: "none",
  raise: 3,
  gear: [...tBarPad(lyingTBar.start), { kind: "block", at: nearHips(lyingTBar.start, 1.5, -6), size: [60, 3, 40] }, { kind: "landmine", at: nearHips(lyingTBar.start, 3, -120), grip: "t" }],
  palm: [
    [0, 0, -1],
    [0, -0.3, -1],
  ],
  cues: [
    { says: "Stand on the platform with your feet hip width apart and your chest against the pad.", source: FV_CHEST_T_BAR, check: leaning(30, 60) },
    { says: "Take the handles overhand, your arms fully straight.", source: FV_CHEST_T_BAR, check: armsHang },
    { says: "Pull your elbows up behind your body, close to your sides.", source: FV_CHEST_T_BAR, check: elbowsBack },
    { says: "Hold for a second, then lower slowly.", source: FV_CHEST_T_BAR },
    { says: "Keep your head and neck in line with your back.", source: FV_CHEST_T_BAR },
  ],
};

// Smith machine row: the bar goes straight up its rails, from a hang a little behind the shoulders to
// the lower chest.
const SMITH_ROW_LEAN = 66;
const smithRowAt = (down: number): V => {
  const back = 13;
  const v = inTorso([21 - BODY.shoulderSpan, -down, -back], SMITH_ROW_LEAN);
  return add([BODY.shoulderSpan, BODY.torso - BODY.shoulderDrop, 0], v);
};
const SMITH_ROW_POLE: V = [0.45, -0.1, -1];
const smithRowKeys = evenArms({ torso: SMITH_ROW_LEAN, head: -40, hip: ROW_HIP, legs: ROW_LEGS, arms: ARMS_LATER }, { hand: smithRowAt(59.65), pole: SMITH_ROW_POLE }, { hand: smithRowAt(24.5), pole: SMITH_ROW_POLE });
const smithRow: Demo = {
  ...fromKeys(smithRowKeys),
  prop: "barbell",
  gear: [{ kind: "smith" }],
  palm: [
    [0, 0, -1],
    [0, -0.3, -1],
  ],
  cues: [
    { says: "Stand with the bar over the middle of your feet, feet shoulder width apart.", source: REP_SMITH_ROW },
    { says: "Unhook the bar standing up, then hinge at your hips until your torso is 15 to 30° above level.", source: REP_SMITH_ROW, check: leaning(58, 76) },
    { says: "Hold the bar overhand, about shoulder width, with your arms hanging straight.", source: REP_SMITH_ROW, check: (s, t) => armsHang(s, t) ?? (gripHalf(s) > 27 ? `hands ${f1(gripHalf(s))} from the middle` : undefined) },
    { says: "Lead with your elbows and row until your upper arms are level with your torso.", source: REP_SMITH_ROW, check: (s, t) => (t === 1 && dot(sub(s.arms[0]!.mid, s.arms[0]!.root), s.axes.z) > 6 ? "upper arms still below the torso" : undefined) },
    { says: "Keep your chest up and your lower back flat.", source: REP_SMITH_ROW },
  ],
};

// --- Core: imported floor and bench work ----------------------------------------------------------

const SL_CRUNCH = "StrengthLog, Crunch: https://www.strengthlog.com/crunch/";
const PUREGYM_CRUNCH = "PureGym, Crunches: https://www.puregym.com/exercises/abs/crunches/";
const SL_BICYCLE = "StrengthLog, Bicycle Crunch: https://www.strengthlog.com/bicycle-crunch/";
const BARBEND_HEEL_TOUCH = "BarBend, Heel Touches: https://barbend.com/heel-touches";
const FV_CROSS_BODY = "Fitness Volt, Cross-Body Crunch: https://fitnessvolt.com/cross-body-crunch/";
const SL_OBLIQUE_CRUNCH = "StrengthLog, Oblique Crunch: https://www.strengthlog.com/oblique-crunch/";
const FV_DECLINE_CRUNCH = "Fitness Volt, Decline Crunch: https://fitnessvolt.com/decline-crunch/";
const CATALYST_DECLINE_CRUNCH = "Catalyst Athletics, Decline Crunch: https://catalystathletics.com/exercise/704/Decline-Crunch/";
const FV_TUCK_CRUNCH = "Fitness Volt, Tuck Crunch: https://fitnessvolt.com/tuck-crunch/";
const BARBEND_REVERSE_CRUNCH = "BarBend, Reverse Crunch: https://barbend.com/reverse-crunch/";
const SL_DEAD_BUG = "StrengthLog, Dead Bug: https://www.strengthlog.com/dead-bugs/";
const SL_LYING_LEG_RAISE = "StrengthLog, Lying Leg Raise: https://www.strengthlog.com/lying-leg-raise/";
const JEFIT_LEG_PULL_IN = "Jefit, Seated Bench Leg Pull-In: https://www.jefit.com/exercises/342/seated-bench-leg-pull-in";
const SL_JACKKNIFE = "StrengthLog, Jackknife Sit-Up: https://www.strengthlog.com/jackknife-sit-up/";
const FV_SIDE_JACKKNIFE = "Fitness Volt, Side Jackknife: https://fitnessvolt.com/side-jackknife/";
const SL_CORE_TWIST = "StrengthLog, Core Twist: https://www.strengthlog.com/core-twist/";
const PUREGYM_RUSSIAN_TWIST = "PureGym, Russian Twists: https://www.puregym.com/exercises/abs/russian-twists/";

/** Flat on the back. */
const SUPINE = -88;
/** Open hands beside the head, elbows out. */
const BY_HEAD: ArmPlace = { hand: [16, 60, 5], pole: [0.7, -1, 0.5] };
const BY_HEAD_PALM: [V, V] = [
  [-0.9, -0.4, 0],
  [-0.9, -0.4, 0],
];
/** How far the chest is lifted from lying flat. */
const chestUp = (s: Skeleton) => 90 - leanOf(s);
const curlsUp = (lo: number, hi = 70) => (s: Skeleton, t: number) => (t === 1 && (chestUp(s) < lo || chestUp(s) > hi) ? `chest lifted ${f1(chestUp(s))}°` : undefined);
/** The lower back's bones stay level. */
const lowBackDown = (s: Skeleton) => {
  const y = (s.spine?.[0] ?? s.axes).y;
  return y[1] > 0.12 ? "lower back off the floor" : undefined;
};
const kneesAbout = (lo: number, hi: number) => (s: Skeleton) => (kneeBend(s) < lo || kneeBend(s) > hi ? `knees bent ${f1(kneeBend(s))}°` : undefined);
/** Lying with the feet flat on the floor. */
const kneesUp = (p: Partial<Pose>): Pose => ({ torso: SUPINE, head: 0, hip: [0, 4.5, 0], legs: SIT_UP_LEGS, arms: BY_HEAD, ...p });
/** From one elbow to the knee on the other side. */
const elbowToKnee = (s: Skeleton, elbow: 0 | 1) => len(sub(s.arms[elbow]!.mid, s.legs[1 - elbow]!.mid));

const crunchHands: ArmPlace = { hand: [7, 34, 21], pole: [1, -0.6, -0.1] };
const crunch: Demo = {
  start: kneesUp({ arms: crunchHands }),
  end: kneesUp({ arms: crunchHands, curl: 42, head: 6 }),
  prop: "none",
  ground: true,
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Lie on your back with your knees bent to about 90°, hands in front of your chest.", source: SL_CRUNCH, check: kneesAbout(70, 110) },
    { says: "Lift your upper body by bending forward with your abs, as far as you can.", source: SL_CRUNCH, check: curlsUp(30) },
    { says: "Keep your lower back on the floor.", source: SL_CRUNCH, check: lowBackDown },
    { says: "Pause briefly at the top, then lower slowly.", source: PUREGYM_CRUNCH },
    { says: "Keep your neck in line with your back.", source: PUREGYM_CRUNCH },
  ],
};

// Bicycle crunch: one side to the other and back, the shoulders up the whole time.
const BIKE_IN = { flex: 122, abd: 3, knee: 100, ankle: 15 };
const BIKE_OUT = { flex: 26, abd: 0, knee: 8, ankle: 25 };
const bicycleAt = (left: boolean): Pose => ({ torso: SUPINE, head: 8, curl: 40, wring: left ? 47 : -47, hip: [0, 10, 0], arms: BY_HEAD, legs: left ? BIKE_IN : BIKE_OUT, legsR: left ? BIKE_OUT : BIKE_IN });
const bicycleCrunch: Demo = {
  start: bicycleAt(true),
  end: bicycleAt(false),
  prop: "none",
  ground: "hips",
  hands: "open",
  palm: BY_HEAD_PALM,
  cues: [
    { says: "Lie on your back with your hands behind your head and your legs raised, knees bent.", source: SL_BICYCLE },
    { says: "Lift your head and shoulders with your core.", source: SL_BICYCLE, check: (s) => (chestUp(s) < 20 ? `chest lifted only ${f1(chestUp(s))}°` : undefined) },
    {
      says: "Straighten one leg as you turn to bring the elbow on that side toward the other knee.",
      source: SL_BICYCLE,
      check: (s, t) => {
        if (t !== 0 && t !== 1) return undefined;
        const d = elbowToKnee(s, t === 0 ? 1 : 0);
        return d > 22 ? `elbow ${f1(d)} from the knee` : undefined;
      },
    },
    { says: "Swap sides in a pedalling motion, controlled and steady.", source: SL_BICYCLE },
  ],
};

// Heel touch: shoulders lifted, bending from side to side, each hand to its own heel.
const HEEL_LEGS: LegPlant = { ankle: [19, BODY.ankle, 29], pole: [0.1, 1, 0.3] };
const heelTouchAt = (left: boolean): Pose => {
  const base = kneesUp({ hip: [0, 1.5, 0], curl: 30, head: 8, bend: left ? 26 : -26, legs: HEEL_LEGS, arms: ARMS_LATER });
  const reachOut = (side: 0 | 1): ArmPlace => {
    const x = side ? -1 : 1;
    const at = intoTorso(base, (side === 0) === left ? [x * 28, 7, 19] : [x * 38, 8, -3]);
    return { hand: side ? mirrorX(at) : at, pole: [1, 0, -0.4] };
  };
  return { ...base, arms: reachOut(0), armsR: reachOut(1) };
};
const heelTouch: Demo = {
  start: heelTouchAt(true),
  end: heelTouchAt(false),
  prop: "none",
  ground: true,
  hands: "open",
  palm: [
    [-0.7, 0, -0.7],
    [-0.7, 0, -0.7],
  ],
  cues: [
    { says: "Lie on your back with your feet flat and your knees bent.", source: BARBEND_HEEL_TOUCH, check: (s) => (kneeBend(s) < 80 ? `knees bent only ${f1(kneeBend(s))}°` : undefined) },
    { says: "Lift your head, shoulders and upper back, your chin gently tucked.", source: BARBEND_HEEL_TOUCH, check: (s) => (chestUp(s) < 15 ? `chest lifted only ${f1(chestUp(s))}°` : undefined) },
    {
      says: "Bend to one side to touch that heel, come back to the middle, and go to the other side.",
      source: BARBEND_HEEL_TOUCH,
      check: (s, t) => {
        if (t !== 0 && t !== 1) return undefined;
        const d = len(sub(s.arms[t]!.tip, s.legs[t]!.heel!));
        return d > 14 ? `hand ${f1(d)} from the heel` : undefined;
      },
    },
    { says: "Keep your lower back on the floor and move slowly.", source: BARBEND_HEEL_TOUCH, check: lowBackDown },
  ],
};

// Cross-body crunch: the left elbow and the right knee meet over the stomach.
const crossBody: Demo = {
  start: kneesUp({ legsR: SIT_UP_LEGS }),
  end: kneesUp({ curl: 46, wring: -42, head: 6, legsR: { ankle: [6, 46, 44], pole: [-0.1, 1, -0.2], pitch: -60 } }),
  prop: "none",
  ground: true,
  hands: "open",
  palm: BY_HEAD_PALM,
  cues: [
    { says: "Lie on your back, knees bent and feet flat, fingers lightly behind your ears and elbows out.", source: FV_CROSS_BODY, check: kneesAbout(70, 110) },
    {
      says: "Twist to bring one elbow and the opposite knee together above your navel.",
      source: FV_CROSS_BODY,
      check: (s, t) => (t === 1 && elbowToKnee(s, 0) > 20 ? `elbow ${f1(elbowToKnee(s, 0))} from the knee` : undefined),
    },
    { says: "Lower slowly, then switch sides.", source: FV_CROSS_BODY },
    { says: "Don't pull on your head.", source: FV_CROSS_BODY },
  ],
};

// Oblique crunch: up on a diagonal, both feet staying down.
const obliqueCrunch: Demo = {
  start: kneesUp({}),
  end: kneesUp({ curl: 40, wring: -32, head: 6 }),
  prop: "none",
  ground: true,
  hands: "open",
  palm: BY_HEAD_PALM,
  cues: [
    { says: "Lie on your back with your hands at the sides of your head and your knees bent to about 90°.", source: SL_OBLIQUE_CRUNCH, check: kneesAbout(70, 110) },
    {
      says: "Lift your upper body on a diagonal, one elbow and shoulder moving toward the opposite knee.",
      source: SL_OBLIQUE_CRUNCH,
      check: (s, t) => (t === 1 ? (curlsUp(20)(s, t) ?? (s.arms[0]!.mid[0] - s.hip[0] > 32 ? "elbow not coming across" : undefined)) : undefined),
    },
    { says: "Bend as far as you can, then lower back down.", source: SL_OBLIQUE_CRUNCH },
    { says: "Do the same number of reps on each side.", source: SL_OBLIQUE_CRUNCH },
  ],
};

const declineCrunchStart: Pose = { ...declineStart, arms: BY_HEAD, curl: 8 };
const declineCrunch: Demo = {
  start: declineCrunchStart,
  end: { ...declineCrunchStart, curl: 42, head: 6 },
  prop: "none",
  hands: "open",
  raise: DECLINE_RAISE,
  gear: [...backPad(declineStart, -0.45, 1.25, DECLINE_RAISE + 3), ...shinRoller(declineStart, DECLINE_RAISE)],
  palm: BY_HEAD_PALM,
  cues: [
    { says: "Hook your feet under the rollers and lie back, your hands lightly behind your ears.", source: FV_DECLINE_CRUNCH, check: (s, t) => (t === 0 && s.axes.y[1] > 0 ? "not lying back" : undefined) },
    { says: "Curl your upper body up as high as your abs can take it, without sitting all the way up.", source: FV_DECLINE_CRUNCH, check: curlsUp(15, 40) },
    { says: "Press your lower back into the bench: don't hinge at your hips.", source: CATALYST_DECLINE_CRUNCH, check: lowBackDown },
    { says: "Lower slowly, keeping your shoulders just off the bench between reps.", source: FV_DECLINE_CRUNCH },
    { says: "Don't pull on your neck.", source: FV_DECLINE_CRUNCH },
  ],
};

// Tuck crunch: thighs upright and shins level the whole time.
const tuckAt = (curl: number, head: number): Pose => ({
  torso: SUPINE,
  head,
  curl,
  hip: [0, 10, 0],
  legs: { flex: 92, abd: -1, knee: 90, ankle: 10 },
  arms: BY_HEAD,
});
const tuckCrunch: Demo = {
  start: tuckAt(0, 0),
  end: tuckAt(42, 6),
  prop: "none",
  ground: "hips",
  hands: "open",
  palm: BY_HEAD_PALM,
  cues: [
    { says: "Lie on your back with your knees over your hips, bent to 90°. Cross your arms on your chest or put your fingers behind your head.", source: FV_TUCK_CRUNCH, check: kneesAbout(80, 100) },
    { says: "Curl your upper body toward your knees, breathing out.", source: FV_TUCK_CRUNCH, check: curlsUp(30) },
    { says: "Keep your legs still and your lower back on the floor.", source: FV_TUCK_CRUNCH, check: lowBackDown },
    { says: "Lower your shoulders slowly. Don't pull on your neck.", source: FV_TUCK_CRUNCH },
  ],
};

// Reverse crunch: the upper back stays down while the lower back rolls up off the floor.
const reverseCrunchAt = (roll: number): Pose => {
  const base: Pose = { torso: SUPINE - roll, curl: roll, head: 0, hip: [0, 0, 0], legs: { flex: 92 + roll * 0.25, abd: 0, knee: 90, ankle: 10 }, arms: ARMS_LATER };
  const at = { ...base, hip: sub([0, 9.5 + BODY.torso * Math.cos((SUPINE * Math.PI) / 180), -50], skeleton(base).chest) };
  return { ...at, arms: { hand: intoTorso(at, [28, 4, 4]), pole: [1, 0, -0.3] } };
};
const reverseCrunch: Demo = {
  ...fromKeys([0, 10, 20, 30, 40].map(reverseCrunchAt)),
  prop: "none",
  ground: "chest",
  hands: "flat",
  palm: [
    [0, 0, -1],
    [0, 0, -1],
  ],
  cues: [
    { says: "Lie flat with your arms at your sides, palms pressed down.", source: BARBEND_REVERSE_CRUNCH, check: (s) => (chestUp(s) > 6 ? `chest lifted ${f1(chestUp(s))}°` : undefined) },
    { says: "Lift your legs with your knees bent to 90°, and keep that bend the whole time.", source: BARBEND_REVERSE_CRUNCH, check: kneesAbout(80, 100) },
    { says: "Crunch your abs to roll your lower back off the floor, bringing your knees to your chest.", source: BARBEND_REVERSE_CRUNCH, check: (s, t) => (t === 1 && s.hip[1] < s.chest[1] + 4 ? "hips not off the floor" : undefined) },
    { says: "Curl with your abs, not your legs.", source: BARBEND_REVERSE_CRUNCH },
    { says: "Lower your back to the floor bit by bit.", source: BARBEND_REVERSE_CRUNCH },
  ],
};

// Dead bug: one leg and the opposite arm reach away, then the others.
const BUG_ARM: ArmPlace = reachAlong([0, 0, 1], [1, -0.4, 0], 61.1);
const BUG_ARM_BACK: ArmPlace = reachAlong([0.05, 1, 0.12], [1, 0, 0.6], 61.1);
const BUG_LEG = { flex: 92, abd: 0, knee: 90, ankle: 0 };
const BUG_LEG_OUT = { flex: 14, abd: 0, knee: 4, ankle: 10 };
const bugAt = (o: Partial<Pose> = {}): Pose => ({ torso: SUPINE, head: 0, hip: [0, 10, 0], arms: BUG_ARM, armsR: BUG_ARM, legs: BUG_LEG, legsR: BUG_LEG, ...o });
const deadBug: Demo = {
  ...fromKeys([bugAt(), bugAt({ arms: BUG_ARM_BACK, legsR: BUG_LEG_OUT }), bugAt(), bugAt({ armsR: BUG_ARM_BACK, legs: BUG_LEG_OUT }), bugAt()]),
  cycle: true,
  prop: "none",
  ground: true,
  hands: "open",
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    {
      says: "Lie on your back with your arms straight up and your knees over your hips, bent to 90°.",
      source: SL_DEAD_BUG,
      check: (s, t) => (t === 0 ? (kneesAbout(80, 100)(s) ?? straightArms(s)) : undefined),
    },
    {
      says: "Straighten one leg toward the floor and lower the opposite arm overhead, as far as you can.",
      source: SL_DEAD_BUG,
      check: (s) => {
        // Whenever a leg is out straight, it's the other side's arm that is back.
        const out = s.legs.findIndex((l) => l.end[2] - s.hip[2] > 75);
        if (out < 0) return undefined;
        return s.arms[1 - out]!.tip[2] > s.arms[out]!.tip[2] - 35 ? "the arm on the leg's own side is back" : undefined;
      },
    },
    { says: "Keep your lower back on the floor.", source: SL_DEAD_BUG, check: lowBackDown },
    { says: "Come back to the start, then switch sides.", source: SL_DEAD_BUG },
  ],
};

// Lying leg raise on a bench: the hips at its end, hands holding its sides.
const BENCH_LIE_HIP: V = [0, 53, 0];
const benchLegRaiseAt = (flex: number): Pose => {
  const p: Pose = { torso: SUPINE, head: 0, hip: BENCH_LIE_HIP, legs: { flex, abd: -2, knee: 6, ankle: 20 }, arms: ARMS_LATER };
  return { ...p, arms: { hand: intoTorso(p, [17.5, 42, 6]), pole: [1, 0, -0.5] } };
};
const benchLegRaiseStart = benchLegRaiseAt(2);
const benchUnder = (p: Pose, top: number, from: number, to: number): Gear => {
  const at = inFrame(p)([0, top, (from + to) / 2]);
  return { kind: "bench", top: at, size: [28, to - from] };
};
const benchLegRaise: Demo = {
  start: benchLegRaiseStart,
  end: benchLegRaiseAt(90),
  prop: "none",
  frame: "hips",
  gear: [benchUnder(benchLegRaiseStart, 40.5, -82, 9)],
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Lie on your back with your legs straight. On a bench, hold its sides by your hips.", source: SL_LYING_LEG_RAISE, check: (s) => (kneeBend(s) > 20 ? `knees bent ${f1(kneeBend(s))}°` : undefined) },
    {
      says: "Lift your legs, keeping them straight, until they point straight up.",
      source: SL_LYING_LEG_RAISE,
      check: (s, t) => (t === 1 && deg(sub(s.legs[0]!.end, s.legs[0]!.root), [0, 1, 0]) > 12 ? "legs not upright at the top" : undefined),
    },
    { says: "Lower them again with control.", source: SL_LYING_LEG_RAISE },
    { says: "Bend your knees slightly to make it easier.", source: SL_LYING_LEG_RAISE },
  ],
};

// Leg pull-in: from long legs just off the floor to the knees over the chest, shins level.
const pullInAt = (k: number): Pose => ({ torso: SUPINE, head: 0, hip: [0, 10, 0], legs: { flex: 8 + 102 * k, abd: 0, knee: 5 + 105 * k, ankle: 15 }, arms: { hand: [27, -13, -5], pole: [1, 0, -0.3] } });
const legPullIn: Demo = {
  start: pullInAt(0),
  end: pullInAt(1),
  prop: "none",
  ground: "hips",
  hands: "flat",
  palm: [
    [0, 0, -1],
    [0, 0, -1],
  ],
  cues: [
    { says: "Lie on your back with your legs straight and your arms at your sides.", source: SL_LYING_LEG_RAISE, check: (s, t) => (t === 0 ? kneesAbout(0, 15)(s) : undefined) },
    { says: "Pull your knees toward your chest, breathing out.", source: JEFIT_LEG_PULL_IN, check: (s, t) => (t === 1 && s.legs[0]!.mid[2] > s.hip[2] ? "knees not over the stomach" : undefined) },
    { says: "Squeeze your abs and hold, then straighten your legs again.", source: JEFIT_LEG_PULL_IN },
  ],
};

// The same sitting on the end of a bench, leaning back on the hands.
const benchPullInAt = (k: number): Pose => {
  const p: Pose = { torso: -42 + 10 * k, curl: 6 + 16 * k, head: 8, hip: BENCH_LIE_HIP, legs: { flex: 42 + 82 * k, abd: 0, knee: 8 + 107 * k, ankle: 15 }, arms: ARMS_LATER };
  return { ...p, arms: { hand: intoTorso(p, [17.5, 36.5 - 2.7 * k, -26 - 3.2 * k]), pole: [0.3, 0.67, -0.74] } };
};
const benchPullIn: Demo = {
  ...fromKeys([0, 0.25, 0.5, 0.75, 1].map(benchPullInAt)),
  prop: "none",
  frame: "hips",
  gear: [benchUnder(benchPullInAt(0), 42, -75, 9)],
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Sit at the end of a bench with your legs out in front of you, leaning back.", source: JEFIT_LEG_PULL_IN, check: (s, t) => (t === 0 && (s.axes.y[2] > -0.3 || kneeBend(s) > 15) ? "not leaning back with long legs" : undefined) },
    { says: "Pull your knees in until they reach chest height, breathing out.", source: JEFIT_LEG_PULL_IN, check: (s, t) => (t === 1 && s.legs[0]!.mid[1] - s.hip[1] < 24 ? `knees only ${f1(s.legs[0]!.mid[1] - s.hip[1])} above the hips` : undefined) },
    { says: "Squeeze your abs and hold, then straighten your legs again.", source: JEFIT_LEG_PULL_IN },
  ],
};

// Jackknife sit-up: legs and upper body fold up together into a V, the hands to the feet.
const jackUp = (() => {
  const p: Pose = { torso: -50, curl: 26, head: 4, hip: [0, 10, 0], legs: { flex: 86, abd: -1, knee: 5, ankle: 30 }, arms: ARMS_LATER };
  const elev = (38 * Math.PI) / 180;
  const s = skeleton(p);
  const to = add(s.arms[0]!.root, mul([-0.06, Math.sin(elev), Math.cos(elev)], 60));
  return { ...p, arms: { hand: intoTorso(p, to), pole: [1, -0.6, 0] as V } };
})();
const jackknife: Demo = {
  start: { torso: SUPINE, curl: 0, head: 0, hip: [0, 10, 0], legs: { flex: 6, abd: -1, knee: 5, ankle: 30 }, arms: reachAlong([-0.02, 1, 0.1], [1, 0, 0.6], 61.1) },
  end: jackUp,
  prop: "none",
  ground: "hips",
  hands: "open",
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Lie on your back with your legs straight and your arms stretched out overhead.", source: SL_JACKKNIFE, check: (s, t) => (kneeBend(s) > 15 ? `knees bent ${f1(kneeBend(s))}°` : t === 0 ? straightArms(s) : undefined) },
    {
      says: "Lift your legs and upper body together into a V, your hands reaching for your feet.",
      source: SL_JACKKNIFE,
      check: (s, t) => (t === 1 && (chestUp(s) < 45 || s.legs[0]!.end[1] < s.hip[1] + 45) ? "not folded into a V" : undefined),
    },
    { says: "Pause, then lower with control without letting your feet or arms touch the floor.", source: SL_JACKKNIFE },
  ],
};

// Side jackknife: on the left side, the shoulders and the top leg folding up toward each other.
const sideJackAt = (k: number): Pose => {
  const p: Pose = { torso: 0, roll: 89, bend: -6 - 21 * k, head: 0, hip: [0, 16, 0], legs: { flex: 0, abd: -2, knee: 4, ankle: 25 }, legsR: { flex: 0, abd: -2 + 34 * k, knee: 4, ankle: 25 }, arms: ARMS_LATER, armsR: { hand: [8, 67, 1], pole: [1, -0.5, -0.2] } };
  return { ...p, arms: { hand: intoTorso(p, [42, 4, 52]), pole: [0, -1, 0] } };
};
const sideJackknife: Demo = {
  ...fromKeys([0, 0.25, 0.5, 0.75, 1].map(sideJackAt)),
  prop: "none",
  ground: "hips",
  hands: "open",
  palm: [
    [0, -1, 0],
    [0, -1, 0],
  ],
  palmR: [0, -0.9, -0.4],
  cues: [
    { says: "Lie on one side with your body straight, your hips and shoulders stacked.", source: FV_SIDE_JACKKNIFE },
    { says: "Put your top hand to your temple with the elbow back, and your bottom arm out in front for balance.", source: FV_SIDE_JACKKNIFE },
    {
      says: "Lift your shoulders and your top leg toward each other, folding at the waist.",
      source: FV_SIDE_JACKKNIFE,
      check: (s, t) => (t === 1 && (s.chest[1] < s.hip[1] + 8 || s.legs[1]!.end[1] < s.hip[1] + 30) ? "shoulders or top leg not lifted" : undefined),
    },
    { says: "Lower slowly. Don't lean forward or back.", source: FV_SIDE_JACKKNIFE },
    { says: "Do the same on the other side. To make it harder, lift both legs.", source: FV_SIDE_JACKKNIFE },
  ],
};

// Russian twist: seated and leaning back, the shoulders turning over still hips.
const russianAt = (wring: number): Pose => ({ torso: -36, curl: 12, head: 8, wring, hip: [0, 0, 0], legs: { ankle: [11, BODY.ankle, 50], pole: [0.1, 1, 0.3] }, arms: { hand: [2, 27, 45], pole: [1, -0.6, 0] } });
const russianTwist: Demo = {
  start: russianAt(42),
  end: russianAt(-42),
  prop: "none",
  ground: true,
  hands: "open",
  // The palms stay together in front of the chest as it turns.
  palm: [
    [-0.74, 0, 0.67],
    [-0.74, 0, -0.67],
  ],
  palmR: [
    [-0.74, 0, -0.67],
    [-0.74, 0, 0.67],
  ],
  cues: [
    { says: "Sit with your knees bent and your feet on the floor or just above it, leaning slightly back with a straight back.", source: SL_CORE_TWIST, check: (s) => (s.axes.y[2] > -0.1 ? "not leaning back" : undefined) },
    { says: "Turn your torso to one side, your hands moving toward that hip.", source: SL_CORE_TWIST, check: (s, t) => (t === 0 && s.axes.z[0] < 0.45 ? "chest not turned" : undefined) },
    { says: "Come back through the middle and turn to the other side, keeping your hips still.", source: SL_CORE_TWIST, check: (s, t) => (t === 1 && s.axes.z[0] > -0.45 ? "chest not turned" : undefined) },
    { says: "Lift your feet, or hold a weight, to make it harder.", source: PUREGYM_RUSSIAN_TWIST },
  ],
};

// --- Core: imported hanging, wheel, cable and weight work -------------------------------------------

const BARBEND_TOES_TO_BAR = "BarBend, Toes-to-Bar: https://barbend.com/toes-to-bar/";
const SL_CAPTAINS_CHAIR = "StrengthLog, Captain's Chair Knee Raise: https://www.strengthlog.com/captains-chair-knee-raise/";
const SL_AB_WHEEL = "StrengthLog, Kneeling Ab Wheel Roll-Out: https://www.strengthlog.com/kneeling-ab-wheel-roll-out/";
const FIT_FATHER_FALLOUT = "Fit Father Project, TRX Fallout: https://fitfatherproject.com/trx-fallout";
const SL_PALLOF = "StrengthLog, Pallof Press: https://www.strengthlog.com/pallof-press/";
const SL_CHOP_UP = "StrengthLog, Cable Wood Chop, Low to High: https://www.strengthlog.com/cable-machine-wood-chop-low-to-high/";
const SL_SIDE_BEND = "StrengthLog, Dumbbell Side Bend: https://www.strengthlog.com/dumbbell-side-bend/";
const SL_WINDMILL = "StrengthLog, Kettlebell Windmill: https://www.strengthlog.com/kettlebell-windmill/";
const SL_LANDMINE_ROTATION = "StrengthLog, Landmine Rotation: https://www.strengthlog.com/landmine-rotation/";

/** A hand `reach` from its shoulder along a figure-frame direction, however the spine is bent. */
const reachWorld = (p: Pose, side: 0 | 1, dir: V, reach: number, pole: V): ArmPlace => {
  const hand = intoTorso(p, add(skeleton(p).arms[side]!.root, mul(norm(dir), reach)));
  return { hand: side ? mirrorX(hand) : hand, pole };
};

// Hanging pike: straight legs all the way up to the bar, the pelvis rolling up under it.
const pikeAt = (k: number): Pose => {
  const p: Pose = { torso: -42 * k, curl: 30 * k, head: 0, hip: [0, 0, 0], arms: ARMS_LATER, legs: { flex: 4 + 134 * k, abd: -2.5, knee: 3, ankle: 15 } };
  return { ...p, arms: reachWorld(p, 0, [0.07, 1, 0], 61.1, [1, 0, -0.3]) };
};
const PIKES = [0, 0.2, 0.4, 0.6, 0.8, 1].map(pikeAt);
const hangingPike: Demo = {
  ...fromKeys(PIKES),
  prop: "none",
  ...pullUpBar(PIKES),
  palm: [
    [0, 0, 1],
    [0, 0, 1],
  ],
  cues: [
    { says: "Hang from a bar, hands slightly wider than your shoulders, legs together and toes pointed.", source: BARBEND_TOES_TO_BAR, check: (s) => straightArms(s) ?? (kneeBend(s) > 15 ? "knees bent" : undefined) },
    { says: "Pull your shoulder blades down and back, and brace your abs.", source: BARBEND_TOES_TO_BAR },
    {
      says: "Lean back slightly as you raise your legs, until your feet reach the bar.",
      source: BARBEND_TOES_TO_BAR,
      check: (s, t) => {
        if (t !== 1) return undefined;
        const d = s.arms[0]!.tip[1] - s.legs[0]!.tip[1];
        return d > 22 ? `feet ${f1(d)} below the hands` : undefined;
      },
    },
    { says: "Lower slowly without swinging. Bend your knees to make it easier.", source: BARBEND_TOES_TO_BAR },
  ],
};

// Captain's chair: the forearms on pads, the back against its own, the legs free.
const CHAIR_HIP: V = [0, 100, 0];
const chairAt = (k: number): Pose => ({ torso: 0, head: 0, curl: 6 * k, hip: CHAIR_HIP, legs: { flex: 4 + 111 * k, abd: 0, knee: 8 + 97 * k, ankle: 15 }, arms: ARMS_LATER });
const chairArms = (p: Pose): Pose => {
  const sh = skeleton({ ...p, curl: 0 }).arms[0]!.root;
  return { ...p, arms: { hand: intoTorso(p, [sh[0] + 3, sh[1] - BODY.upperArm + 1, sh[2] + BODY.forearm + 5]), pole: [0.1, -1, -0.5] } };
};
const CHAIR_START = chairArms(chairAt(0));
const captainsChair: Demo = (() => {
  const at = inFrame(CHAIR_START);
  const s = skeleton(CHAIR_START);
  const elbow = s.arms[0]!.mid;
  const pad = elbow[1] + 5.6; // the model's arms are a little higher than the skeleton's
  const block = (v: V, size: V): Gear => ({ kind: "block", at: at(v), size });
  return {
    ...fromKeys([0, 0.25, 0.5, 0.75, 1].map((k) => chairArms(chairAt(k)))),
    prop: "none",
    frame: "hips",
    gear: [
      ...[1, -1].flatMap((side) => [block([side * (elbow[0] + 1), pad, elbow[2] + 11], [12, 6, 34]), block([side * (elbow[0] + 1), (pad - 3) / 2, elbow[2] - 4], [5, pad - 3, 5])]),
      ...[1, -1].map((side) => block([side * (s.arms[0]!.end[0] - 2.2), pad + 8, s.arms[0]!.end[2] + 2.5], [3, 16, 3])), // a handle through each fist
      block([0, s.hip[1] + 26, s.hip[2] - BACK - 5.5], [28, 56, 6]),
      block([0, (s.hip[1] + 26) / 2, s.hip[2] - BACK - 11.5], [6, s.hip[1] + 26, 6]),
    ],
    palm: [
      [-1, 0, 0],
      [-1, 0, 0],
    ],
    cues: [
      { says: "Rest your forearms on the pads and hold the handles, your back against the support.", source: SL_CAPTAINS_CHAIR, check: (s) => (elbowBend(s) < 65 || elbowBend(s) > 110 ? `elbow bent ${f1(elbowBend(s))}°` : undefined) },
      { says: "Lift your knees toward your chest.", source: SL_CAPTAINS_CHAIR, check: (s, t) => (t === 1 && s.legs[0]!.mid[1] < s.hip[1] + 8 ? "knees not above the hips" : undefined) },
      { says: "Pause at the top, then lower your legs with control.", source: SL_CAPTAINS_CHAIR },
    ],
  };
})();

// Ab wheel: on the knees, rolling out until the body is one long line.
const wheelAt = (k: number): Pose => {
  const lean = (62 * k * Math.PI) / 180;
  const p: Pose = {
    torso: 70 + 5 * k,
    head: -14,
    hip: [0, KNEEL_HIP[1] - BODY.thigh * (1 - Math.cos(lean)), KNEEL_HIP[2] + BODY.thigh * Math.sin(lean)],
    legs: KNEEL_LEGS,
    arms: ARMS_LATER,
  };
  const sh = skeleton(p).arms[0]!.root;
  const down = sh[1] - 9; // the wheel's axle
  const across = sh[0] - 11;
  return { ...p, arms: { hand: intoTorso(p, [11, 9, sh[2] + Math.sqrt(61.1 ** 2 - down ** 2 - across ** 2)]), pole: [1, 0, 0.4] } };
};
const abRoller: Demo = {
  ...fromKeys([0, 0.2, 0.4, 0.6, 0.8, 1].map(wheelAt)),
  prop: "none",
  ground: true,
  gear: [{ kind: "wheel" }],
  palm: [
    [0, -1, 0],
    [0, -1, 0],
  ],
  cues: [
    { says: "Kneel and hold the wheel with both hands on the floor in front of you.", source: SL_AB_WHEEL, check: (s) => (s.arms[0]!.tip[1] > 13 ? "wheel off the floor" : straightArms(s)) },
    {
      says: "Roll forward, straightening your body as far as you can.",
      source: SL_AB_WHEEL,
      check: (s, t) => (t === 1 && hipBendOff(s) > 60 ? `hips bent ${f1(hipBendOff(s))}°` : undefined),
    },
    { says: "Keep your back straight.", source: SL_AB_WHEEL },
    { says: "Pull yourself back to the start with your abs.", source: SL_AB_WHEEL },
  ],
};

// Fallout: a standing plank on straps, the body tipping forward as straight arms go overhead.
const falloutAt = (k: number): Pose => {
  const lean = 40 + 20 * k;
  const r = (lean * Math.PI) / 180;
  const LEG = BODY.thigh + BODY.shin - 0.3;
  const ankle: V = [BODY.hipSpan, BODY.ankle + BODY.ball * Math.sin((50 * Math.PI) / 180), 0];
  const p: Pose = { torso: lean, head: -8, hip: [0, ankle[1] + LEG * Math.cos(r), LEG * Math.sin(r)], legs: { ankle, pole: [0, -0.3, 1], pitch: 50, toeOut: 0 }, arms: ARMS_LATER };
  const from = (125 - 32 * k) * (Math.PI / 180); // the arms, from straight up
  return { ...p, arms: reachWorld(p, 0, [0.08, Math.cos(from), Math.sin(from)], 61.1, [1, -0.3, -0.2]) };
};
const suspendedFallout: Demo = (() => {
  const keys = [0, 0.25, 0.5, 0.75, 1].map(falloutAt);
  const [a, b] = [skeleton(keys[0]!).arms[0]!.tip, skeleton(keys[4]!).arms[0]!.tip];
  // The straps hang from where both ends of the rep are the same length away.
  const top = 215;
  const z = (b[1] ** 2 + b[2] ** 2 - a[1] ** 2 - a[2] ** 2 - 2 * top * (b[1] - a[1])) / (2 * (b[2] - a[2]));
  const mid = -BODY.hipSpan;
  return {
    ...fromKeys(keys),
    prop: "none",
    ground: true,
    gear: [
      { kind: "block", at: [mid, top, z], size: [130, 4, 4] },
      ...[63, -63].map((x): Gear => ({ kind: "block", at: [mid + x, top / 2, z], size: [5, top, 5] })),
      ...([1, -1] as const).map((side): Gear => ({ kind: "cable", pulley: [mid + side * 23, top, z], grip: side === 1 ? "left" : "right", hung: true })),
    ],
    palm: [
      [0, -1, 0.2],
      [0, -1, 0.2],
    ],
    cues: [
      { says: "Set the handles below waist height, grip them and lean into the straps as if for a push-up, arms straight.", source: FIT_FATHER_FALLOUT, check: straightArms },
      {
        says: "Lean further forward as you raise your straight arms up past your head.",
        source: FIT_FATHER_FALLOUT,
        check: (s, t) => {
          if (t !== 1) return undefined;
          const a = deg(sub(s.arms[0]!.tip, s.arms[0]!.root), s.axes.y);
          return a > 45 ? `arms ${f1(a)}° from overhead` : undefined;
        },
      },
      { says: "Move only at your shoulders: don't let your hips sag or pike.", source: FIT_FATHER_FALLOUT, check: bodyLine },
      { says: "Pause, then come back slowly, without using momentum.", source: FIT_FATHER_FALLOUT },
    ],
  };
})();

// Pallof press: side-on to the pulley, pressing straight out without being turned.
const pallofAt = (z: number): Pose => bothHands({ torso: 0, head: 0, hip: [0, 90, 0], legs: { ankle: [12, BODY.ankle, 0], pole: [0.1, 0, 1] }, arms: NO_ARMS }, [0, 37, z]);
const pallofPress: Demo = {
  start: pallofAt(24),
  end: pallofAt(59.1),
  prop: "none",
  viewFrom: "left",
  gear: [{ kind: "cable", pulley: nearHips(pallofAt(24), 127, 34, -95), grip: "right", stack: [-1, 0, 0] }],
  palm: [
    [-0.8, 0, 0.6],
    [-0.8, -0.6, 0],
  ],
  cues: [
    { says: "Set the pulley at chest height and stand side-on to it, feet hip width apart, knees slightly bent.", source: SL_PALLOF },
    { says: "Hold the handle at your chest with both hands.", source: SL_PALLOF, check: (s, t) => (t === 0 && handAlong(s).out > 30 ? "hands not at the chest" : undefined) },
    { says: "Press it straight out in front of you until your arms are straight.", source: SL_PALLOF, check: (s, t) => (t === 1 ? straightArms(s) : undefined) },
    { says: "Don't let the cable turn you: hold briefly, then bring it back.", source: SL_PALLOF },
  ],
};

// Cable lift: the woodchopper the other way up, from a low pulley to high on the far side.
const liftAt = (k: number): Pose => {
  const p: Pose = { torso: 16 * (1 - k), twist: -30 + 45 * k, wring: -22 + 40 * k, head: 0, hip: [0, 82 + 6 * k, -4 * (1 - k)], legs: CHOP_LEGS, arms: NO_ARMS };
  const up = (-48 + 88 * k) * (Math.PI / 180);
  return bothHands(p, meetAt([0, Math.sin(up), Math.cos(up)], 60.2));
};
/** Palms toward each other in front of a chest turned to the left by a at the start, b at the end. */
const facingTurned = (a: number, b: number): Required<Pick<Demo, "palm" | "palmR">> => {
  const at = (deg: number, side: 1 | -1): V => [-Math.cos((deg * Math.PI) / 180), 0, side * Math.sin((deg * Math.PI) / 180)];
  return { palm: [at(a, 1), at((a + b) / 2, 1), at(b, 1)], palmR: [at(a, -1), at((a + b) / 2, -1), at(b, -1)] };
};
const cableLift: Demo = {
  ...fromKeys([0, 0.25, 0.5, 0.75, 1].map(liftAt)),
  prop: "none",
  viewFrom: "left",
  gear: [{ kind: "cable", pulley: nearHips(liftAt(0), 14, 40, -95), grip: "right", stack: [-1, 0, 0] }],
  ...facingTurned(-52, 33),
  cues: [
    { says: "Fasten a handle at the lowest setting, grip it with both hands and stand side-on to the pulley.", source: SL_CHOP_UP, check: (s, t) => (t === 0 && barAt(s)[1] > s.hip[1] + 15 ? "hands not low at the start" : undefined) },
    { says: "Keep your arms almost straight.", source: SL_CHOP_UP, check: (s) => (elbowBend(s) > 35 ? `elbow bent ${f1(elbowBend(s))}°` : undefined) },
    {
      says: "Pull the handle diagonally up across your body, turning as you go.",
      source: SL_CHOP_UP,
      check: (s, t) => (t === 1 && (barAt(s)[1] < s.neck[1] || barAt(s)[0] < s.hip[0]) ? "hands not high on the far side" : undefined),
    },
    { says: "Return with control, then do the other side.", source: SL_CHOP_UP },
  ],
};

// Side bend: the hand without the dumbbell rests on the hip.
const sideBendAt = (bend: number): Pose => {
  const p: Pose = { torso: 0, bend, head: 0, hip: [0, 90.2, 0], legs: { ankle: [16, BODY.ankle, 0], pole: [0.1, 0, 1] }, arms: ARMS_LATER };
  return { ...p, arms: reachWorld(p, 0, [0.09, -1, 0], 60.8, [0.3, 0, -1]), armsR: { hand: mirrorX(intoTorso(p, [-17.5 - (2.7 * bend) / 27, 90.2 + 7, 3])), pole: [1, -0.1, -0.5] } };
};
const dumbbellSideBend: Demo = {
  ...fromKeys([0, 9, 18, 27].map(sideBendAt)),
  prop: "dumbbell",
  viewFrom: "left",
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  palmR: [-0.8, -0.6, 0],
  cues: [
    { says: "Stand with your feet shoulder width apart, a dumbbell in one hand and the other hand on your hip or by your head.", source: SL_SIDE_BEND },
    {
      says: "Bend to the side the dumbbell is on, as far as you can.",
      source: SL_SIDE_BEND,
      check: (s, t) => (t === 1 && s.chest[0] - s.hip[0] < 8 ? "not bent toward the dumbbell" : undefined),
    },
    { says: "Move only to the side: don't lean forward or back.", source: SL_SIDE_BEND, check: (s) => (Math.abs(s.chest[2] - s.hip[2]) > 2 ? "leaning forward or back" : undefined) },
    { says: "Straighten up again, then switch sides after your set.", source: SL_SIDE_BEND },
  ],
};

// Windmill: the kettlebell stays straight overhead while the body folds sideways under it.
const windmillAt = (k: number): Pose => {
  const p: Pose = {
    torso: 14 * k,
    roll: -42 * k,
    bend: -30 * k,
    wring: 22 * k,
    head: 0,
    hip: [9 * k, 87 - 5 * k, -5 * k],
    legs: { ankle: [24, BODY.ankle, 0], pole: [0.1, 0, 1], toeOut: -25 },
    legsR: { ankle: [24, BODY.ankle, 0], pole: [0.3, 0, 1], toeOut: 40 },
    arms: ARMS_LATER,
  };
  const s = skeleton(p);
  const foot = s.legs[1]!;
  const hip = foot.root;
  // The free hand slides down in front of the leg, then the inside of it.
  const along = lerpV(hip, foot.end, 0.5 + 0.25 * k);
  const down = add(along, [7 + 6 * k, 0, 23 - 1.5 * k + 6 * Math.sin(Math.PI * k)]);
  return { ...p, arms: reachWorld(p, 0, [0.02, 1, 0], 61.1, [1, 0, -0.4]), armsR: { hand: mirrorX(intoTorso(p, down)), pole: [1, -0.2, -0.6] } };
};
const kettlebellWindmill: Demo = {
  ...fromKeys([0, 0.2, 0.4, 0.6, 0.8, 1].map(windmillAt)),
  prop: "kettlebell-rack",
  palm: [
    [-0.4, 0, 1],
    [-0.4, 0, 1],
  ],
  palmR: [0, 0, -1],
  cues: [
    { says: "Stand with your feet slightly wider than your shoulders, turned a little away from the kettlebell.", source: SL_WINDMILL, check: (s) => (s.legs[0]!.end[0] - s.legs[1]!.end[0] < 36 ? "feet too close" : undefined) },
    {
      says: "Hold the kettlebell straight overhead with your elbow locked, and watch it the whole time.",
      source: SL_WINDMILL,
      check: (s) => straightArms(s) ?? (deg(sub(s.arms[0]!.tip, s.arms[0]!.root), [0, 1, 0]) > 8 ? "arm not upright" : undefined),
    },
    {
      says: "Push your hip out under the weight and bend to the other side, your free hand sliding down the inside of that leg.",
      source: SL_WINDMILL,
      check: (s, t) => (t === 1 && s.arms[1]!.tip[1] > s.legs[1]!.mid[1] ? "free hand above the knee" : undefined),
    },
    { says: "Come back up the same way, the kettlebell still overhead.", source: SL_WINDMILL },
  ],
};

// Landmine rotation: straight arms swing the bar's end from one hip, over the top, to the other.
const LANDMINE_AHEAD = 200;
/** The left half of the arc: where a 200 cm bar's end is on straight arms, evenly spaced from the top. */
const LANDMINE_ARC: V[] = (() => {
  const shoulders = 87 + SHOULDER[1];
  const path = Array.from({ length: 120 }, (_, i): V => {
    const y = shoulders + 11 - (55 * i) / 119;
    const at = (x: number): V => [x, y, LANDMINE_AHEAD - Math.sqrt(200 ** 2 - x * x - (y - 3) ** 2)];
    let [lo, hi] = [0, 60];
    for (let n = 0; n < 30; n++) {
      const x = (lo + hi) / 2;
      if (len(sub(at(x), [0, shoulders, 0])) > 59.3) hi = x;
      else lo = x;
    }
    return at(i ? lo : 0);
  });
  const far = path.map((_, i) => path.slice(0, i).reduce((d, v, j) => d + len(sub(path[j + 1]!, v)), 0));
  return [0, 1, 2, 3, 4].map((n) => path[far.findIndex((d) => d >= (far.at(-1)! * n) / 4 - 1e-9)]!);
})();
/** Quarter n of the arc: 4 is beside the left hip, 0 the top, -4 beside the right. The chest turns to
 * face the hands, or one arm would have to reach further than the other. */
const landmineAt = (n: number): Pose => {
  const side = Math.sign(n);
  const [x, y, z] = LANDMINE_ARC[Math.abs(n)]!;
  const turn = (side * Math.atan2(x, z) * 180) / Math.PI;
  const p: Pose = { torso: 0, twist: 0.35 * turn, wring: 0.65 * turn, head: 0, hip: [0, 87, 0], legs: { ankle: [27, BODY.ankle, 0], pole: [0.25, 0, 1] }, arms: NO_ARMS };
  return bothHands(p, intoTorso(p, [side * x, y, z]));
};
const landmine180: Demo = {
  ...fromKeys([0, 1, 2, 3, 4, 3, 2, 1, 0, -1, -2, -3, -4, -3, -2, -1, 0].map(landmineAt)),
  cycle: true,
  prop: "none",
  gear: [{ kind: "landmine", at: nearHips(landmineAt(0), 3, LANDMINE_AHEAD), grip: "end" }],
  palm: [0, 60, 0, -60, 0].map((a) => facingTurned(a, a).palm[0]!) as [V, V, V, V, V],
  palmR: [0, 60, 0, -60, 0].map((a) => facingTurned(a, a).palmR[0]!) as [V, V, V, V, V],
  cues: [
    { says: "Stand with your feet slightly wider than your shoulders, holding the end of the bar in both hands.", source: SL_LANDMINE_ROTATION, check: (s) => (s.legs[0]!.end[0] - s.legs[1]!.end[0] < 40 ? "feet too close" : undefined) },
    { says: "Keep your arms straight throughout.", source: SL_LANDMINE_ROTATION, check: (s) => (elbowBend(s) > 40 ? `elbow bent ${f1(elbowBend(s))}°` : undefined) },
    {
      says: "Turn to lower the bar toward the outside of one hip.",
      source: SL_LANDMINE_ROTATION,
      check: (s, t) => (t === 0.3 && (barAt(s)[0] < s.hip[0] + 22 || barAt(s)[1] > s.hip[1] + 15) ? "bar not beside the hip" : undefined),
    },
    {
      says: "Swing it up in an arc and down to the other hip, with control.",
      source: SL_LANDMINE_ROTATION,
      check: (s, t) => (t === 0.7 && barAt(s)[0] > s.hip[0] - 22 ? "bar not across" : undefined),
    },
  ],
};

// --- Shoulders: imported presses ---------------------------------------------------------------------

const SL_SEATED_OHP = "StrengthLog, Seated Barbell Overhead Press: https://www.strengthlog.com/seated-barbell-overhead-press/";
const SL_DB_PRESS = "StrengthLog, Dumbbell Shoulder Press: https://www.strengthlog.com/dumbbell-shoulder-press/";
const PUREGYM_PRESS = "PureGym, Shoulder Press: https://www.puregym.com/exercises/arms-and-shoulders/shoulder-press/";
const COACH_NEUTRAL_PRESS = "Coach, Neutral-Grip Shoulder Press: https://coachweb.com/exercises/shoulder-exercises/3190/1-neutral-grip-shoulder-press";
const SWEAT_ONE_ARM_PRESS = "Sweat, Single-Arm Dumbbell Shoulder Press: https://sweat.com/exercises/single-arm-dumbbell-shoulder-press";
const SL_KB_PRESSES = "StrengthLog, Kettlebell Press: https://www.strengthlog.com/kettlebell-press/";
const SL_KB_PUSH_PRESS = "StrengthLog, Kettlebell Push Press: https://www.strengthlog.com/kettlebell-push-press/";
const SL_LANDMINE_PRESS = "StrengthLog, Landmine Press: https://www.strengthlog.com/landmine-press/";
const FV_CABLE_PRESS = "Fitness Volt, Cable Shoulder Press: https://fitnessvolt.com/cable-shoulder-press/";
const SWEAT_BAND_PRESS = "Sweat, Resistance Band Shoulder Press: https://sweat.com/exercises/resistance-band-shoulder-press";
const SL_SMITH_SHOULDER = "StrengthLog, Seated Smith Machine Shoulder Press: https://www.strengthlog.com/seated-smith-machine-shoulder-press/";

/** Standing to press, feet shoulder width apart. */
const PRESS_STAND = { torso: 0, head: 0, hip: [0, 90.6, 4] as V, legs: { ankle: [17, BODY.ankle, 0], pole: [0.15, 0, 1], toeOut: 10 } as LegPlant };
/** A hand resting on the hip on its own side, elbow out. */
const ON_HIP: ArmPlace = { hand: [17.5, 7, 3], pole: [1, -0.1, -0.5] };
const ON_HIP_PALM: V = [-0.8, -0.6, 0];

const atShoulders =
  (low = 36, high = 60) =>
  (s: Skeleton, t: number) => {
    if (t !== 0) return undefined;
    const h = handAlong(s);
    return h.up < low || h.up > high ? `hands ${f1(h.up)} up the torso` : undefined;
  };
const straightOverhead = (s: Skeleton, t: number) => {
  if (t !== 1) return undefined;
  return s.arms[0]!.tip[1] < s.head[1] ? "hands below the top of the head" : straightArms(s);
};

const UPRIGHT_SEAT = { ...SEATED, torso: -8 };
const seatedMilitaryStart: Pose = { ...UPRIGHT_SEAT, arms: { hand: [25, 45, 13], pole: [0.4, -1, 0.7] } };
const seatedBarbellPress: Demo = {
  start: seatedMilitaryStart,
  end: { ...UPRIGHT_SEAT, arms: overShoulder(-6, 25, [0.8, -0.3, 0.2]) },
  prop: "barbell",
  gear: [seat(seatedMilitaryStart), ...backPad(seatedMilitaryStart, 0.1, 0.85)],
  palm: [
    [0, 0.6, 1],
    [0, 0, 1],
  ],
  cues: [
    { says: "Sit on a bench with the backrest raised.", source: SL_SEATED_OHP },
    {
      says: "Hold the bar at your shoulders with an overhand grip, hands just outside them.",
      source: SL_SEATED_OHP,
      check: (s, t) => (gripHalf(s) < BODY.shoulderSpan + 2 || gripHalf(s) > 34 ? `hands ${f1(gripHalf(s))} from the middle` : atShoulders(38, 52)(s, t)),
    },
    { says: "Press it up until your arms are straight.", source: SL_SEATED_OHP, check: straightOverhead },
    { says: "Lower it back to your shoulders with control.", source: SL_SEATED_OHP },
  ],
};

const DB_LOW: ArmPlace = { hand: [35, 50, 7], pole: [1, -0.7, 0.2] };
const DB_HIGH = overShoulder(0, 21, [1, -0.3, 0]);
const standingDumbbellPress: Demo = {
  start: { ...PRESS_STAND, arms: DB_LOW },
  end: { ...PRESS_STAND, arms: DB_HIGH },
  prop: "dumbbells",
  palm: [
    [0, 0, 1],
    [0, 0, 1],
  ],
  cues: [
    { says: "Stand with your knees slightly bent and the dumbbells at your shoulders, palms facing forward.", source: PUREGYM_PRESS, check: atShoulders(42, 58) },
    { says: "Press them up until your arms are straight.", source: SL_DB_PRESS, check: straightOverhead },
    { says: "Keep your wrists straight, in line with your forearms.", source: PUREGYM_PRESS },
    { says: "Lower them back to your shoulders with control.", source: SL_DB_PRESS },
  ],
};

const alternatingAt = (l: ArmPlace, r: ArmPlace): Pose => ({ ...PRESS_STAND, arms: l, armsR: r });
/** Overhead, a touch short of dead straight, so a loop without a hold doesn't snap the elbow. */
const nearlyLocked = (a: ArmPlace): ArmPlace => ({ ...a, hand: add(a.hand, [0, -0.25, 0]) });
/** The arm's way up and back down, evenly turned but slowing into the lockout. */
const PRESS_TURNS = evenArms(PRESS_STAND as Pose, DB_LOW, nearlyLocked(DB_HIGH), 16).map((p) => p.arms as ArmPlace);
const PRESS_UP = [0, 2, 4, 6, 8, 10, 12, 14, 15, 16].map((i) => PRESS_TURNS[i]!);
const PRESS_DOWN = PRESS_UP.slice(0, -1).reverse();
const alternatingDumbbellPress: Demo = {
  ...fromKeys([...PRESS_UP, ...PRESS_DOWN].map((a) => alternatingAt(a, DB_LOW)).concat([...PRESS_UP.slice(1), ...PRESS_DOWN].map((a) => alternatingAt(DB_LOW, a)))),
  cycle: true,
  prop: "dumbbells",
  palm: [
    [0, 0, 1],
    [0, 0, 1],
  ],
  cues: [
    { says: "Stand with both dumbbells at your shoulders, palms facing forward.", source: SL_DB_PRESS, check: atShoulders(42, 58) },
    {
      says: "Press one up until that arm is straight, the other staying at your shoulder.",
      source: SL_DB_PRESS,
      check: (s, t) => {
        if (t !== 0.3 && t !== 0.7) return undefined;
        const [up, low] = t === 0.3 ? s.arms : [s.arms[1]!, s.arms[0]!];
        return up!.tip[1] < low!.tip[1] + 25 ? "not one arm at a time" : undefined;
      },
    },
    { says: "Lower it, then press the other.", source: SL_DB_PRESS },
  ],
};

const palmsInPress: Demo = {
  start: { ...PRESS_STAND, arms: { hand: [24, 47, 14], pole: [0.6, -1, 0.3] } },
  end: { ...PRESS_STAND, arms: overShoulder(0, 20, [0.8, -0.2, 0.4]) },
  prop: "dumbbells",
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Stand tall with the dumbbells at your shoulders, palms facing each other.", source: COACH_NEUTRAL_PRESS, check: atShoulders(38, 56) },
    { says: "Press them straight up until your arms are straight, palms still facing in.", source: COACH_NEUTRAL_PRESS, check: straightOverhead },
    { says: "Lower them slowly back to the start.", source: COACH_NEUTRAL_PRESS },
  ],
};

const oneArmShoulderPress: Demo = {
  start: { ...PRESS_STAND, arms: DB_LOW, armsR: ON_HIP },
  end: { ...PRESS_STAND, arms: DB_HIGH, armsR: ON_HIP },
  prop: "dumbbell",
  oneSide: true,
  palmR: ON_HIP_PALM,
  palm: [
    [0, 0, 1],
    [0, 0, 1],
  ],
  cues: [
    { says: "Stand with one dumbbell at your shoulder, palm facing forward, and your other hand on your hip.", source: SWEAT_ONE_ARM_PRESS, check: atShoulders(42, 58) },
    { says: "Press it up until your arm is straight, in line with your ear.", source: SWEAT_ONE_ARM_PRESS, check: straightOverhead },
    { says: "Lower it to your shoulder with control. Finish your reps, then switch arms.", source: SWEAT_ONE_ARM_PRESS },
  ],
};

const KB_RACK_LOW: ArmPlace = { hand: [12, 42, 15], pole: [0.4, -1, 0.3] };
const KB_HIGH = overShoulder(0, 20, [0.8, -0.2, 0.2]);
const twoKettlebellPress: Demo = {
  start: { torso: 0, head: 0, hip: KB_HIP, arms: KB_RACK_LOW, legs: KB_FEET },
  via: [{ torso: 0, head: 0, hip: KB_HIP, arms: { hand: [26, 66, 10], pole: [0.8, -0.8, 0.3] }, legs: KB_FEET }],
  end: { torso: 0, head: 0, hip: KB_HIP, arms: KB_HIGH, legs: KB_FEET },
  prop: "kettlebell-racks",
  palm: [
    [-1, 0, 0],
    [-0.5, 0, 1],
  ],
  cues: [
    { says: "Stand with your feet slightly wider than shoulder width, a kettlebell racked at each shoulder.", source: SL_KB_PRESSES, check: atShoulders(34, 50) },
    { says: "Press them up until your arms are straight, your upper arms next to your ears.", source: SL_KB_PRESSES, check: straightOverhead },
    { says: "Lower them back to your shoulders with control.", source: SL_KB_PRESSES },
  ],
};

const KB_UP = evenArms({ torso: 0, head: 0, hip: KB_HIP, arms: KB_RACK_LOW, legs: KB_FEET }, KB_RACK_LOW, { ...KB_HIGH, hand: add(KB_HIGH.hand, [0, -0.16, 0]) }, 12).map((p) => p.arms as ArmPlace);
/** Standing `hipY` tall, the kettlebell k twelfths of the way from the rack to overhead. */
const pushPressAt = (hipY: number, k: number): Pose => ({ torso: 0, head: 0, hip: [0, hipY, 5 - (90.4 - hipY) * 0.4], arms: { hand: lerpV(KB_UP[Math.floor(k)]!.hand, KB_UP[Math.ceil(k)]!.hand, k % 1), pole: lerpV(KB_UP[Math.floor(k)]!.pole, KB_UP[Math.ceil(k)]!.pole, k % 1) }, armsR: HANG_AT_SIDES, legs: { ankle: [17, BODY.ankle, 0], pole: [0.2, 0, 1] } });
const kettlebellPushPress: Demo = {
  // Dip, drive and press, then straight back down.
  ...fromKeys([
    ...[90.4, 86.5, 81.5].map((y) => pushPressAt(y, 0)),
    pushPressAt(82, 1.5),
    pushPressAt(86, 4),
    pushPressAt(89.5, 6.5),
    ...[8.9, 11, 12, 11, 9.3, 7.5, 5.7, 4, 2.3, 0.8, 0].map((k) => pushPressAt(90.4, k)),
  ]),
  cycle: true,
  prop: "kettlebell-rack",
  oneSide: true,
  palmR: [-1, 0, 0],
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
    [-0.5, 0, 1],
    [-0.8, 0, 0.4],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Stand with your feet shoulder width apart and the kettlebell racked at your shoulder.", source: SL_KB_PUSH_PRESS, check: atShoulders(34, 50) },
    { says: "Dip by bending your knees, your chest upright.", source: SL_KB_PUSH_PRESS, check: (s, t) => (t === 0.2 && kneeBend(s) < 35 ? "no dip" : undefined) },
    { says: "Drive up through your legs and press until your arm is straight.", source: SL_KB_PUSH_PRESS, check: (s, t) => (t !== 0.5 ? undefined : kneeBend(s) > 15 ? "knees bent at the top" : straightOverhead(s, 1)) },
    { says: "Lower it back to your shoulder.", source: SL_KB_PUSH_PRESS },
  ],
};

// Landmine press: the bar's end in both hands, from the chest up and forward.
const landminePressAt = (torso: number, at: V): Pose => bothHands({ torso, head: 0, hip: [0, 89.5, -torso * 0.4], legs: PRESS_STAND.legs, arms: NO_ARMS }, at);
const landminePress: Demo = {
  start: landminePressAt(8, [0, 39, 22]),
  end: landminePressAt(12, meetAt([0, 0.62, 0.8], 62.1)),
  prop: "none",
  gear: [{ kind: "landmine", at: nearHips(landminePressAt(8, [0, 39, 22]), 3, 165), grip: "end" }],
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Stand with your feet about shoulder width apart, holding the end of the bar at your chest in both hands.", source: SL_LANDMINE_PRESS, check: (s, t) => (t === 0 && (handAlong(s).out > 28 || handAlong(s).up < 32) ? "bar not at the chest" : undefined) },
    { says: "Press it up and away from you until your arms are straight.", source: SL_LANDMINE_PRESS, check: (s, t) => (t === 1 ? straightArms(s) : undefined) },
    { says: "Lower it slowly back to your chest.", source: SL_LANDMINE_PRESS },
  ],
};

// Cable press: a pulley low down behind each side.
const CABLE_PRESS_STAND = { ...PRESS_STAND, torso: 5, hip: [0, 90.4, 2] as V };
const cableShoulderPress: Demo = {
  start: { ...CABLE_PRESS_STAND, arms: { hand: [34, 49, 9], pole: [1, -0.8, 0.7] } },
  end: { ...CABLE_PRESS_STAND, arms: overShoulder(5, 21, [1, -0.3, 0]) },
  prop: "none",
  gear: ([1, -1] as const).map((side): Gear => ({ kind: "cable", pulley: nearHips({ ...CABLE_PRESS_STAND, arms: NO_ARMS }, 16, -55, side * 60), grip: side === 1 ? "left" : "right" })),
  palm: [
    [0, 0, 1],
    [0, 0, 1],
  ],
  cues: [
    { says: "Set two handles low, face away from the machine, and stand close to it.", source: FV_CABLE_PRESS },
    { says: "Hold the handles at shoulder height, leaning forward slightly.", source: FV_CABLE_PRESS, check: atShoulders(42, 58) },
    { says: "Press them overhead, stopping just short of locking your elbows.", source: FV_CABLE_PRESS, check: (s, t) => (t === 1 && s.arms[0]!.tip[1] < s.head[1] ? "hands below the top of the head" : undefined) },
    { says: "Lower them back to shoulder height with control.", source: FV_CABLE_PRESS },
  ],
};

// The band comes up in front of the arms, from under the balls of the feet.
const bandShoulderPress: Demo = {
  start: { ...PRESS_STAND, arms: { ...DB_LOW, hand: [34, 49, 11] } },
  end: { ...PRESS_STAND, arms: { ...DB_HIGH, hand: add(DB_HIGH.hand, [2, -0.9, 9]) } },
  prop: "none",
  gear: ([1, -1] as const).map((side): Gear => ({ kind: "band", at: side === 1 ? [9, 1, 9] : [-43, 1, 9], hand: side === 1 ? "left" : "right" })),
  palm: [
    [0, 0, 1],
    [0, 0, 1],
  ],
  cues: [
    { says: "Stand on the band with your feet a little wider than your shoulders, and hold it at shoulder height, palms facing forward.", source: SWEAT_BAND_PRESS, check: atShoulders(42, 58) },
    { says: "Press up until your arms are straight overhead.", source: SWEAT_BAND_PRESS, check: straightOverhead },
    { says: "Don't shrug: keep your shoulder blades down and back.", source: SWEAT_BAND_PRESS },
    { says: "Lower with control.", source: SWEAT_BAND_PRESS },
  ],
};

/** Poses that push a bar straight up from where p holds it, until the arms reach `reach`. */
function onRails(p: Pose, x: number, reach: number, steps = 4): Pose[] {
  const s = skeleton(p);
  const from = s.arms[0]!.tip;
  const sh = s.arms[0]!.root;
  const top = sh[1] + Math.sqrt(reach ** 2 - (from[2] - sh[2]) ** 2 - (x - sh[0]) ** 2);
  return Array.from({ length: steps + 1 }, (_, i): Pose => {
    const k = i / steps;
    return { ...p, arms: { hand: intoTorso(p, [x, from[1] + (top - from[1]) * k, from[2]]), pole: lerpV((p.arms as ArmPlace).pole, [0.9, -0.4, 0.3], k) } };
  });
}
const smithShoulderStart: Pose = { ...UPRIGHT_SEAT, arms: { hand: [28, 45, 15], pole: [0.6, -1, 0.5] } };
/** Where the bar is overhead: straight above its place at the chest, on rails. */
const smithShoulderPress: Demo = {
  ...fromKeys(onRails(smithShoulderStart, 28, 61.1)),
  prop: "barbell",
  gear: [seat(smithShoulderStart), ...backPad(smithShoulderStart, 0.1, 0.85), { kind: "smith" }],
  palm: [
    [0, 0.6, 1],
    [0, 0, 1],
  ],
  cues: [
    { says: "Sit with the bar in front of you, level with the top of your chest, hands a little wider than your shoulders.", source: SL_SMITH_SHOULDER, check: atShoulders(38, 52) },
    { says: "Press the bar up until your arms are straight.", source: SL_SMITH_SHOULDER, check: straightOverhead },
    { says: "Lower it to the top of your chest with control.", source: SL_SMITH_SHOULDER },
  ],
};

// --- Shoulders: imported raises, rear delts and rotations --------------------------------------------

const SL_LATERAL_RAISE = "StrengthLog, Dumbbell Lateral Raise: https://www.strengthlog.com/dumbbell-lateral-raise/";
const LIFE_ONE_ARM_RAISE = "Experience Life, Break It Down: The Lateral Raise: https://experiencelife.lifetime.life/article/break-it-down-the-lateral-raise/";
const PREHAB_SCAPTION = "The Prehab Guys, Scaption Raise: https://theprehabguys.com/vimeo-video/scaption-raise-dumbbell/";
const PHYSITRACK_SCAPTION = "Physitrack, Scaption with Dumbbell: https://us.physitrack.com/home-exercise-video/scaption-with-dumbbell";
const SL_PLATE_RAISE = "StrengthLog, Plate Front Raise: https://www.strengthlog.com/plate-front-raise/";
const SL_CABLE_FRONT_RAISE = "StrengthLog, Cable Front Raise: https://www.strengthlog.com/cable-front-raise/";
const SL_BAND_LATERAL = "StrengthLog, Resistance Band Lateral Raise: https://www.strengthlog.com/resistance-band-lateral-raise/";
const DMOOSE_REAR_CABLE = "DMoose, Single Arm Reverse Cable Fly: https://www.dmoose.com/blogs/shoulders/single-arm-reverse-cable-fly";
const SWEAT_SEATED_REAR = "Sweat, Seated Bent-Over Rear Delt Raise: https://sweat.com/exercises/seated-bent-over-rear-delt-raise";
const FV_LYING_REAR = "Fitness Volt, Dumbbell Lying Rear Lateral Raise: https://fitnessvolt.com/dumbbell-lying-rear-lateral-raise/";
const SL_REVERSE_CABLE = "StrengthLog, Reverse Cable Fly: https://www.strengthlog.com/reverse-cable-fly/";
const SL_REAR_ROW = "StrengthLog, Barbell Rear Delt Row: https://www.strengthlog.com/barbell-rear-delt-row/";
const SL_PULL_APART = "StrengthLog, Band Pull-Apart: https://www.strengthlog.com/band-pull-apart/";
const UMASS_SIDE_ROTATION = "UMass Memorial Health, External Rotation, Side-Lying: https://www.ummhealth.org/health-library/external-rotation-shoulder-side-lying-strength";
const SL_CABLE_EXTERNAL = "StrengthLog, Cable External Shoulder Rotation: https://www.strengthlog.com/cable-external-shoulder-rotation/";
const SL_INTERNAL = "StrengthLog, Internal Shoulder Rotation: https://www.strengthlog.com/internal-shoulder-rotations/";
const SL_BAND_EXTERNAL = "StrengthLog, Band External Shoulder Rotation: https://www.strengthlog.com/band-external-shoulder-rotation/";
const SL_HALO = "StrengthLog, Kettlebell Halo: https://www.strengthlog.com/kettlebell-halo/";

const shoulderHeight = (s: Skeleton, t: number) => {
  if (t !== 1) return undefined;
  const a = s.arms[0]!;
  const w = a.end[1] - a.root[1];
  return Math.abs(w) > 9 ? `wrist ${f1(w)} from shoulder height at the top` : undefined;
};
const RAISE_LOW: ArmAngles = { abd: 14, flex: 4, turn: 0, elbow: 12 };
const RAISE_HIGH: ArmAngles = { abd: 80, flex: 14, turn: -70, elbow: 16 };
const RAISE_PALM: Demo["palm"] = [
  [-1, 0, 0],
  [0, -1, 0],
];

const seatedRaise: Pose = { ...SEATED, torso: 3, arms: RAISE_LOW };
const seatedLateralRaise: Demo = {
  start: seatedRaise,
  end: { ...seatedRaise, arms: RAISE_HIGH },
  prop: "dumbbells",
  gear: [seat(seatedRaise)],
  palm: RAISE_PALM,
  cues: [
    { says: "Sit on the end of a bench, a dumbbell hanging at each side.", source: SL_LATERAL_RAISE },
    { says: "Keep your elbows slightly bent.", source: SL_LATERAL_RAISE, check: softElbows(5, 30) },
    { says: "Raise your arms out to the sides until your upper arms are horizontal.", source: SL_LATERAL_RAISE, check: shoulderHeight },
    { says: "Lower them with control, without swinging.", source: SL_LATERAL_RAISE },
  ],
};

const oneArmLateralRaise: Demo = {
  start: { torso: 4, head: -4, arms: RAISE_LOW, armsR: HANG_AT_SIDES, legs: STAND },
  end: { torso: 4, head: -4, arms: RAISE_HIGH, armsR: HANG_AT_SIDES, legs: STAND },
  prop: "dumbbell",
  oneSide: true,
  viewFrom: "left",
  palmR: [-1, 0, 0],
  palm: RAISE_PALM,
  cues: [
    { says: "Stand with your feet about hip width apart, a light dumbbell at your side, palm facing in.", source: LIFE_ONE_ARM_RAISE },
    { says: "Keep a slight bend in your elbow.", source: LIFE_ONE_ARM_RAISE, check: softElbows(5, 30) },
    { says: "Raise it out to the side until your arm is level, no higher.", source: LIFE_ONE_ARM_RAISE, check: shoulderHeight },
    { says: "Lower it slowly, then switch arms after your reps.", source: LIFE_ONE_ARM_RAISE },
  ],
};

const SCAPTION = 40; // degrees forward of straight out to the side
const scaptionOut = Math.sin((SCAPTION * Math.PI) / 180);
const scaptionBase: Pose = { torso: 0, head: 0, arms: ARMS_LATER, legs: { flex: 0, abd: 6, knee: 3, ankle: 0 } };
const dumbbellScaption: Demo = {
  ...fromKeys(sweep(scaptionBase, [0.16, -1, 0.1], [Math.cos((SCAPTION * Math.PI) / 180), 0, scaptionOut], 60.9, [-0.3, -1, -0.6])),
  prop: "dumbbells",
  palm: [
    [-1, 0, 0.1],
    [-scaptionOut, 0, Math.cos((SCAPTION * Math.PI) / 180)],
  ],
  cues: [
    { says: "Stand with your feet shoulder width apart and your shoulder blades back and down.", source: PHYSITRACK_SCAPTION },
    { says: "Hold a light dumbbell in each hand, thumbs forward.", source: PREHAB_SCAPTION },
    {
      says: "Raise your arms to shoulder height, on a line between straight out to the side and straight ahead.",
      source: PREHAB_SCAPTION,
      check: (s, t) => {
        if (t !== 1) return undefined;
        const d = sub(s.arms[0]!.tip, s.arms[0]!.root);
        const ahead = (Math.atan2(d[2], d[0]) * 180) / Math.PI;
        return ahead < 25 || ahead > 50 ? `arms ${f1(ahead)}° forward of the side` : shoulderHeight(s, t);
      },
    },
    { says: "Don't shrug. Lower slowly.", source: PREHAB_SCAPTION },
  ],
};

const plateBase: Pose = { torso: 0, head: 0, arms: ARMS_LATER, legs: CURL_LEGS };
const plateFrontRaise: Demo = {
  ...fromKeys(sweep(plateBase, [0, -1, 0.36], [0, 0.06, 1], 60, [1, -0.4, -0.6])),
  prop: "plate",
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Stand holding a plate in front of your thighs with both hands.", source: SL_PLATE_RAISE },
    { says: "Keep your arms nearly straight.", source: SL_PLATE_RAISE, check: softElbows(0, 30) },
    { says: "Lift the plate in front of you to shoulder height, without swinging.", source: SL_PLATE_RAISE, check: shoulderHeight },
    { says: "Lower it with control.", source: SL_PLATE_RAISE },
  ],
};

const cableFrontBase: Pose = { torso: 0, head: 0, arms: ARMS_LATER, armsR: HANG_AT_SIDES, legs: CURL_LEGS };
const cableFrontRaise: Demo = {
  ...fromKeys(sweep(cableFrontBase, [0.12, -1, 0.2], [0.05, 0.04, 1], 60.2, [1, 0, -0.5])),
  prop: "none",
  oneSide: true,
  viewFrom: "left",
  palmR: [-1, 0, 0],
  gear: [{ kind: "cable", pulley: nearHips(cableFrontBase, 14, -62, 30), grip: "left" }],
  palm: [
    [-0.3, 0, -1],
    [0, -1, 0],
  ],
  cues: [
    { says: "Hold a handle from a low pulley and stand with your back to the machine.", source: SL_CABLE_FRONT_RAISE },
    { says: "Keep your palm down and a slight bend in your elbow.", source: SL_CABLE_FRONT_RAISE, check: softElbows(3, 30) },
    { says: "Lift your arm forward to shoulder height.", source: SL_CABLE_FRONT_RAISE, check: shoulderHeight },
    { says: "Lower it with control, then switch arms after your reps.", source: SL_CABLE_FRONT_RAISE },
  ],
};

const bandPost = (p: Pose, ahead: number, x: number, height: number): Gear => ({ kind: "block", at: nearHips(p, height / 2, ahead, x), size: [5, height, 5] });
const bandLateralRaise: Demo = {
  ...fromKeys(sweep(CABLE_LATERAL_BASE, [-0.2, -1, 0.85], [1, 0.02, 0.15], 59.5, [0, 0.4, -1])),
  prop: "none",
  oneSide: true,
  viewFrom: "left",
  palmR: [-1, 0, 0],
  gear: [{ kind: "band", at: nearHips(CABLE_LATERAL_BASE, 12, 16, -62), hand: "left" }, bandPost(CABLE_LATERAL_BASE, 16, -65, 60)],
  palm: [
    [-0.6, 0, 0.6],
    [0, -1, 0],
  ],
  cues: [
    { says: "Fix the band low down and stand side-on to it, holding it in the hand further away.", source: SL_BAND_LATERAL },
    {
      says: "Lift your arm out to the side until your upper arm is horizontal.",
      source: SL_BAND_LATERAL,
      check: shoulderHeight,
    },
    { says: "Lower it with control, then switch arms after your reps.", source: SL_BAND_LATERAL },
  ],
};

// Bent over, side-on to a low pulley: the cable runs under the chest to the far hand.
const CABLE_REAR_LEAN = 52;
const cableRearDown = inTorso([0, -1, 0], CABLE_REAR_LEAN);
const cableRearBase: Pose = { torso: CABLE_REAR_LEAN, head: -30, hip: [0, 88, -12], legs: ROW_LEGS, arms: ARMS_LATER };
const bentCableRaise: Demo = (() => {
  const s = skeleton({ ...cableRearBase, arms: NO_ARMS });
  const thigh = s.legs[1]!;
  const on = toTorso(cableRearBase, add(lerpV(thigh.root, thigh.mid, 0.82), [0, 5, 1]));
  const base: Pose = { ...cableRearBase, armsR: { hand: [-on[0], on[1] - 1.5, on[2] - 0.5], pole: [0.8, 0, -0.6] } };
  return {
    ...fromKeys(sweep(base, add(cableRearDown, [-0.45, 0, 0]), add([1, 0, 0], mul(cableRearDown, 0.05)), FLY_REACH, add(mul(cableRearDown, -0.7), [0.4, 0, 0]))),
    prop: "none",
    oneSide: true,
    viewFrom: "left",
    gear: [{ kind: "cable", pulley: nearHips(base, 14, 36, -85), grip: "left", stack: [-1, 0, 0] }],
    palm: [
      [-0.8, 0, -0.6],
      [0, -1, 0],
    ],
    palmR: [0, -0.6, -1],
    cues: [
      { says: "Lean your torso forward about 45°, holding the handle from a low pulley across your body.", source: DMOOSE_REAR_CABLE, check: leaning(40, 60) },
      { says: "Raise your arm out until it's level with the floor.", source: DMOOSE_REAR_CABLE, check: shoulderHeight },
      { says: "Keep your body still, so only your shoulder moves, and use a light weight.", source: DMOOSE_REAR_CABLE },
      { says: "Lower it with control, then do the other arm.", source: DMOOSE_REAR_CABLE },
    ],
  } satisfies Demo;
})();

const SEATED_LEAN = 62;
const seatedDown = inTorso([0, -1, 0], SEATED_LEAN);
const seatedRearBase: Pose = { torso: SEATED_LEAN, head: -20, hip: SEATED.hip, legs: { ankle: [9, BODY.ankle, 0], pole: [0.05, 0, 1] }, arms: ARMS_LATER };
const seatedRearRaise: Demo = {
  ...fromKeys(sweep(seatedRearBase, add(seatedDown, [0.28, 0, 0]), add([1, 0, 0], mul(seatedDown, 0.1)), 52, add(mul(seatedDown, -0.7), [0.6, 0, 0]))),
  prop: "dumbbells",
  gear: [seat(seatedRearBase)],
  palm: [
    [-1, 0, 0],
    [0, -1, 0],
  ],
  cues: [
    { says: "Sit on the end of a bench with your feet together and lean forward from your hips, chest toward your thighs.", source: SWEAT_SEATED_REAR, check: leaning(50, 85) },
    { says: "Let the dumbbells hang by your legs, palms facing in.", source: SWEAT_SEATED_REAR },
    { says: "Raise them out to the sides to shoulder height, elbows slightly bent.", source: SWEAT_SEATED_REAR, check: shoulderHeight },
    { says: "Squeeze your shoulder blades together, then lower slowly.", source: SWEAT_SEATED_REAR },
  ],
};

const lyingRearRaise: Demo = (() => {
  const base = { ...inclineDumbbellRow.start, arms: ARMS_LATER } as Pose;
  const down = inTorso([0, -1, 0], base.torso);
  return {
    ...inclineDumbbellRow,
    ...fromKeys(sweep(base, add(down, [0.02, 0, 0]), add([1, 0, 0], mul(down, 0.08)), FLY_REACH, add(mul(down, -0.7), [0.4, 0, 0]))),
    palm: [
      [-1, 0, 0],
      [0, -1, 0],
    ],
    cues: [
      { says: "Set a bench to a low incline and lie face down with your chest on it, arms hanging.", source: FV_LYING_REAR },
      { says: "Keep your elbows slightly bent and your chest on the bench.", source: FV_LYING_REAR, check: softElbows(8, 40) },
      { says: "Raise your arms out to the sides and squeeze your shoulder blades at the top.", source: FV_LYING_REAR, check: shoulderHeight },
      { says: "Lower them with control. Use light weights and no momentum.", source: FV_LYING_REAR },
    ],
  };
})();

const cableRearBaseUp: Pose = { torso: 0, head: 0, legs: CURL_LEGS, arms: ARMS_LATER };
const cableRearFly: Demo = {
  ...fromKeys(sweep(cableRearBaseUp, [-0.12, 0.06, 1], [1, 0, 0.08], FLY_REACH, [0.3, -0.5, -0.8])),
  prop: "none",
  gear: ([1, -1] as const).map((side): Gear => ({ kind: "cable", pulley: nearHips(cableRearBaseUp, 172, 62, side * -70), grip: side === 1 ? "left" : "right", stack: [0, 0, 1], post: true })),
  palm: [
    [-1, 0, 0],
    [0, 0, 1],
  ],
  cues: [
    { says: "Take the left upper handle in your right hand and the right one in your left, and step back so they cross in front of you.", source: SL_REVERSE_CABLE },
    { says: "Keep a slight bend in your elbows.", source: SL_REVERSE_CABLE, check: softElbows(8, 40) },
    {
      says: "Pull your arms out and back until they're level at your sides.",
      source: SL_REVERSE_CABLE,
      check: (s, t) => (t === 1 && s.arms[0]!.tip[2] - s.arms[0]!.root[2] > 14 ? "arms still in front" : shoulderHeight(s, t)),
    },
    { says: "Return with control.", source: SL_REVERSE_CABLE },
  ],
};

const barbellRearRow: Demo = {
  ...bentRow(68, 38, [40, 40, 21], [1, 0.1, -0.5]),
  prop: "barbell",
  palm: [
    [0, 0, -1],
    [0, -0.3, -1],
  ],
  cues: [
    { says: "Lean forward and hold the bar with a wide overhand grip.", source: SL_REAR_ROW, check: (s, t) => (gripHalf(s) < 30 ? "grip not wide" : (leaning(55, 80)(s) ?? armsHang(s, t))) },
    { says: "Pull the bar high on your chest, your upper arms straight out to the sides.", source: SL_REAR_ROW, check: (s, t) => elbowsOut(65, 105)(s, t) ?? rowedTo(33, 50)(s, t) },
    { says: "Lower it with control.", source: SL_REAR_ROW },
  ],
};

const bandPullApart: Demo = {
  ...fromKeys(sweep(cableRearBaseUp, [0, -0.06, 1], [1, -0.14, 0.27], 61.1, [0.2, -1, -0.4])),
  prop: "none",
  gear: [{ kind: "handBand" }],
  palm: [
    [0, -1, 0],
    [0, -1, 0],
  ],
  cues: [
    { says: "Hold the band in front of you on straight arms.", source: SL_PULL_APART, check: straightArms },
    {
      says: "Pull it apart by moving your straight arms out to the sides, until the band meets your chest.",
      source: SL_PULL_APART,
      check: (s, t) => (t === 1 && gripHalf(s) < 60 ? "arms not out to the sides" : undefined),
    },
    { says: "Return slowly, keeping tension on the band.", source: SL_PULL_APART },
  ],
};

// Rotations: the elbow bent 90° at the side, only the forearm swinging. `turn` in is positive.
const ELBOW_AT_SIDE = (turn: number): ArmAngles => ({ abd: 9, flex: 2, turn, elbow: 90 });
const turnedPalm = (a: number, b: number) => facingTurned(-a, -b).palm;
const elbowStaysIn = (s: Skeleton) => {
  const a = s.arms[0]!;
  const off = deg(sub(a.mid, a.root), mul(s.axes.y, -1));
  if (off > 15) return `upper arm ${f1(off)}° from the side`;
  return Math.abs(elbowBend(s) - 90) > 12 ? `elbow bent ${f1(elbowBend(s))}°` : undefined;
};
const rotationBase = (turn: number): Pose => ({ torso: 0, head: 0, legs: CURL_LEGS, arms: ELBOW_AT_SIDE(turn), armsR: HANG_AT_SIDES });
const [ROTATED_IN, ROTATED_OUT] = [52, -48];
const externalRotation = (from: Gear[], source: string, thing: string): Demo => ({
  start: rotationBase(ROTATED_IN),
  end: rotationBase(ROTATED_OUT),
  prop: "none",
  oneSide: true,
  viewFrom: "left",
  palmR: [-1, 0, 0],
  gear: from,
  palm: turnedPalm(ROTATED_IN, ROTATED_OUT),
  cues: [
    { says: `Fix the ${thing} at elbow height and stand side-on to it, holding it in the hand further away.`, source },
    { says: "Keep your elbow bent to 90° and close to your side.", source, check: elbowStaysIn },
    {
      says: "Rotate your forearm outward, away from your body.",
      source,
      check: (s, t) => (t === 1 && s.arms[0]!.tip[0] < s.arms[0]!.mid[0] + 12 ? "forearm not turned out" : undefined),
    },
    { says: "Return with control, then switch arms after your reps.", source },
  ],
});
const ELBOW_HEIGHT = 108;
const cableExternal = externalRotation([{ kind: "cable", pulley: nearHips(rotationBase(0), ELBOW_HEIGHT, 26, -75), grip: "left", stack: [-1, 0, 0] }], SL_CABLE_EXTERNAL, "handle");
const bandExternal = externalRotation(
  [{ kind: "band", at: nearHips(rotationBase(0), ELBOW_HEIGHT, 26, -70), hand: "left" }, bandPost(rotationBase(0), 26, -73, 135)],
  SL_BAND_EXTERNAL,
  "band",
);
const cableInternal: Demo = {
  start: rotationBase(ROTATED_OUT),
  end: rotationBase(ROTATED_IN),
  prop: "none",
  oneSide: true,
  palmR: [-1, 0, 0],
  gear: [{ kind: "cable", pulley: nearHips(rotationBase(0), ELBOW_HEIGHT, 30, 90), grip: "left", stack: [1, 0, 0] }],
  palm: turnedPalm(ROTATED_OUT, ROTATED_IN),
  cues: [
    { says: "Set the handle at elbow height and stand side-on, holding it in the hand nearest the machine.", source: SL_INTERNAL },
    { says: "Keep your upper arm against your side and your elbow bent to 90°.", source: SL_INTERNAL, check: elbowStaysIn },
    {
      says: "Rotate your forearm inward across your body as far as you can.",
      source: SL_INTERNAL,
      check: (s, t) => (t === 1 && s.arms[0]!.tip[0] > s.arms[0]!.mid[0] - 12 ? "forearm not turned in" : undefined),
    },
    { says: "Return with control, then switch arms after your reps.", source: SL_INTERNAL },
  ],
};

// On the right side, the left elbow on the ribs: the forearm swings up from the belly.
const sideRotationAt = (turn: number): Pose => {
  const p: Pose = { torso: 0, roll: -89, bend: 6, head: 0, hip: [0, 16, 0], legs: { flex: 35, abd: -2, knee: 60, ankle: 15 }, arms: { ...ELBOW_AT_SIDE(turn), abd: 5 } };
  return { ...p, armsR: { hand: mirrorX(intoTorso(p, [-44, 2, 52])), pole: [0, -1, 0] } };
};
const sideLyingRotation: Demo = {
  start: sideRotationAt(38),
  end: sideRotationAt(-18),
  prop: "dumbbell",
  oneSide: true,
  ground: "hips",
  palm: [
    [0, -Math.cos((38 * Math.PI) / 180), -Math.sin((38 * Math.PI) / 180)],
    [0, -Math.cos((18 * Math.PI) / 180), Math.sin((18 * Math.PI) / 180)],
  ],
  palmR: [0, -1, 0],
  cues: [
    { says: "Lie on your side, the dumbbell in your top hand and a small rolled towel under that elbow.", source: UMASS_SIDE_ROTATION },
    { says: "Bend your elbow to 90° and let your forearm rest on your stomach.", source: UMASS_SIDE_ROTATION, check: elbowStaysIn },
    {
      says: "Lift the weight in front of you until it's slightly higher than your elbow.",
      source: UMASS_SIDE_ROTATION,
      check: (s, t) => (t === 1 && s.arms[0]!.tip[1] < s.arms[0]!.mid[1] ? "weight below the elbow" : undefined),
    },
    { says: "Don't let your body roll back. Lower it slowly.", source: UMASS_SIDE_ROTATION },
  ],
};

// Halo: from the chest, the hands go up past one ear, round behind the head and down past the
// other. They pass the ears high enough for the far forearm to clear the top of the head.
const haloAt = (a: number): Pose => {
  const [x, z] = [-Math.sin(a), Math.cos(a)];
  const [front, back, side] = [Math.max(0, z) ** 2, Math.max(0, -z) ** 2, x * x];
  const p = bothHands({ torso: 0, head: 0, hip: [0, 90, 0], legs: { ankle: [14, BODY.ankle, 0], pole: [0.1, 0, 1] }, arms: NO_ARMS }, [19 * x, 51 * front + 78 * back + 90 * side, 4 + 19 * z]);
  // Each elbow points down in front, out and forward as the hands cross to the other side, out behind.
  const pole = (own: number): V =>
    add(add(mul([0.6, -0.8, 0.2], front), mul([1, 0.5, 0], back)), mul(own > 0 ? [1, 0, -0.1] : [1, 0.3, 0.6], side));
  return { ...p, arms: { ...(p.arms as ArmPlace), pole: pole(x) }, armsR: { ...(p.armsR as ArmPlace), pole: pole(-x) } };
};
const kettlebellHalo: Demo = {
  ...fromKeys(Array.from({ length: 17 }, (_, i) => haloAt((i * Math.PI) / 8))),
  cycle: true,
  prop: "kettlebell-up",
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Hold a kettlebell upside down by the horns in front of your chest, elbows close to your body.", source: SL_HALO },
    { says: "Circle it slowly around your head, close to it.", source: SL_HALO, check: (s, t) => (t === 0.5 && barAt(s)[2] > s.head[2] ? "not behind the head" : undefined) },
    { says: "Keep your head still and don't let your ribs flare.", source: SL_HALO },
    { says: "Do the same number of circles the other way.", source: SL_HALO },
  ],
};

// --- Arms: imported curls ---------------------------------------------------------------------------

const SL_INCLINE_CURL = "StrengthLog, Incline Dumbbell Curl: https://www.strengthlog.com/incline-dumbbell-curl/";
const MUSCLEEVO_CROSS = "Muscle Evo, Cross Body Hammer Curl: https://muscleevo.net/cross-body-hammer-curl/";
const SL_ZOTTMAN = "StrengthLog, Zottman Curl: https://www.strengthlog.com/zottman-curl/";
const BARBEND_ZOTTMAN = "BarBend, Zottman Curl: https://barbend.com/zottman-curl/";
const SL_PREACHER = "StrengthLog, Barbell Preacher Curl: https://www.strengthlog.com/barbell-preacher-curl/";
const SL_DB_PREACHER = "StrengthLog, Dumbbell Preacher Curl: https://www.strengthlog.com/dumbbell-preacher-curl/";
const SL_SPIDER = "StrengthLog, Spider Curl: https://www.strengthlog.com/spider-curl/";
const SL_REVERSE_CURL = "StrengthLog, Reverse Barbell Curl: https://www.strengthlog.com/reverse-barbell-curl/";
const SL_DRAG = "StrengthLog, Drag Curl: https://www.strengthlog.com/drag-curl/";
const SL_ROPE_CURL = "StrengthLog, Cable Curl with Rope: https://www.strengthlog.com/cable-curl-with-rope/";
const TRAININGFIT_HIGH_CURL = "training.fit, High Cable Curls: https://training.fit/exercise/high-cable-curls/";
const CATALYST_CABLE_CURL = "Catalyst Athletics, Single-Arm Cable Curl: https://catalystathletics.com/exercise/887/Single-Arm-Cable-Curl/";

const CURL_PALM: Demo["palm"] = [
  [0, 0, 1],
  [0, 0.3, -1],
];
/** One forearm's way up and back down again, easing at both ends: elbow angles in degrees. */
const CURL_TURNS = Array.from({ length: 9 }, (_, i) => 13 + 129 * ((1 - Math.cos((Math.PI * i) / 8)) / 2));
const CURL_ROUND = [...CURL_TURNS, ...CURL_TURNS.slice(0, -1).reverse()];
const armCurled = (elbow: number): ArmAngles => ({ abd: 9, flex: 0, turn: 0, elbow });
const bendOf = (s: Skeleton, i: 0 | 1) => deg(sub(s.arms[i]!.mid, s.arms[i]!.root), sub(s.arms[i]!.end, s.arms[i]!.mid));
/** One arm up at a quarter of the loop with the other hanging, then the other way round. */
const takesTurns = (s: Skeleton, t: number) => {
  if (t !== 0.2 && t !== 0.3 && t !== 0.7 && t !== 0.8) return undefined;
  const [up, down] = t < 0.5 ? [0, 1] : [1, 0];
  if (bendOf(s, up as 0 | 1) < 90) return `curled only ${f1(bendOf(s, up as 0 | 1))}°`;
  return bendOf(s, down as 0 | 1) > 25 ? "the other arm not hanging" : undefined;
};
const curlStand = (l: ArmAngles | ArmPlace, r: ArmAngles | ArmPlace): Pose => ({ torso: 0, head: 0, arms: l, armsR: r, legs: CURL_LEGS });
const alternatingCurl: Demo = {
  ...fromKeys([...CURL_ROUND.map((e) => curlStand(armCurled(e), armCurled(13))), ...CURL_ROUND.slice(1).map((e) => curlStand(armCurled(13), armCurled(e)))]),
  cycle: true,
  prop: "dumbbells",
  palm: [
    [0, 0, 1],
    [0, 0.3, -1],
    [0, 0, 1],
    [0, 0, 1],
    [0, 0, 1],
  ],
  palmR: [
    [0, 0, 1],
    [0, 0, 1],
    [0, 0, 1],
    [0, 0.3, -1],
    [0, 0, 1],
  ],
  cues: [
    { says: "Let the dumbbells hang at your sides, palms facing forward.", source: SL_DB_CURL, check: armsStraightAtStart },
    { says: "Curl one dumbbell up toward your shoulder, the other arm still, and lower it under control.", source: SL_DB_CURL, check: takesTurns },
    { says: "Then curl the other one.", source: SL_DB_CURL },
    { says: "Keep your elbows close to your body and don't swing.", source: SL_DB_CURL, check: elbowsAtSides(15) },
  ],
};

const seatedCurlAt = (elbow: number): Pose => ({ ...SEATED, torso: 0, arms: { abd: 19, flex: 0, turn: 0, elbow } });
const seatedDumbbellCurl: Demo = {
  start: seatedCurlAt(13),
  end: seatedCurlAt(142),
  prop: "dumbbells",
  gear: [seat(seatedCurlAt(13))],
  palm: CURL_PALM,
  cues: [
    { says: "Sit on a bench, the dumbbells hanging at your sides, palms facing forward.", source: SL_DB_CURL, check: armsStraightAtStart },
    { says: "Chest up, elbows close to your body.", source: SL_DB_CURL, check: elbowsAtSides(20) },
    { says: "Curl the dumbbells up by bending your elbows, then lower them under control.", source: SL_DB_CURL, check: curledUp },
  ],
};

// Leaning back on an incline bench, the arms hanging straight down behind the body.
const inclineCurlBase: Pose = { ...lying(-42, [0, BODY.ankle + 47, -40]), arms: ARMS_LATER };
const inclineCurlKeys = (() => {
  const sh = skeleton({ ...inclineCurlBase, arms: NO_ARMS }).arms[0]!.root;
  const elbow = add(sh, mul(norm([0.16, -1, -0.05]), BODY.upperArm));
  return swing(inclineCurlBase, elbow, sub(elbow, sh), [0.05, 0.62, 0.75], 6);
})();
const armsHangDown = (s: Skeleton) => {
  const a = deg(sub(s.arms[0]!.mid, s.arms[0]!.root), [0, -1, 0]);
  return a > 14 ? `upper arm ${f1(a)}° from hanging` : undefined;
};
const inclineCurl: Demo = {
  ...fromKeys(inclineCurlKeys),
  prop: "dumbbells",
  gear: [seat(inclineCurlKeys[0]!), ...backPad(inclineCurlKeys[0]!, 0.05, 1.3)],
  palm: CURL_PALM,
  cues: [
    { says: "Sit back on an incline bench and let your arms hang straight down.", source: SL_INCLINE_CURL, check: (s, t) => armsStraightAtStart(s, t) ?? armsHangDown(s) },
    { says: "Curl the dumbbells up by bending your elbows.", source: SL_INCLINE_CURL, check: curledUp },
    { says: "Lower them with control until your arms hang again.", source: SL_INCLINE_CURL },
  ],
};
const inclineHammerCurl: Demo = {
  ...inclineCurl,
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [...inclineCurl.cues, { says: "Keep your palms facing each other the whole way; don't twist your wrists.", source: SL_HAMMER }],
};

// The dumbbell crosses in front of the chest toward the other shoulder, one arm at a time.
const crossKeys = (() => {
  const base = curlStand(NO_ARMS, NO_ARMS);
  const sh = skeleton(base).arms[0]!.root;
  const elbow = add(sh, mul(norm([0.1, -1, 0.12]), BODY.upperArm));
  return swing({ ...base, armsR: undefined }, elbow, sub(elbow, sh), [-0.5, 0.72, 0.62], 8).map((p) => p.arms as ArmPlace);
})();
const CROSS_ROUND = [0, 0.4, 1.4, 3, 4.8, 6.4, 7.5, 8, 7.5, 6.4, 4.8, 3, 1.4, 0.4, 0].map((k) => {
  const [i, f] = [Math.min(7, Math.floor(k)), k - Math.min(7, Math.floor(k))];
  return { hand: lerpV(crossKeys[i]!.hand, crossKeys[i + 1]!.hand, f), pole: lerpV(crossKeys[i]!.pole, crossKeys[i + 1]!.pole, f) };
});
const crossBodyCurl: Demo = {
  ...fromKeys([...CROSS_ROUND.map((a) => curlStand(a, crossKeys[0]!)), ...CROSS_ROUND.slice(1).map((a) => curlStand(crossKeys[0]!, a))]),
  cycle: true,
  prop: "dumbbells",
  palm: [
    [-1, 0, 0],
    [-0.75, 0, -0.65],
    [-1, 0, 0],
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  palmR: [
    [-1, 0, 0],
    [-1, 0, 0],
    [-1, 0, 0],
    [-0.75, 0, -0.65],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Stand with your feet about shoulder width apart, palms facing your body.", source: MUSCLEEVO_CROSS, check: armsStraightAtStart },
    { says: "Slowly curl one dumbbell across your body toward the opposite shoulder.", source: MUSCLEEVO_CROSS, check: takesTurns },
    { says: "Keep your wrist in line, as if hammering a nail.", source: MUSCLEEVO_CROSS },
    { says: "Pause, lower it under control, then do the other arm.", source: MUSCLEEVO_CROSS },
  ],
};

const zottmanCurl: Demo = {
  ...fromKeys(CURL_ROUND.map((e) => curlStand(armCurled(e), armCurled(e)))),
  cycle: true,
  prop: "dumbbells",
  palm: [
    [-1, 0, 0],
    [0, 1, 0.1],
    [-1, 0, 0],
    [0, -1, -0.1],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Stand with your arms straight, a dumbbell at each side.", source: BARBEND_ZOTTMAN, check: armsStraightAtStart },
    { says: "Curl the dumbbells up with your palms up.", source: SL_ZOTTMAN, check: (s, t) => (t === 0.5 ? curledUp(s, 1) : undefined) },
    { says: "At the top, turn your palms down.", source: SL_ZOTTMAN },
    { says: "Lower them slowly with your palms down, then turn them back up for the next rep.", source: SL_ZOTTMAN },
    { says: "Don't let your elbows move back.", source: BARBEND_ZOTTMAN, check: elbowsAtSides(15) },
  ],
};

/** The machine's seat and arm pad without its handles: a preacher bench. */
const preacherBench = preacherCurlMachine.gear!.filter((g) => g.kind !== "lever");
const preacherCues = (source: string, first: string): Cue[] => [
  { says: first, source },
  { says: "Press your upper arms into the pad and keep your body still.", source },
  { says: "Curl the weight up.", source, check: curledUp },
  { says: "Lower it until your arms are straight, or as far as feels comfortable.", source, check: armsStraightAtStart },
];
const preacherCurl: Demo = {
  ...preacherCurlMachine,
  prop: "ez-bar",
  gear: preacherBench,
  cues: [...preacherCues(SL_PREACHER, "Set the pad so its top sits just under your armpits, your feet flat on the floor."), { says: "Keep your wrists straight.", source: SL_PREACHER }],
};
const dumbbellPreacherCurl: Demo = {
  ...preacherCurlMachine,
  prop: "dumbbells",
  gear: preacherBench,
  cues: preacherCues(SL_DB_PREACHER, "Rest your upper arms on a preacher bench."),
};

// Chest on a 45° bench, the upper arms hanging straight down in front of it.
const spiderBase: Pose = { ...chestRow.start, arms: ARMS_LATER };
const spiderCurl: Demo = (() => {
  const sh = skeleton({ ...spiderBase, arms: NO_ARMS }).arms[0]!.root;
  const elbow = add(sh, mul(norm([0.12, -1, 0.06]), BODY.upperArm));
  const keys = swing(spiderBase, elbow, sub(elbow, sh), [-0.05, 0.72, 0.7]);
  // The post stands further back than usual, clear of the bar.
  const [pad] = inclineUnder(spiderBase);
  const c = (pad as Extract<Gear, { kind: "block" }>).at;
  return {
    ...fromKeys(keys),
    prop: "ez-bar",
    gear: [pad!, { kind: "block", at: [c[0], (c[1] - 9) / 2, c[2] - 6], size: [6, c[1] - 9, 6] }],
    palm: CURL_PALM,
    cues: [
      { says: "Lie chest down on a bench set to 45°, holding the weight in an underhand grip.", source: SL_SPIDER, check: leaning(40, 50) },
      { says: "Let your arms hang straight down.", source: SL_SPIDER, check: armsStraightAtStart },
      { says: "Curl the weight up, your upper arms staying vertical: only your forearms move.", source: SL_SPIDER, check: (s, t) => armsHangDown(s) ?? curledUp(s, t) },
      { says: "Lower it under control.", source: SL_SPIDER },
    ],
  };
})();

const reverseBarbellCurl: Demo = {
  start: BAR_CURL_START,
  end: curlPose(135, 8),
  prop: "barbell",
  palm: [
    [0, 0, -1],
    [0, -1, 0],
    [0, -0.3, 1],
  ],
  cues: [
    ...barCurlCues(SL_REVERSE_CURL, "Hold the bar overhand, palms toward you, hands about shoulder width."),
    { says: "Don't let your upper arms move back.", source: SL_REVERSE_CURL },
  ],
};

// Drag curl: the bar slides up the front of the body as the elbows go back.
const dragAt = (y: number): Pose => ({ ...curlPose(0), arms: { hand: [21, y, 17.5], pole: [0.15, 0, -1] } });
const dragCurl: Demo = {
  ...fromKeys([-6, 1, 8, 14, 19, 23].map(dragAt)),
  prop: "barbell",
  palm: [
    [0, 0.2, 1],
    [0, 1, 0.1],
  ],
  cues: [
    { says: "Stand with your feet shoulder width apart, holding the bar in a relaxed underhand grip.", source: SL_DRAG, check: (s, t) => (t === 0 ? barInFront(s) : undefined) },
    {
      says: "Drive your elbows up and back so the bar slides up close to your body.",
      source: SL_DRAG,
      check: (s, t) => (t === 1 && s.arms[0]!.mid[2] > s.arms[0]!.root[2] - 8 ? "elbows not behind the body" : undefined),
    },
    {
      says: "Stop when your forearms are parallel to the floor.",
      source: SL_DRAG,
      check: (s, t) => {
        if (t !== 1) return undefined;
        const a = s.arms[0]!;
        const tilt = 90 - deg(sub(a.end, a.mid), [0, 1, 0]);
        return Math.abs(tilt) > 15 ? `forearms ${f1(tilt)}° from level` : undefined;
      },
    },
    { says: "Keep your shoulders down, and lower the bar slowly along the same path.", source: SL_DRAG },
  ],
};

const ropeCurlAt = (elbow: number, flex: number): Pose => ({ ...curlPose(elbow, flex, 3), arms: { abd: 3, flex, turn: 12, elbow } });
const ropeHammerCurl: Demo = {
  start: ropeCurlAt(22, 10),
  end: ropeCurlAt(138, 8),
  prop: "none",
  gear: [{ kind: "cable", pulley: nearHips(BAR_CURL_START, 12, 50), stack: [0, 0, 1], post: true }],
  palm: [
    [-1, 0, 0.2],
    [-1, 0, -0.2],
  ],
  cues: [
    { says: "Fix a rope to a low pulley, take it with your palms facing each other and step back.", source: SL_ROPE_CURL },
    { says: "Curl the rope up by bending your elbows.", source: SL_ROPE_CURL, check: curledUp },
    { says: "Don't let your upper arms move back.", source: SL_ROPE_CURL, check: elbowsAtSides(15) },
    { says: "Lower it under control.", source: SL_ROPE_CURL },
  ],
};

// Upper arms out level at the sides between two high pulleys, the hands curling to the ears.
const highCurlBase: Pose = { torso: 0, head: 0, arms: ARMS_LATER, legs: CURL_LEGS };
const highCableCurl: Demo = (() => {
  const sh = skeleton({ ...highCurlBase, arms: NO_ARMS }).arms[0]!.root;
  const elbow = add(sh, [BODY.upperArm, 0, 2]);
  const keys = swing(highCurlBase, elbow, [1, 0.1, 0.18], [-0.62, 0.78, 0.12]);
  return {
    ...fromKeys(keys),
    prop: "none",
    gear: twoCables(keys[0]!, 168, 2, 112),
    palm: [
      [-0.1, 1, 0],
      [-1, -0.7, 0],
    ],
    cues: [
      { says: "Stand between two high pulleys, a handle in each hand, arms out to your sides and palms up.", source: TRAININGFIT_HIGH_CURL },
      { says: "Bend your elbows to pull the handles toward your head.", source: TRAININGFIT_HIGH_CURL, check: (s, t) => (t === 1 && elbowBend(s) < 110 ? "not curled in" : undefined) },
      {
        says: "Keep your shoulders still: only your forearms move.",
        source: TRAININGFIT_HIGH_CURL,
        check: (s) => (Math.abs(s.arms[0]!.mid[1] - s.arms[0]!.root[1]) > 5 ? "upper arms not level" : undefined),
      },
      { says: "Pause, then let them back out slowly, stopping just short of straight.", source: TRAININGFIT_HIGH_CURL },
    ],
  };
})();

const oneArmCurlAt = (elbow: number, flex: number): Pose => ({ ...curlPose(elbow, flex, 6), armsR: ON_HIP });
const oneArmCableCurl: Demo = {
  start: oneArmCurlAt(14, 6),
  end: oneArmCurlAt(142, 8),
  prop: "none",
  oneSide: true,
  viewFrom: "left",
  palmR: ON_HIP_PALM,
  gear: [{ kind: "cable", pulley: nearHips(BAR_CURL_START, 12, 50, 20), grip: "left", stack: [0, 0, 1], post: true }],
  palm: CURL_PALM,
  cues: [
    { says: "Hold a handle from a low pulley with your palm up.", source: CATALYST_CABLE_CURL, check: armsStraightAtStart },
    { says: "Curl it up as far as you can.", source: CATALYST_CABLE_CURL, check: (s, t) => curledUp(s, t) ?? elbowsAtSides(15)(s) },
    { says: "Lower it under control, then switch arms after your reps.", source: CATALYST_CABLE_CURL },
  ],
};

// --- Arms: imported triceps extensions and pushdowns ------------------------------------------------

const SL_ROPE_PUSHDOWN = "StrengthLog, Tricep Pushdown With Rope: https://www.strengthlog.com/tricep-pushdown-with-rope/";
const CATALYST_REVERSE_PUSHDOWN = "Catalyst Athletics, Reverse-Grip Tricep Pushdown: https://catalystathletics.com/exercise/878/Reverse-Grip-Tricep-Pushdown/";
const CATALYST_ONE_ARM_PUSHDOWN = "Catalyst Athletics, Single-Arm Tricep Pushdown: https://catalystathletics.com/exercise/900/Single-Arm-Tricep-Pushdown";
const SL_DB_LYING_EXTENSION = "StrengthLog, Dumbbell Lying Triceps Extension: https://www.strengthlog.com/dumbbell-lying-triceps-extension/";
const SL_DB_STANDING_EXTENSION = "StrengthLog, Dumbbell Standing Triceps Extension: https://www.strengthlog.com/dumbbell-standing-triceps-extension/";
const SL_BB_STANDING_EXTENSION = "StrengthLog, Barbell Standing Triceps Extension: https://www.strengthlog.com/barbell-standing-triceps-extension/";
const TRX_BAND_TRICEPS = "TRX, Tricep Resistance Band Exercises: https://www.trxtraining.com/blogs/news/tricep-resistance-band-exercises";
const DMOOSE_TRICEPS_MACHINE = "DMoose, Machine Tricep Extension: https://www.dmoose.com/blogs/triceps/machine-tricep-extension";
const MANUAL_TRICEPS_MACHINE = "The Manual, Tricep Extension Machine: https://themanual.com/fitness/tricep-extension-machine-guide";
const SL_TATE = "StrengthLog, Tate Press: https://www.strengthlog.com/tate-press/";

const fullyExtended = (s: Skeleton, t: number) => (t === 1 ? straightArms(s) : undefined);
/** Pushed down from the chest to straight arms, the forearms turned in by `turn` at each end. */
const pushdownTurned = (elbow: number, turn: number, abd = 5): Pose => ({ ...pushdownPose(elbow), arms: { abd, flex: 13, turn, elbow } });
const pushdownCable = (grip?: "bar" | "v" | "left", x = 0): Gear => ({ kind: "cable", pulley: nearHips(pushdownPose(128), 205, 34, x), ...(grip ? { grip } : {}), stack: [0, 0, 1], post: true });

const ropePushdown: Demo = {
  start: pushdownTurned(120, 14, 4),
  end: pushdownTurned(6, 0, 6),
  prop: "none",
  gear: [pushdownCable()],
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Stand with your feet shoulder width apart, a step back from a high pulley, holding the rope.", source: SL_ROPE_PUSHDOWN },
    { says: "Keep your upper arms still, close to your sides.", source: SL_ROPE_PUSHDOWN, check: elbowsAtSides(15) },
    { says: "Push the rope down until your arms are fully extended. Only your elbows move.", source: SL_ROPE_PUSHDOWN, check: fullyExtended },
    { says: "Let it back up under control. If you lean, lean from your hips.", source: SL_ROPE_PUSHDOWN },
  ],
};

/** Hands close together, swinging round the elbows at the sides from `a` degrees above level. */
const vBarAt = (a: number): Pose => {
  const [c, z] = [Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180)];
  const to = sub([10, SHOULDER[1] - 27 + 33 * z, 8 + 33 * c], SHOULDER);
  return { ...pushdownPose(6), arms: { hand: add(SHOULDER, mul(to, Math.min(1, 61.05 / len(to)))), pole: [0.5, -0.2, -1] } };
};
const vBarPushdown: Demo = {
  ...fromKeys([20, 6, -8, -24, -40, -54, -64, -71].map(vBarAt)),
  prop: "none",
  gear: [pushdownCable("v")],
  palm: [
    [-0.8, -0.4, 0.3],
    [-0.8, 0, -0.6],
  ],
  cues: [
    { says: "Face the machine with your feet shoulder width apart, holding the bar at upper-chest height.", source: SL_PUSHDOWN },
    { says: "Keep your elbows close to your sides.", source: SL_PUSHDOWN, check: elbowsAtSides(32) },
    { says: "Push the bar down until your arms are fully extended.", source: SL_PUSHDOWN, check: fullyExtended },
    { says: "Let it back up under control.", source: SL_PUSHDOWN },
  ],
};

const reversePushdown: Demo = {
  start: pushdownPose(112),
  end: pushdownPose(6),
  prop: "none",
  gear: [pushdownCable("bar")],
  palm: [
    [0, 0.4, -1],
    [0, 1, 0],
    [0, 0.2, 1],
  ],
  cues: [
    { says: "Stand about a foot from the machine, chest up and knees slightly bent.", source: CATALYST_REVERSE_PUSHDOWN },
    { says: "Hold the bar underhand at shoulder width, elbows tucked at your sides.", source: CATALYST_REVERSE_PUSHDOWN, check: elbowsAtSides(15) },
    { says: "Push down until your arms are fully extended.", source: CATALYST_REVERSE_PUSHDOWN, check: fullyExtended },
    { says: "Return with control.", source: CATALYST_REVERSE_PUSHDOWN },
  ],
};

const oneArmPushdown: Demo = {
  start: { ...pushdownPose(124), armsR: ON_HIP },
  end: { ...pushdownPose(6), armsR: ON_HIP },
  prop: "none",
  oneSide: true,
  viewFrom: "left",
  palmR: ON_HIP_PALM,
  gear: [pushdownCable("left", 20)],
  palm: [
    [0, -1, 0.3],
    [0, -0.3, -1],
  ],
  cues: [
    { says: "Hold a single handle from a high pulley, palm down, elbow close to your side.", source: CATALYST_ONE_ARM_PUSHDOWN, check: elbowsAtSides(15) },
    { says: "Push it down until your arm is fully extended.", source: CATALYST_ONE_ARM_PUSHDOWN, check: fullyExtended },
    { says: "Return with control, then switch arms after your reps.", source: CATALYST_ONE_ARM_PUSHDOWN },
  ],
};

const lyingDumbbellExtension: Demo = {
  ...skullCrusher,
  prop: "dumbbells",
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Lie on a bench and hold the dumbbells over you on straight arms.", source: SL_DB_LYING_EXTENSION, check: armsStraightAtStart },
    { says: "Bend your elbows to lower the dumbbells behind your head.", source: SL_DB_LYING_EXTENSION, check: (s, t) => (t === 1 && elbowBend(s) < 95 ? "not lowered" : undefined) },
    {
      says: "Keep the same distance between your elbows the whole way.",
      source: SL_DB_LYING_EXTENSION,
      check: (s) => (Math.abs(s.arms[0]!.mid[0] - s.arms[0]!.root[0]) > 8 ? "elbows spreading" : undefined),
    },
    { says: "Straighten your arms to lift them back up.", source: SL_DB_LYING_EXTENSION },
  ],
};

/** The upper arm straight up beside the head, only the forearm folding down behind it. */
const overheadSwing = (base: Pose, elbow: V, up: V, back: V): Pose[] => {
  const sh = skeleton({ ...base, arms: NO_ARMS }).arms[0]!.root;
  return swing(base, add(sh, mul(norm(elbow), BODY.upperArm)), up, back, 5);
};
const upperArmVertical = (s: Skeleton) => {
  const a = deg(sub(s.arms[0]!.mid, s.arms[0]!.root), [0, 1, 0]);
  return a > 22 ? `upper arm ${f1(a)}° from vertical` : undefined;
};
const behindHead = (s: Skeleton, t: number) => (t === 1 && s.arms[0]!.tip[2] > s.head[2] - 12 ? "not behind the head" : undefined);
const overheadStand: Pose = { torso: 0, head: 0, arms: ARMS_LATER, legs: CURL_LEGS };

const oneArmOverheadExtension: Demo = {
  ...fromKeys(overheadSwing({ ...overheadStand, armsR: ON_HIP }, [0.12, 1, 0.1], [0, 1, 0], [-0.25, -0.35, -0.9])),
  prop: "dumbbell",
  oneSide: true,
  viewFrom: "left",
  palmR: ON_HIP_PALM,
  palm: [
    [-1, 0, 0],
    [-1, 0, 0.28],
  ],
  cues: [
    { says: "Stand and lift the dumbbell to a straight arm overhead.", source: SL_DB_STANDING_EXTENSION, check: armsStraightAtStart },
    { says: "Bend your elbow to lower it behind your head.", source: SL_DB_STANDING_EXTENSION, check: behindHead },
    { says: "Keep your upper arm still and vertical.", source: SL_DB_STANDING_EXTENSION, check: upperArmVertical },
    { says: "Straighten your arm again, then switch arms after your reps.", source: SL_DB_STANDING_EXTENSION },
  ],
};

const standingBarbellExtension: Demo = {
  ...fromKeys(overheadSwing(overheadStand, [-0.12, 1, 0.12], [-0.12, 1, 0], [-0.12, -0.3, -0.95])),
  prop: "barbell",
  palm: [
    [0, 0, 1],
    [0, 1, -0.3],
  ],
  cues: [
    {
      says: "Stand with your feet shoulder width apart, the bar overhead on straight arms, hands closer than your shoulders.",
      source: SL_BB_STANDING_EXTENSION,
      check: (s, t) => (t === 0 ? (gripHalf(s) > BODY.shoulderSpan ? "grip not close" : straightArms(s)) : undefined),
    },
    { says: "Brace so your lower back doesn't arch.", source: SL_BB_STANDING_EXTENSION },
    { says: "Lower the bar behind your head as far as you comfortably can.", source: SL_BB_STANDING_EXTENSION, check: behindHead },
    { says: "Keep your upper arms vertical and still; don't let your elbows flare out.", source: SL_BB_STANDING_EXTENSION, check: upperArmVertical },
    { says: "Straighten your arms to lift it again.", source: SL_BB_STANDING_EXTENSION },
  ],
};

// One foot back, standing on the band, which runs up behind the body to both hands.
const bandOverheadBase: Pose = {
  torso: 4,
  head: 0,
  hip: [0, 88, 22],
  legs: { ankle: [11, BODY.ankle, 34], pole: [0.1, 0, 1] },
  legsR: { ankle: [11, BODY.ankle + BODY.ball * Math.sin((32 * Math.PI) / 180), -18], pole: [0.1, 0, 1], pitch: 32 },
  arms: ARMS_LATER,
};
const bandOverheadExtension: Demo = (() => {
  const keys = reversed(overheadSwing(bandOverheadBase, [-0.1, 1, 0.14], [-0.14, 1, 0.02], [-0.18, -0.2, -0.95]));
  const foot = skeleton(keys[0]!).legs[1]!;
  const under: V = inFrame(keys[0]!)([foot.end[0], 2, foot.end[2] - 9]);
  return {
    ...fromKeys(keys),
    prop: "none",
    gear: [
      { kind: "band", at: under, hand: "left" },
      { kind: "band", at: under, hand: "right" },
    ],
    palm: [
      [-1, 0, 0],
      [-1, 0, 0],
    ],
    cues: [
      { says: "Stand on the middle of the band with your back foot and bring its ends behind your head.", source: TRX_BAND_TRICEPS },
      { says: "Point your elbows forward, close to your ears, and keep your upper arms still.", source: TRX_BAND_TRICEPS, check: upperArmVertical },
      { says: "Straighten your elbows until your arms are overhead, then pause.", source: TRX_BAND_TRICEPS, check: fullyExtended },
      { says: "Lower slowly behind your head. Use a lighter band if your elbows flare or your back arches.", source: TRX_BAND_TRICEPS },
    ],
  };
})();

// The preacher-style machine: upper arms on the pad, the handles pushed away and down.
const tricepsMachineKeys = (() => {
  const e = machineCurlElbow();
  const sh = skeleton(MACHINE_CURL_BASE).arms[0]!.root;
  return reversed(swing(MACHINE_CURL_BASE, e, sub(e, sh), [0, 0.95, 0.3]));
})();
const tricepsMachine: Demo = {
  ...fromKeys(tricepsMachineKeys),
  prop: "none",
  // With the palms facing in, the drawn upper arms sit a touch lower than in the curl.
  gear: preacherCurlMachine.gear!.map((g) => (g.kind === "block" && g.tilt ? { ...g, at: add(g.at, [0, -0.6, 0]) } : g)),
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Sit upright with your feet flat on the floor, holding the handles with your palms facing each other.", source: MANUAL_TRICEPS_MACHINE },
    { says: "Press the handles away by straightening your elbows.", source: DMOOSE_TRICEPS_MACHINE, check: (s, t) => (t === 1 && elbowBend(s) > 25 ? `elbow bent ${f1(elbowBend(s))}°` : undefined) },
    { says: "Stop just short of locking your elbows, then return slowly.", source: DMOOSE_TRICEPS_MACHINE },
    { says: "Don't push with your upper body. If you have to, use less weight.", source: MANUAL_TRICEPS_MACHINE },
  ],
};

// Tate press: palms toward the feet, the elbows opening out as the dumbbells fold in to the chest.
const tateAt = (k: number): Pose => ({ ...FLAT, arms: { hand: lerpV([20, 47, 60.95], [11, 40, 27], k), pole: [1, -0.1, 0.05] } });
const tatePress: Demo = {
  ...fromKeys([0, 0.03, 0.1, 0.22, 0.38, 0.56, 0.78, 1].map(tateAt)),
  prop: "dumbbells",
  gear: [flatBench(tateAt(0), 0.4)],
  palm: [
    [0, 0, 1],
    [0, 0, 1],
  ],
  cues: [
    { says: "Lie on a bench with the dumbbells straight up over your chest, palms facing your feet.", source: SL_TATE, check: armsStraightAtStart },
    {
      says: "Lower the dumbbells toward your chest, letting your elbows move out to the sides.",
      source: SL_TATE,
      check: (s, t) => (t === 1 && s.arms[0]!.mid[0] < s.arms[0]!.root[0] + 14 ? "elbows not out" : undefined),
    },
    { says: "Stop when they nearly touch your chest, then straighten your arms again.", source: SL_TATE },
  ],
};

// --- Arms: imported close-grip and floor presses, and forearms --------------------------------------

const SL_CLOSE_PUSH_UP = "StrengthLog, Close-Grip Push-Up: https://www.strengthlog.com/close-grip-push-up/";
const SL_FLOOR_PRESS = "StrengthLog, Floor Press: https://www.strengthlog.com/floor-press/";
const SL_DB_FLOOR_PRESS = "StrengthLog, Dumbbell Floor Press: https://www.strengthlog.com/dumbbell-floor-press/";
const FV_CLOSE_DB_PRESS = "Fitness Volt, Close-Grip Dumbbell Press: https://fitnessvolt.com/close-grip-dumbbell-press/";
const FV_SMITH_CLOSE = "Fitness Volt, Smith Machine Close-Grip Bench Press: https://fitnessvolt.com/smith-machine-close-grip-bench-press/";
const SL_WRIST_CURL = "StrengthLog, Barbell Wrist Curl: https://www.strengthlog.com/barbell-wrist-curl/";
const SL_WRIST_EXTENSION = "StrengthLog, Barbell Wrist Extension: https://www.strengthlog.com/barbell-wrist-extension/";
const SL_WRIST_CURL_BEHIND = "StrengthLog, Barbell Wrist Curl Behind the Back: https://www.strengthlog.com/barbell-wrist-curl-behind-the-back/";
const SL_WRIST_ROLLER = "StrengthLog, Wrist Roller: https://www.strengthlog.com/wrist-roller/";

const closePushUpAt = pushUpFrom({ grip: 17, gap: 6, touch: 0.62, pole: [0.3, -0.7, -1] });
const closeGripPushUp: Demo = {
  ...closePushUpAt.rep,
  cues: [
    { says: "Hands shoulder width apart, arms straight, your body in a straight line from head to feet.", source: SL_CLOSE_PUSH_UP, check: (s) => handsBetween(12, 20)(s) ?? bodyLine(s) },
    { says: "Brace your abs and lower yourself until your chest is at the floor.", source: SL_CLOSE_PUSH_UP, check: chestDown(9) },
    { says: "Push back up to straight arms.", source: SL_CLOSE_PUSH_UP, check: straightAtTop },
  ],
};

const twoArmFloorBase: Pose = { torso: -90, head: 0, hip: [0, ON_BACK, -50], legs: FLOOR_LEGS, arms: ARMS_LATER };
/** Both arms pressing from the floor: the upper arms down, the hands `x0` out over the elbows, up to
 * straight arms with the hands `x1` out. */
function pressOffFloor(x0: number, x1: number): Pose[] {
  const s = skeleton(twoArmFloorBase);
  const root = s.arms[0]!.root;
  const drop = root[1] - s.hip[1] + ELBOW_UNDER;
  const across = Math.sqrt(BODY.upperArm ** 2 - drop * drop);
  const out = x0 - root[0];
  const elbow = add(root, [out, -drop, Math.sqrt(across * across - out * out)]);
  const low = add(elbow, [0, FORE_GRIP, 0]);
  const reach = 61.05;
  const high: V = [x1, root[1] + Math.sqrt(reach * reach - (x1 - root[0]) ** 2), root[2]];
  const pole = toTorso(twoArmFloorBase, add(s.hip, sub(elbow, lerpV(root, low, 0.5))));
  return [0, 0.03, 0.1, 0.22, 0.38, 0.58, 0.8, 1].map((k) => ({ ...twoArmFloorBase, arms: { hand: intoTorso(twoArmFloorBase, lerpV(high, low, k)), pole } }));
}
const floorPressBarbell: Demo = {
  ...fromKeys(pressOffFloor(27, 27)),
  prop: "barbell",
  ground: true,
  palm: [
    [0, 0, 1],
    [0, 0, 1],
  ],
  cues: [
    { says: "Lie on the floor and grip the bar slightly wider than your shoulders.", source: SL_FLOOR_PRESS, check: handsBetween(20, 34) },
    { says: "Pull your shoulder blades together and down.", source: SL_FLOOR_PRESS },
    { says: "Lower the bar until your upper arms touch the floor.", source: SL_FLOOR_PRESS, check: upperArmDown(0, 1) },
    { says: "Press back up to straight arms.", source: SL_FLOOR_PRESS, check: (s, t) => (t === 0 ? straightArms(s) : undefined) },
  ],
};
const floorPressDumbbell: Demo = {
  ...fromKeys(pressOffFloor(36, 22)),
  prop: "dumbbells",
  ground: true,
  palm: [
    [0, 0, 1],
    [0, 0, 1],
  ],
  cues: [
    { says: "Lie back with your knees bent and feet flat, the dumbbells straight up over your chest.", source: SL_DB_FLOOR_PRESS, check: (s, t) => (t === 0 ? straightArms(s) : undefined) },
    { says: "Lower the dumbbells until your upper arms touch the floor.", source: SL_DB_FLOOR_PRESS, check: upperArmDown(0, 1) },
    { says: "Press them back up.", source: SL_DB_FLOOR_PRESS },
  ],
};

const squeezeStart: Pose = { ...FLAT, arms: overShoulder(-90, 7.5, CLOSE_POLE) };
const closeDumbbellPress: Demo = {
  ...fromKeys(lowerBar(squeezeStart, overShoulder(-90, 7.5, CLOSE_POLE), { hand: [7.5, BODY.torso * 0.62, CHEST + 8], pole: CLOSE_POLE })),
  prop: "dumbbells",
  gear: [flatBench(squeezeStart, 0.4)],
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Lie on a bench with the dumbbells over your chest, palms facing each other, pressed together.", source: FV_CLOSE_DB_PRESS, check: (s) => (gripHalf(s) > 10 ? "dumbbells apart" : undefined) },
    { says: "Lower them to your chest with your upper arms tucked in close.", source: FV_CLOSE_DB_PRESS, check: (s, t) => elbowsOut(0, 45)(s, t) },
    { says: "Press back up until your arms are straight but not locked, squeezing the dumbbells together the whole time.", source: FV_CLOSE_DB_PRESS },
  ],
};

const smithCloseGrip: Demo = {
  ...fromKeys(smithKeys(closeStart, onChest(0.56, CLOSE_GRIP + 2, CLOSE_POLE))),
  prop: "barbell",
  gear: [flatBench(closeStart), { kind: "smith" }],
  palm: TO_FEET,
  cues: [
    { says: "Lie with the bar over your lower chest and grip it overhand, hands just outside your chest.", source: FV_SMITH_CLOSE, check: handsBetween(15, 23) },
    { says: "Lower the bar to your chest, your elbows close to your sides.", source: FV_SMITH_CLOSE, check: touches(0.56, 1, "lower chest") },
    { says: "Press it back up.", source: FV_SMITH_CLOSE, check: straightPath },
  ],
};

/** Sitting with the forearms along the thighs and the hands past the knees: `lift` is how far the
 * forearms' bones are above the thighs', `x` how far out. */
function forearmsOnThighs(lift: number, x: number): Pose {
  const leg = skeleton({ ...SEATED, arms: NO_ARMS }).legs[0]!;
  const along = norm(sub(leg.mid, leg.root));
  const flat = norm([0, along[1], along[2]]);
  const elbow: V = add([x, leg.mid[1] + lift, leg.mid[2]], mul(flat, -21));
  const at = (torso: number): Pose => ({ ...SEATED, torso, arms: ARMS_LATER });
  // Lean until the upper arms just reach.
  let [lo, hi] = [0, 75];
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (len(sub(skeleton({ ...at(mid), arms: NO_ARMS }).arms[0]!.root, elbow)) > BODY.upperArm) lo = mid;
    else hi = mid;
  }
  return swing(at(hi), elbow, flat, flat, 1)[0]!;
}
const wristCurlSeat = forearmsOnThighs(1, 19);
const forearmsStill = (s: Skeleton) => {
  // Seen from the side: the knees are further out than the elbows.
  const side = (v: V): V => [0, v[1], v[2]];
  const a = deg(side(sub(s.arms[0]!.tip, s.arms[0]!.mid)), side(sub(s.legs[0]!.mid, s.legs[0]!.root)));
  return a > 8 ? `forearms ${f1(a)}° off the thighs` : undefined;
};
const palmsUpWristCurl: Demo = {
  start: wristCurlSeat,
  end: wristCurlSeat,
  prop: "barbell",
  gear: [seat(wristCurlSeat)],
  palm: [
    [0, 1, 0],
    [0, 1, 0],
  ],
  wrist: [-45, 45],
  cues: [
    { says: "Sit with your forearms on your thighs, palms up, your hands just past your knees.", source: SL_WRIST_CURL, check: forearmsStill },
    { says: "Lower the bar as far as you can, letting it roll down into your fingers.", source: SL_WRIST_CURL },
    { says: "Curl it back up by bending your wrists.", source: SL_WRIST_CURL },
  ],
};
const palmsDownWristCurl: Demo = {
  ...palmsUpWristCurl,
  palm: [
    [0, -1, 0],
    [0, -1, 0],
  ],
  wrist: [45, -45],
  cues: [
    { says: "Sit with your forearms on your thighs, palms down, your hands just past your knees.", source: SL_WRIST_EXTENSION, check: forearmsStill },
    { says: "Lower the bar as far as you can.", source: SL_WRIST_EXTENSION },
    { says: "Lift it back up by bending your wrists.", source: SL_WRIST_EXTENSION },
  ],
};

const behindWristPose: Pose = { torso: 0, head: 0, arms: { ...BEHIND_SHRUG_ARMS, elbow: 10 }, legs: CURL_LEGS };
const behindWristCurl: Demo = {
  start: behindWristPose,
  end: behindWristPose,
  prop: "barbell",
  palm: [
    [0, 0, -1],
    [0, 0, -1],
  ],
  wrist: [-10, 45],
  cues: [
    { says: "Stand with the bar hanging behind you, palms facing back.", source: SL_WRIST_CURL_BEHIND, check: (s) => (barAt(s)[2] > s.hip[2] - 10 ? "bar not behind the body" : straightArms(s)) },
    { says: "Let the bar roll down into your fingers.", source: SL_WRIST_CURL_BEHIND },
    { says: "Close your grip and curl your wrists up, then lower under control.", source: SL_WRIST_CURL_BEHIND },
  ],
};

// The hands take turns winding the rope up on the way out, and let it down on the way back.
const rollerPose: Pose = { torso: 0, head: 0, arms: { hand: add(SHOULDER, [-6, 0, 60.4]), pole: [0.4, -1, 0] }, legs: CURL_LEGS };
const wristRoller: Demo = {
  start: rollerPose,
  end: rollerPose,
  prop: "wrist-roller",
  palm: [
    [0, -1, 0],
    [0, -1, 0],
  ],
  wrist: [25, -25, 25, -25],
  wristR: [-25, 25, -25, 25],
  cues: [
    { says: "Stand with your feet shoulder width apart, holding the roller out in front of you on straight arms.", source: SL_WRIST_ROLLER, check: (s) => (elbowBend(s) > 25 ? `elbow bent ${f1(elbowBend(s))}°` : undefined) },
    { says: "Roll the bar with your wrists, one hand then the other, to wind the weight up.", source: SL_WRIST_ROLLER },
    { says: "Roll it the other way to lower the weight again.", source: SL_WRIST_ROLLER },
  ],
};

// --- Legs: imported squats, lunges and step-ups ---------------------------------------------------

const SL = (name: string, page: string) => `StrengthLog, ${name}: https://www.strengthlog.com/${page}/`;
const SL_AIR_SQUAT = SL("Air Squat", "air-squat");
const SL_DB_SQUAT = SL("Dumbbell Squat", "dumbbell-squat");
const SL_SUMO_SQUAT = SL("Sumo Squat", "sumo-squat");
const SL_BOX_SQUAT = SL("Box Squat", "box-squat");
const SL_ZERCHER = SL("Zercher Squat", "zercher-squat");
const SL_BB_HACK = SL("Barbell Hack Squat", "barbell-hack-squat");
const SL_KB_FRONT_SQUAT = SL("Kettlebell Front Squat", "kettlebell-front-squat");
const SL_PISTOL = SL("Pistol Squat", "pistol-squat");
const SL_BELT_SQUAT = SL("Belt Squat", "belt-squats");
const SL_REAR_LUNGE = SL("Reverse Dumbbell Lunge", "reverse-dumbbell-lunge");
const SL_STEP_UP = SL("Step Up", "step-up");
const SL_SMITH_SPLIT = SL("Smith Machine Bulgarian Split Squat", "smith-machine-bulgarian-split-squat");
const SWEAT_BAND_SQUAT = "Sweat, Resistance Band Front Squat: https://sweat.com/exercises/resistance-band-front-squat";

type Stand = Omit<Pose, "arms">;
/** Poses between two stances, the body moving in a straight blend, the arms placed anew in each. */
const stanceKeys = (from: Stand, to: Stand, arms: (p: Pose) => Pose, n = 6): Pose[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const k = i / n;
    const mix = (a: number, b: number) => a + (b - a) * k;
    return arms({ ...from, torso: mix(from.torso, to.torso), head: mix(from.head, to.head), hip: lerpV(from.hip!, to.hip!, k), arms: NO_ARMS });
  });
/** Straight arms, the hands `x` out and `ahead` in front of the shoulders, hanging or (`level`) held out. */
const armsHanging = (x: number, ahead = 0) => (p: Pose): Pose => {
  const root = skeleton({ ...p, arms: NO_ARMS }).arms[0]!.root;
  const dx = x - root[0];
  return { ...p, arms: { hand: intoTorso({ ...p, arms: NO_ARMS }, [x, root[1] - Math.sqrt(61.1 ** 2 - dx * dx - ahead * ahead), root[2] + ahead]), pole: [0.3, 0, -1] } };
};
const armsAhead = (p: Pose): Pose => {
  const root = skeleton({ ...p, arms: NO_ARMS }).arms[0]!.root;
  return { ...p, arms: { hand: intoTorso({ ...p, arms: NO_ARMS }, add(root, [-3, 0, 61])), pole: [0.6, -1, 0] } };
};
const placedArms = (arms: ArmPlace) => (p: Pose): Pose => ({ ...p, arms });
const deepSquat = (slack: number) => (s: Skeleton, t: number) => {
  const l = s.legs[0]!;
  return t === 1 && l.root[1] > l.mid[1] + slack ? `hips ${f1(l.root[1] - l.mid[1])} above the knees at the bottom` : undefined;
};
const heelsDown = (s: Skeleton) => (Math.abs(s.legs[0]!.heel![1] - s.legs[0]!.tip[1]) > 3 ? "heels up" : undefined);
const SQUAT_TOP: Stand = { torso: 4, head: -4, hip: [0, 89, 1], legs: FRONT_STANCE };

const bodyweightSquat: Demo = {
  ...fromKeys(stanceKeys(SQUAT_TOP, { torso: 34, head: -22, hip: [0, 38, -19], legs: FRONT_STANCE }, armsAhead)),
  prop: "none",
  hands: "open",
  palm: [
    [0, -1, 0],
    [0, -1, 0],
  ],
  cues: [
    { says: "Stand with your feet about shoulder width apart. Holding your arms out in front helps you balance.", source: SL_AIR_SQUAT, check: straightArms },
    { says: "Squat as deep as you can.", source: SL_AIR_SQUAT, check: hipBelowKnee },
    { says: "Reverse and stand back up.", source: SL_AIR_SQUAT },
  ],
};

const dumbbellSquat: Demo = {
  ...fromKeys(stanceKeys(SQUAT_TOP, { torso: 32, head: -20, hip: [0, 39.5, -17], legs: FRONT_STANCE }, armsHanging(33))),
  prop: "dumbbells",
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Stand with your feet about shoulder width apart, a dumbbell in each hand at your sides.", source: SL_DB_SQUAT, check: straightArms },
    { says: "Breathe in, brace, and squat as deep as you can.", source: SL_DB_SQUAT, check: hipBelowKnee },
    { says: "Breathe out as you stand back up.", source: SL_DB_SQUAT },
  ],
};

const PLIE_LEGS: LegPlant = { ankle: [36, BODY.ankle, 0], pole: [0.8, 0, 0.6], toeOut: 54 };
const plieSquat: Demo = {
  ...fromKeys(stanceKeys({ torso: 2, head: -2, hip: [0, 85, 1], legs: PLIE_LEGS }, { torso: 10, head: -8, hip: [0, 49, -6], legs: PLIE_LEGS }, armsHanging(9, 25))),
  prop: "goblet-dumbbell",
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Stand with your feet wide and your toes turned out, chest upright.", source: SL_SUMO_SQUAT, check: (s) => (s.legs[0]!.end[0] - s.legs[1]!.end[0] < 55 ? "stance not wide" : upright(20)(s)) },
    { says: "Bend your knees and hips together and lower straight down between your legs, as far as your mobility allows.", source: SL_SUMO_SQUAT, check: deepSquat(6) },
    { says: "Keep your heels down and your knees over your toes.", source: SL_SUMO_SQUAT, check: (s, t) => heelsDown(s) ?? kneeOverToes(0)(s, t) },
    { says: "Drive through your whole foot to stand.", source: SL_SUMO_SQUAT },
  ],
};

const boxSquatEnd: Pose = { torso: 39, head: -22, hip: [0, 50, -26], arms: SQUAT_GRIP, legs: SQUAT_STANCE };
const boxSquat: Demo = {
  start: { torso: 9, head: -4, hip: [0, 89, 4.5], arms: SQUAT_GRIP, legs: SQUAT_STANCE },
  end: boxSquatEnd,
  prop: "barbell-back",
  gear: [{ ...(seat(boxSquatEnd) as Extract<Gear, { kind: "bench" }>), size: [40, 34] }],
  palm: backSquat.palm,
  cues: [
    { says: "Stand in front of the box with the bar on your upper back.", source: SL_BOX_SQUAT, check: (s) => (len(sub(barAt(s), upperBack(s))) > 4 ? "bar off the upper back" : undefined) },
    { says: "Squat down until your glutes touch the box, or sit and pause on it.", source: SL_BOX_SQUAT, check: deepSquat(8) },
    { says: "Stand back up.", source: SL_BOX_SQUAT },
  ],
};

const ZERCHER_ARMS: ArmPlace = { hand: [4, 47, 32], pole: [0.1, -1, 0.2] };
const zercherSquat: Demo = {
  ...fromKeys(stanceKeys(SQUAT_TOP, { torso: 24, head: -16, hip: [0, 40, -17], legs: FRONT_STANCE }, placedArms(ZERCHER_ARMS), 2)),
  prop: "barbell-elbows",
  palm: [
    [-0.4, 0, -1],
    [-0.4, 0, -1],
  ],
  cues: [
    { says: "Hold the bar in the crooks of your elbows, elbows close together.", source: SL_ZERCHER, check: elbowsByRibs },
    { says: "Brace and squat as deep as you can with your back straight.", source: SL_ZERCHER, check: hipBelowKnee },
    { says: "Start light: the bar can feel uncomfortable until your arms get used to it.", source: SL_ZERCHER },
  ],
};

const hackArms = (flex: number) => ({ abd: 8, flex, turn: 0, elbow: 3 });
const barbellHackSquat: Demo = {
  start: { torso: 4, head: -4, hip: [0, 89, 3], arms: hackArms(-15), legs: FRONT_STANCE },
  end: { torso: 16, head: -10, hip: [0, 52, -12], arms: hackArms(-8.5), legs: FRONT_STANCE },
  prop: "barbell",
  palm: [
    [0, 0, -1],
    [0, 0, -1],
  ],
  cues: [
    { says: "Hold the bar behind your legs, arms straight, hands outside your legs.", source: SL_BB_HACK, check: (s) => (barAt(s)[2] > s.legs[0]!.end[2] - 4 ? "bar not behind the legs" : straightArms(s)) },
    { says: "Lower it under control with your back straight.", source: SL_BB_HACK, check: (s, t) => upright(25)(s) ?? deepSquat(14)(s, t) },
    { says: "Brace and lift, keeping the bar close to your body until you're standing.", source: SL_BB_HACK },
  ],
};

const kettlebellFrontSquat: Demo = {
  ...fromKeys(stanceKeys(SQUAT_TOP, { torso: 24, head: -16, hip: [0, 39, -15], legs: FRONT_STANCE }, placedArms(KB_RACK_LOW), 2)),
  prop: "kettlebell-racks",
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Hold two kettlebells racked at your shoulders, feet about shoulder width apart, chest up.", source: SL_KB_FRONT_SQUAT, check: upright(30) },
    { says: "Push your hips back and bend your knees, going as low as your mobility allows.", source: SL_KB_FRONT_SQUAT, check: hipBelowKnee },
    { says: "Keep your weight on your heels and the kettlebells steady, then stand back up.", source: SL_KB_FRONT_SQUAT, check: heelsDown },
  ],
};

/** On the left leg, the right one straight and `raised` degrees forward from hanging. */
const pistolAt = (torso: number, hip: V, raised: number): Pose => {
  const a = (raised * Math.PI) / 180;
  const reach = 84.45;
  return {
    torso,
    head: -torso / 2,
    hip,
    arms: { hand: [7, 47, 30], pole: [0.2, -1, 0] },
    legs: { ankle: [5, BODY.ankle, 0], pole: [0.12, 0, 1] },
    legsR: { ankle: [10, hip[1] - reach * Math.cos(a), hip[2] + reach * Math.sin(a)], pole: [0, 1, 1], pitch: -raised },
  };
};
const pistolSquat: Demo = {
  ...fromKeys([0, 1, 2, 3, 4, 5, 6].map((i) => pistolAt(4 + 6.2 * i, [0, 90 - 8.8 * i, 1 - 3.4 * i], 22 + 10.5 * i))),
  prop: "kettlebell",
  freeFoot: true,
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Stand on one leg with the other straight out in front, off the floor.", source: SL_PISTOL, check: (s) => (kneeBendOf(s, 1) > 12 ? `front knee bent ${f1(kneeBendOf(s, 1))}°` : s.legs[1]!.end[1] < BODY.ankle + 3 ? "front foot on the floor" : undefined) },
    { says: "Keep your chest up and your core braced.", source: SL_PISTOL },
    { says: "Lower yourself as far as you can with control, then press up through your heel.", source: SL_PISTOL, check: hipBelowKnee },
    { says: "Do your reps, then switch legs.", source: SL_PISTOL },
  ],
};

const BELT_BOX = 46;
const BELT_LEGS: LegPlant = { ankle: [21, BODY.ankle, 0], pole: [0.42, 0, 0.9], toeOut: 20 };
const beltSquat: Demo = {
  ...fromKeys(stanceKeys({ torso: 3, head: -3, hip: [0, 88, 1], legs: BELT_LEGS }, { torso: 22, head: -14, hip: [0, 40.5, -14], legs: BELT_LEGS }, armsHanging(33))),
  raise: BELT_BOX,
  prop: "none",
  gear: [{ kind: "belt", drop: 46 }, ...[0, -42].map((x): Gear => ({ kind: "block", at: [x + (x ? -3 : 3), BELT_BOX / 2, 6], size: [22, BELT_BOX, 40] }))],
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Fix the weight to a belt round your hips and take your normal squat stance.", source: SL_BELT_SQUAT },
    { says: "Squat as deep as you can with good technique, stopping under control.", source: SL_BELT_SQUAT, check: hipBelowKnee },
    { says: "Reverse and stand back up.", source: SL_BELT_SQUAT },
  ],
};

const BAND_STANCE: LegPlant = { ankle: [19, BODY.ankle, 0], pole: [0.24, 0, 0.97] };
const bandSquat: Demo = {
  ...fromKeys(stanceKeys({ ...SQUAT_TOP, legs: BAND_STANCE }, { torso: 22, head: -14, hip: [0, 43, -15], legs: BAND_STANCE }, placedArms({ hand: [29, 47, 5], pole: [0.1, 0, 1] }), 2)),
  prop: "none",
  gear: [
    { kind: "band", at: [8, 1, 3], hand: "left" },
    { kind: "band", at: [-46, 1, 3], hand: "right" },
  ],
  palm: [
    [-0.3, 1, 0],
    [-0.3, 1, 0],
  ],
  cues: [
    { says: "Stand on the band with your feet slightly wider than your shoulders and hold it at your shoulders.", source: SWEAT_BAND_SQUAT },
    {
      says: "Lift your elbows to about shoulder height.",
      source: SWEAT_BAND_SQUAT,
      check: (s) => (Math.abs(s.arms[0]!.mid[1] - s.arms[0]!.root[1]) > 16 ? `elbows ${f1(s.arms[0]!.root[1] - s.arms[0]!.mid[1])} below the shoulders` : undefined),
    },
    { says: "Squat until your thighs are parallel to the floor, your back upright.", source: SWEAT_BAND_SQUAT, check: (s, t) => deepSquat(4)(s, t) ?? upright(30)(s) },
    { says: "Push through your heels to stand.", source: SWEAT_BAND_SQUAT, check: heelsDown },
  ],
};

/** The right foot at `y` over the floor under its ball and `z` back, tipped up on its toes by `pitch`. */
const steppingFoot = (x: number, y: number, z: number, pitch: number): LegPlant => ({
  ankle: [x, y + BODY.ankle + BODY.ball * Math.sin((pitch * Math.PI) / 180), z],
  pole: [0.05, 0, 1],
  ...(pitch ? { pitch } : { pitch: 0 }),
});
const STEP_FRONT: LegPlant = { ankle: [11, BODY.ankle, 0], pole: [0.1, 0, 1] };
/** Back with the right foot, then down: foot height, foot back, tip, hip height, hip back, lean. */
const REAR_LUNGE: [number, number, number, number, number, number][] = [
  [0, 0, 0, 90.7, 1, 2],
  [6, -14, 22, 88, -3, 4],
  [9, -36, 38, 85, -10, 5],
  [6, -62, 45, 79, -21, 6],
  [0, -82, 45, 72, -31, 6],
  [0, -84, 45, 64, -37, 6],
  [0, -85, 45, 57, -41, 5],
  [0, -85, 45, 51, -43, 5],
];
const rearLunge: Demo = {
  ...fromKeys(REAR_LUNGE.map(([y, z, pitch, hy, hz, torso]) => armsHanging(27)({ torso, head: -torso, hip: [0, hy, hz], arms: NO_ARMS, legs: STEP_FRONT, legsR: steppingFoot(11, y, z, pitch) }))),
  prop: "dumbbells",
  freeFoot: true,
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Stand with a dumbbell in each hand at your sides.", source: SL_REAR_LUNGE, check: straightArms },
    { says: "Take a big step back.", source: SL_REAR_LUNGE, check: (s, t) => (t === 1 && s.legs[0]!.end[2] - s.legs[1]!.end[2] < 60 ? "a short step" : undefined) },
    {
      says: "Sink as deep as you can without your back knee touching the floor.",
      source: SL_REAR_LUNGE,
      check: (s, t) => (t === 1 && (s.legs[1]!.mid[1] < 6 || s.legs[1]!.mid[1] > 16) ? `back knee ${f1(s.legs[1]!.mid[1])} above the floor` : undefined),
    },
    { says: "Push back up to standing with your front leg.", source: SL_REAR_LUNGE },
  ],
};

const STEP_BOX = 38;
/** Up with the left foot on the box: the same six numbers, heights from the box's top. */
const STEP_UP: [number, number, number, number, number, number][] = [
  [-STEP_BOX, -32, 0, 47, -20, 14],
  [-STEP_BOX + 1, -33, 20, 49.5, -17, 17],
  [-32, -35, 38, 53, -13, 18],
  [-22, -36, 42, 58.5, -10, 17],
  [-10, -34, 38, 65, -7, 14],
  [0, -29, 30, 72, -5, 11],
  [6, -20, 18, 79.5, -3, 8],
  [5, -9, 6, 86, -1, 5],
  [0, 0, 0, 90.7, 1, 3],
];
const stepUpKeys = (arms: (p: Pose) => Pose) =>
  fromKeys(STEP_UP.map(([y, z, pitch, hy, hz, torso]) => arms({ torso, head: -torso * 0.6, hip: [0, hy, hz], arms: NO_ARMS, legs: STEP_FRONT, legsR: steppingFoot(11, y, z, pitch) })));
const stepUpBox: Gear = { kind: "block", at: [-11, STEP_BOX / 2, 9], size: [52, STEP_BOX, 40] };
const stepUpCues = (hold: string): Cue[] => [
  { says: `Stand in front of a sturdy box or bench${hold}, one foot on top.`, source: SL_STEP_UP },
  { says: "Brace lightly and step up until your leg is straight.", source: SL_STEP_UP, check: (s, t) => (t === 1 && kneeBendOf(s, 0) > 22 ? `knee bent ${f1(kneeBendOf(s, 0))}°` : undefined) },
  { says: "Lower yourself under control. You can keep your foot on the box between reps.", source: SL_STEP_UP },
];
const dumbbellStepUp: Demo = {
  ...stepUpKeys(armsHanging(28)),
  raise: STEP_BOX,
  freeFoot: true,
  prop: "dumbbells",
  gear: [stepUpBox],
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: stepUpCues(", a dumbbell in each hand"),
};
const barbellStepUp: Demo = {
  ...stepUpKeys(placedArms(SQUAT_GRIP)),
  raise: STEP_BOX,
  freeFoot: true,
  prop: "barbell-back",
  gear: [stepUpBox],
  palm: backSquat.palm,
  cues: stepUpCues(", the bar on your upper back"),
};

const smithSplitSquat: Demo = {
  start: { torso: 4, head: -4, hip: [0, 84, 4], arms: SQUAT_GRIP, legs: SPLIT_FRONT, legsR: SPLIT_BACK },
  end: { torso: 8, head: -6, hip: [0, 50, 1], arms: SQUAT_GRIP, legs: SPLIT_FRONT, legsR: SPLIT_BACK },
  prop: "barbell-back",
  gear: [...bulgarianSplitSquat.gear!, { kind: "smith" }],
  palm: backSquat.palm,
  cues: [
    { says: "Rest your back foot on a bench about knee height, your front foot one long step ahead.", source: SL_SMITH_SPLIT, check: (s) => (s.legs[0]!.end[2] - s.legs[1]!.end[2] < 60 ? "a short stance" : undefined) },
    { says: "Squat down with control until just before your back knee touches the floor.", source: SL_SMITH_SPLIT, check: (s, t) => (t === 1 && s.legs[1]!.mid[1] > 24 ? `back knee ${f1(s.legs[1]!.mid[1])} up` : undefined) },
    { says: "Push back up.", source: SL_SMITH_SPLIT },
  ],
};

// --- Legs: imported bridges, hinges and kickbacks -------------------------------------------------

const SL_BRIDGE = SL("Glute Bridge", "glute-bridge");
const SL_ONE_LEG_BRIDGE = SL("One-Legged Glute Bridge", "one-legged-glute-bridge");
const SL_HIP_THRUST = SL("Hip Thrust", "hip-thrust");
const SL_STIFF = SL("Stiff-Legged Deadlift", "stiff-legged-deadlift");
const SL_DB_STIFF = SL("Dumbbell Romanian Deadlift", "dumbbell-romanian-deadlift");
const SL_ONE_LEG_DL = SL("Single-Leg Deadlift with Kettlebell", "single-leg-deadlift-with-kettlebell");
const SL_ONE_ARM_SWING = SL("One-Handed Kettlebell Swing", "one-handed-kettlebell-swing");
const SL_GHR = SL("Glute Ham Raise", "glute-ham-raise");
const SL_NORDIC = SL("Nordic Hamstring Eccentric", "nordic-hamstring-eccentric");
const SL_REVERSE_HYPER = SL("Reverse Hyperextension", "reverse-hyperextension");
const SL_DONKEY = SL("Donkey Kicks", "donkey-kicks");
const SL_CABLE_KICK = SL("Cable Glute Kickback", "cable-glute-kickback");

/** Shoulders on the floor, feet flat: the shoulders stay put as the hips come up `rise` degrees. */
const BRIDGE_SHOULDERS: V = [0, 10.1, -77];
const BRIDGE_LEGS: LegPlant = { ankle: [13, BODY.ankle, 0], pole: [0.08, 1, 0.2] };
const bridgeAt = (rise: number): Pose => {
  const up = rot([0, BODY.torso - BODY.shoulderDrop, 0], [1, 0, 0], -90 - rise);
  return { torso: -90 - rise, head: rise, hip: sub(BRIDGE_SHOULDERS, up), legs: BRIDGE_LEGS, arms: ARMS_LATER };
};
const BRIDGE_RISE = [0, 7, 14, 21, 28];
const handsByHips = (p: Pose): Pose => ({ ...p, arms: { hand: intoTorso(p, [29, 8.2, BRIDGE_SHOULDERS[2] + 59]), pole: [1, 0.2, -0.4] } });
const bridgedAt = (top = 12): NonNullable<Cue["check"]> => (s, t) => {
  if (t !== 1) return undefined;
  const l = s.legs[0]!;
  const thigh = sub(l.mid, l.root);
  const a = deg(mul(s.axes.y, -1), [0, thigh[1], thigh[2]]);
  return a > top ? `hips ${f1(a)}° off the line from shoulders to knees` : undefined;
};
const FLAT_PALMS: [V, V] = [
  [0, -1, 0],
  [0, -1, 0],
];
const gluteBridge: Demo = {
  ...fromKeys(BRIDGE_RISE.map((r) => handsByHips(bridgeAt(r)))),
  prop: "none",
  hands: "open",
  palm: FLAT_PALMS,
  cues: [
    { says: "Lie on your back with your knees bent and your feet flat on the floor.", source: SL_BRIDGE },
    { says: "Tuck your pelvis and lift your hips until your body is in a line from shoulders to knees.", source: SL_BRIDGE, check: bridgedAt() },
    { says: "Squeeze your glutes at the top, then lower.", source: SL_BRIDGE },
  ],
};
/** A straight right leg, `raised` degrees forward from hanging, from the hips up. */
const straightRight = (hip: V, raised: number, x = 11, reach = 84.4): LegPlant => {
  const a = (raised * Math.PI) / 180;
  return { ankle: [x, hip[1] - reach * Math.cos(a), hip[2] + reach * Math.sin(a)], pole: [0, 1, 0.3], pitch: -raised };
};
const singleLegBridge: Demo = {
  ...fromKeys(
    BRIDGE_RISE.map((r) => {
      const p = handsByHips(bridgeAt(r));
      return { ...p, legsR: straightRight(p.hip!, 135 - (17 * r) / 28) };
    }),
  ),
  prop: "none",
  hands: "open",
  freeFoot: true,
  oneSide: true,
  viewFrom: "left",
  palm: FLAT_PALMS,
  cues: [
    { says: "Lie on your back with one foot flat on the floor and the other leg straight.", source: SL_ONE_LEG_BRIDGE, check: (s) => (kneeBendOf(s, 1) > 12 ? `free knee bent ${f1(kneeBendOf(s, 1))}°` : undefined) },
    { says: "Tuck your pelvis and lift your hips until you're in a line from your shoulders to the foot in the air.", source: SL_ONE_LEG_BRIDGE, check: bridgedAt() },
    { says: "Squeeze your glutes at the top, then lower. Do your reps, then switch legs.", source: SL_ONE_LEG_BRIDGE },
  ],
};
const barbellGluteBridge: Demo = {
  ...fromKeys(BRIDGE_RISE.map((r) => ({ ...bridgeAt(r), arms: { hand: [28, 1, 17], pole: [1, 0.2, 0.3] } }))),
  prop: "barbell",
  palm: [
    [0, -0.8, -0.6],
    [0, -0.8, -0.6],
  ],
  cues: [
    { says: "Lie on your back, knees bent and feet flat, with a padded bar across your hips. Steady it with your hands.", source: SL_HIP_THRUST },
    { says: "Drive your hips up until your body is in a line from shoulders to knees.", source: SL_BRIDGE, check: bridgedAt() },
    { says: "Squeeze your glutes at the top, then lower with control.", source: SL_BRIDGE },
  ],
};

/** `hang` with the hips as high as a planted leg bent `knee` degrees lets them be. */
const hangOver = (o: Omit<Parameters<typeof hang>[0], "hipY">, knee: number): Pose => {
  const z = o.grip[2] + o.ahead - (BODY.torso - BODY.shoulderDrop) * Math.sin((o.lean * Math.PI) / 180);
  const x = o.legs.ankle[0] - BODY.hipSpan;
  const leg = Math.sqrt(BODY.thigh ** 2 + BODY.shin ** 2 + 2 * BODY.thigh * BODY.shin * Math.cos((knee * Math.PI) / 180));
  return hang({ ...o, hipY: BODY.ankle + Math.sqrt(leg * leg - x * x - (z - o.legs.ankle[2]) ** 2) });
};
const stiffBarbell: Demo = {
  start: hang({ lean: 4, head: -4, grip: [22, 0, 10], ahead: -12, hipY: 90.5, legs: RDL_LEGS }),
  via: [
    hang({ lean: 30, head: -10, grip: [22, 0, 7], ahead: 0, hipY: 89, legs: RDL_LEGS }),
    hangOver({ lean: 58, head: -14, grip: [22, 0, 6.5], ahead: 3, legs: RDL_LEGS }, 11),
  ],
  end: hangOver({ lean: 88, head: -18, grip: [22, 0, 7], ahead: 3, legs: RDL_LEGS }, 12),
  prop: "barbell",
  palm: [
    [0, 0, -1],
    [0, 0, -1],
  ],
  cues: [
    { says: "Stand with your feet about shoulder width apart and the bar over the middle of your feet.", source: SL_STIFF },
    { says: "Keep your back straight and a slight bend in your knees.", source: SL_STIFF, check: slightKnees },
    { says: "Lower the bar toward the floor with your legs almost straight, then stand back up.", source: SL_STIFF, check: (s, t) => (t === 1 && barAt(s)[1] > 30 ? `bar ${f1(barAt(s)[1])} up at the bottom` : undefined) },
  ],
};
const stiffDumbbell: Demo = {
  start: hang({ lean: 4, head: -4, grip: [19, 0, 17], ahead: -17.5, hipY: 90.5, legs: RDL_LEGS }),
  via: [
    hang({ lean: 30, head: -10, grip: [19, 0, 11], ahead: -3, hipY: 89, legs: RDL_LEGS }),
    hang({ lean: 58, head: -14, grip: [19, 0, 11], ahead: 0, hipY: 87, legs: RDL_LEGS }),
  ],
  end: hang({ lean: 82, head: -18, grip: [19, 0, 11], ahead: 0, hipY: 84, legs: RDL_LEGS }),
  prop: "dumbbells",
  palm: [
    [0, 0, -1],
    [0, 0, -1],
  ],
  cues: [
    { says: "Stand with the dumbbells in front of your thighs, your knees almost straight.", source: SL_DB_STIFF, check: slightKnees },
    { says: "Brace and hinge at your hips, lowering the dumbbells as far as you can without rounding your back.", source: SL_DB_STIFF, check: (s, t) => (t === 1 && leanOf(s) < 65 ? `torso only ${f1(leanOf(s))}° over` : undefined) },
    { says: "Come back up. The dumbbells don't have to touch the floor.", source: SL_DB_STIFF },
  ],
};
const oneLegDeadlift: Demo = {
  ...fromKeys(
    [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1].map((k) => {
      const lean = 5 + 71 * k;
      const p = hangOver({ lean, head: -4 - 12 * k, grip: [27 - 6 * k, 0, 6 + 5 * k], ahead: -5 + 5 * k, legs: { ankle: [7, BODY.ankle, 0], pole: [0.1, 0, 1] } }, 24 + 2 * k);
      return { ...p, legsR: { ...straightRight(p.hip!, -(17 + 56 * k), 10), pole: [0, -0.3, 1] as V, pitch: 17 + 56 * k } };
    }),
  ),
  prop: "kettlebell-carry-right",
  freeFoot: true,
  oneSide: true,
  viewFrom: "left",
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Stand on one leg with the knee slightly bent, the kettlebell in the opposite hand.", source: SL_ONE_LEG_DL, check: slightKnees },
    { says: "Hinge at your hips with your back straight, letting the free leg go straight back.", source: SL_ONE_LEG_DL, check: (s) => (kneeBendOf(s, 1) > 12 ? `free knee bent ${f1(kneeBendOf(s, 1))}°` : undefined) },
    { says: "Lower the kettlebell as far as you can without touching the floor, then come back up.", source: SL_ONE_LEG_DL, check: (s, t) => (t === 1 && leanOf(s) < 65 ? `torso only ${f1(leanOf(s))}° over` : undefined) },
    { says: "Do your reps, then switch sides.", source: SL_ONE_LEG_DL },
  ],
};

const oneArmSwing: Demo = (() => {
  const at = (lean: number, head: number, hip: V, left: V, right: V): Pose => ({
    torso: lean,
    head,
    hip,
    arms: armToward(lean, hip, left, [0.5, 0, -1]),
    armsR: armToward(lean, hip, right, [0.6, 0, -1]),
    legs: { ankle: [24, BODY.ankle, 0], pole: [0.35, 0, 1] },
  });
  return {
    start: at(SWING_HIKE.lean, -34, [0, SWING_HIKE.hip[1], SWING_HIKE.hip[2]], [1, 49, -12], [46, 60, 6]),
    end: at(0, 0, [0, 89.5, SWING_TOP.hip[2]], [2, 126, 60], [30, 76, -6]),
    prop: "kettlebell-swing-left",
    viewFrom: "left",
    palm: [
      [-0.3, 0, -1],
      [-0.3, -1, 0],
    ],
    cues: [
      { says: "Stand with your feet wide and hold the kettlebell in one hand.", source: SL_ONE_ARM_SWING },
      { says: "Swing it back between your legs, bending your knees only slightly.", source: SL_ONE_ARM_SWING, check: (s, t) => (t === 0 && s.arms[0]!.tip[2] > s.legs[0]!.mid[2] ? "handle in front of the knees" : undefined) },
      {
        says: "Drive your hips forward to swing it up to about chest height, your arm straight.",
        source: SL_ONE_ARM_SWING,
        check: (s, t) => {
          if (elbowBend(s) > 15) return `elbow bent ${f1(elbowBend(s))}°`;
          const over = s.arms[0]!.tip[1] - s.arms[0]!.root[1];
          return t === 1 && Math.abs(over) > 20 ? `hand ${f1(over)} from shoulder height` : undefined;
        },
      },
      { says: "Do your reps, then switch hands.", source: SL_ONE_ARM_SWING },
    ],
  };
})();

const GHR_KNEE: V = [0, 72, 0];
/** Straight from the knees up, `lean` degrees forward, the shins level behind them. */
const ghrAt = (lean: number): Pose => ({
  torso: lean,
  head: 0,
  hip: add(GHR_KNEE, rot([0, BODY.thigh, 0], [1, 0, 0], lean)),
  legs: { flex: 0, abd: 0, knee: 90 - lean, ankle: 0 },
  arms: CROSSED,
  armsR: CROSSED_OVER,
});
const straightToKnees = (s: Skeleton) => {
  const l = s.legs[0]!;
  const a = deg(mul(s.axes.y, -1), sub(l.mid, l.root));
  return a > 8 ? `hips bent ${f1(a)}°` : undefined;
};
const gluteHamRaise: Demo = (() => {
  const start = ghrAt(2);
  const map = inFrame(start);
  const s = skeleton(start);
  const foot = s.legs[0]!.end;
  return {
    ...fromKeys([2, 18, 34, 50, 65, 80].map(ghrAt)),
    frame: "pose",
    prop: "none",
    gear: [
      { kind: "block", at: map([0, GHR_KNEE[1] - 9.6, -6]), size: [40, 7, 20] },
      { kind: "block", at: map([0, foot[1] - 4, foot[2] - 9.5]), size: [40, 34, 3] },
      ...[1, -1].map((side): Gear => ({ kind: "block", at: map([0, foot[1] + side * 10.5, foot[2] + 7]), size: [40, 9, 9] })),
      { kind: "block", at: map([0, (GHR_KNEE[1] - 12) / 2, -6]), size: [8, GHR_KNEE[1] - 12, 8] },
      { kind: "block", at: map([0, (foot[1] - 21) / 2, foot[2] - 9.5]), size: [8, foot[1] - 21, 8] },
      { kind: "block", at: map([0, 2, (foot[2] - 13) / 2]), size: [30, 4, -foot[2] + 24] },
    ],
    palm: [
      [0, 0, -1],
      [0, 0, -1],
    ],
    cues: [
      { says: "Kneel on the pad with your feet against the footplate, arms across your chest or at your sides.", source: SL_GHR },
      { says: "Keep your body straight from your knees to your head.", source: SL_GHR, check: straightToKnees },
      { says: "Lower yourself until you're almost level with the floor, then come back up.", source: SL_GHR, check: (s, t) => (t === 1 && (leanOf(s) < 75 || leanOf(s) > 92) ? `torso ${f1(leanOf(s))}° over` : undefined) },
    ],
  };
})();

const NORDIC_KNEE: V = [0, 10.6, -1.5];
const nordicAt = (lean: number): Pose => ({
  torso: lean,
  head: -lean / 6,
  hip: add(NORDIC_KNEE, rot([0, 42.4, 0], [1, 0, 0], lean)),
  legs: { ankle: KNEEL_LEGS.ankle, pole: [0.05, -1, 0.35], pitch: 75 },
  arms: { hand: [27, 36, 15], pole: [0.8, -0.8, -0.5] },
});
const nordicCurl: Demo = {
  ...fromKeys([0, 0.2, 0.4, 0.6, 0.8, 1].map((k) => nordicAt(1 + 82 * k))),
  frame: "pose",
  prop: "none",
  hands: "open",
  gear: [{ kind: "roller", at: [-11, 29, 4], radius: 5, width: 44 }],
  palm: [
    [0, 0, 1],
    [0, -1, 0],
  ],
  cues: [
    { says: "Kneel with your feet held down by a partner or something heavy.", source: SL_NORDIC },
    { says: "Lower yourself as slowly as you can, keeping your hips straight.", source: SL_NORDIC, check: straightToKnees },
    { says: "Catch yourself with your hands when your chest reaches the floor.", source: SL_NORDIC, check: (s, t) => (t === 1 && leanOf(s) < 75 ? `torso only ${f1(leanOf(s))}° over` : undefined) },
    { says: "Push yourself back up with your arms.", source: SL_NORDIC },
  ],
};

const reverseHyper: Demo = (() => {
  const at = (under: number): Pose => ({
    torso: 87,
    head: -20,
    hip: [0, 102, 0],
    legs: { flex: 87 - under, abd: 2, knee: 4, ankle: -15 },
    arms: { abd: 22, flex: 95, turn: 0, elbow: 55 },
  });
  const start = at(6);
  const s = skeleton(start);
  const grip = add(s.arms[0]!.tip, [0, 5.8, 21.7]); // where the model's fists are, held by the hips
  const front = (k: number): V => [-BODY.hipSpan, s.hip[1] - CHEST + 0.1 + k * 0.05, s.hip[2] + k];
  return {
    ...fromKeys([6, 26, 46, 66, 87].map(at)),
    frame: "hips",
    prop: "none",
    gear: [
      beam(front(22), front(54), 34, 6),
      { kind: "block", at: [-BODY.hipSpan, (s.hip[1] - 20) / 2, 38], size: [8, s.hip[1] - 20, 8] },
      { kind: "block", at: [-BODY.hipSpan, 2, 38], size: [34, 4, 50] },
      { kind: "block", at: [-BODY.hipSpan, grip[1], grip[2]], size: [94, 3, 3] }, // the handles
      { kind: "block", at: [-BODY.hipSpan, grip[1], (38 + grip[2]) / 2], size: [6, 4, grip[2] - 38] },
      { kind: "pad", on: "heels" },
    ],
    palm: [
      [0, 0, 1],
      [0, 0, 1],
    ],
    cues: [
      { says: "Lie face down with your hips at the edge of the pad and hold the handles, your legs hanging together.", source: SL_REVERSE_HYPER, check: (s) => (s.legs[0]!.end[0] - s.legs[1]!.end[0] > 30 ? "legs apart" : undefined) },
      {
        says: "Lift your legs until they're in line with your body.",
        source: SL_REVERSE_HYPER,
        check: (s, t) => (t === 1 && deg(mul(s.axes.y, -1), sub(s.legs[0]!.mid, s.legs[0]!.root)) > 10 ? "legs not in line with the body" : undefined),
      },
      { says: "Squeeze your glutes, then lower your legs slowly.", source: SL_REVERSE_HYPER },
    ],
  };
})();

const ALL_FOURS_LEAN = 83;
const donkeyAt = (thigh: number, knee: number, ankle: number): Pose => {
  const p: Pose = {
    torso: ALL_FOURS_LEAN,
    head: -8,
    hip: [0, 49, 0],
    legs: { flex: ALL_FOURS_LEAN + thigh, abd: 3, knee, ankle },
    legsR: { flex: ALL_FOURS_LEAN, abd: 3, knee: 91, ankle: 70 },
    arms: ARMS_LATER,
  };
  const root = skeleton(p).arms[0]!.root;
  return { ...p, arms: { hand: intoTorso(p, [root[0], root[1] - 61, root[2]]), pole: [0.4, 0, -1] } };
};
const donkeyKick: Demo = {
  ...fromKeys([donkeyAt(9, 99, 50), donkeyAt(-20, 95, 45), donkeyAt(-52, 90, 25), donkeyAt(-84, 86, 10)]),
  frame: "hips",
  prop: "none",
  hands: "flat",
  oneSide: true,
  viewFrom: "left",
  palm: FLAT_PALMS,
  cues: [
    { says: "Kneel on all fours, hands under your shoulders and knees under your hips, back flat.", source: SL_DONKEY, check: (s) => (Math.abs(s.arms[0]!.tip[2] - s.arms[0]!.root[2]) > 5 ? "hands not under the shoulders" : undefined) },
    { says: "Keep the knee bent to about 90° and push that foot up toward the ceiling.", source: SL_DONKEY, check: (s) => (kneeBendOf(s, 0) < 80 || kneeBendOf(s, 0) > 100 ? `knee bent ${f1(kneeBendOf(s, 0))}°` : undefined) },
    { says: "Lower the knee without letting it touch the floor.", source: SL_DONKEY, check: (s, t) => (t === 0 && s.legs[0]!.mid[1] < 6 ? "knee on the floor" : undefined) },
    { says: "Do your reps, then switch legs.", source: SL_DONKEY },
  ],
};

const FIST = 6.3;
/** A bar to hold on to, across two uprights, its middle at `x`. It goes through the fists, which are
 * `FIST` cm above the wrists a pose places (palms down). */
const holdOnTo = (map: (v: V) => V, x: number, y: number, z: number): Gear[] => [
  { kind: "block", at: map([x, y + FIST, z]), size: [52, 3, 3] },
  ...[26, -26].map((d): Gear => ({ kind: "block", at: map([x + d, (y + FIST) / 2, z]), size: [4, y + FIST, 4] })),
];
const cableKickback: Demo = (() => {
  const at = (back: number, lean: number, knee: number): Pose => {
    const p: Pose = { torso: lean, head: -lean / 2, hip: [0, 90.9, -4], legs: { flex: lean - back, abd: 4, knee, ankle: 0 }, legsR: { ankle: [8, BODY.ankle, 0], pole: [0.05, 0, 1] }, arms: ARMS_LATER };
    return { ...p, arms: { hand: intoTorso(p, [17, 108, 50 - 0.26 * (lean - 14)]), pole: [0.6, -1, 0] } };
  };
  const start = at(-22, 14, 40);
  const map = inFrame(start);
  return {
    ...fromKeys([start, at(-10, 16, 44), at(2, 18, 42), at(14, 20, 28), at(40, 24, 12)]),
    frame: "pose",
    prop: "none",
    standsRight: true,
    oneSide: true,
    viewFrom: "left",
    gear: [
      { kind: "cable", pulley: map([9, 12, 72]), grip: "ankle", stack: [0, 0, 1], post: true },
      ...holdOnTo(map, 0, 108, 50),
    ],
    palm: FLAT_PALMS,
    cues: [
      { says: "Strap a low cable to one ankle, face the machine and hold on to it.", source: SL_CABLE_KICK },
      { says: "Brace and push that leg back and up as far as you can without turning your hips.", source: SL_CABLE_KICK, check: (s, t) => (t === 1 && s.legs[0]!.end[2] > s.hip[2] - 40 ? "leg not back" : undefined) },
      { says: "Bring it back with control. Do your reps, then switch legs.", source: SL_CABLE_KICK },
    ],
  };
})();

// --- Legs: imported machines, calves and jumps ----------------------------------------------------

const SL_CABLE_ADDUCTION = SL("Cable Machine Hip Adduction", "cable-machine-hip-adduction");
const SL_STANDING_CURL = SL("Standing Leg Curl", "standing-leg-curl");
const SL_ONE_LEG_EXTENSION = SL("One-Legged Leg Extension", "one-legged-leg-extension");
const SL_PRESS_CALF = SL("Calf Raise in Leg Press", "calf-raise-in-leg-press");
const SL_BB_CALF = SL("Barbell Standing Calf Raise", "barbell-standing-calf-raise");
const REP_DB_CALF = "REP Fitness, Dumbbell Calf Raises: https://repfitness.com/blogs/training/dumbbell-calf-raises";
const SL_BOX_JUMP = SL("Box Jump", "box-jump");
const SL_JUMP_SQUAT = SL("Jump Squat", "jump-squat");
const SL_CLIMBERS = SL("Mountain Climbers", "mountain-climbers");

const STANDING_RIGHT: LegPlant = { ankle: [8, BODY.ankle, 0], pole: [0.05, 0, 1] };
const cableAdduction: Demo = (() => {
  const at = (k: number): Pose => {
    const p: Pose = { torso: 3, head: 0, hip: [0, 91, -1], legs: { flex: 6 + 26 * k, abd: 26 - 38 * k, knee: 14, ankle: 5 }, legsR: STANDING_RIGHT, arms: ARMS_LATER, armsR: ON_HIP };
    return { ...p, arms: { hand: intoTorso(p, [27, 104, 44]), pole: [0.7, -1, 0] } };
  };
  const start = at(0);
  const map = inFrame(start);
  return {
    ...fromKeys([0, 0.25, 0.5, 0.75, 1].map(at)),
    frame: "pose",
    prop: "none",
    standsRight: true,
    oneSide: true,
    viewFrom: "left",
    gear: [{ kind: "cable", pulley: map([88, 12, 4]), grip: "ankle", stack: [1, 0, 0] }, ...holdOnTo(map, 27, 104, 41.6)],
    palm: FLAT_PALMS,
    palmR: ON_HIP_PALM,
    cues: [
      { says: "Stand side-on to a low pulley with the strap round your near ankle, and hold on to the machine.", source: SL_CABLE_ADDUCTION },
      { says: "Keep a slight bend in the free leg and pull it across your body.", source: SL_CABLE_ADDUCTION, check: (s, t) => (t === 1 && s.legs[0]!.end[0] > s.legs[1]!.end[0] ? "leg not across the body" : undefined) },
      { says: "Let it return with control. Do your reps, then switch sides.", source: SL_CABLE_ADDUCTION },
    ],
  };
})();

const standingLegCurl: Demo = (() => {
  const at = (knee: number): Pose => {
    const p: Pose = { torso: 8, head: -4, hip: [0, 90.5, -2], legs: { flex: 6, abd: 2, knee, ankle: -8 }, legsR: STANDING_RIGHT, arms: ARMS_LATER };
    return { ...p, arms: { hand: intoTorso(p, [25, 106, 46]), pole: [0.6, -1, 0] } };
  };
  const start = at(28);
  const map = inFrame(start);
  const knee = skeleton(start).legs[0]!.mid;
  return {
    ...fromKeys([28, 55, 82, 110].map(at)),
    frame: "pose",
    prop: "none",
    standsRight: true,
    oneSide: true,
    viewFrom: "left",
    gear: [
      { kind: "block", at: map([knee[0] + 2, knee[1] + 13, knee[2] + 14.2]), size: [16, 20, 6] },
      { kind: "block", at: map([knee[0] + 2, 57, 46]), size: [8, 114, 8] },
      { kind: "block", at: map([knee[0] + 2, knee[1] + 13, 30]), size: [8, 6, 28] },
      { kind: "block", at: map([0, 106 + FIST, 45.3]), size: [68, 3, 3] },
      { kind: "pad", on: "heelL" },
    ],
    palm: FLAT_PALMS,
    cues: [
      { says: "Stand upright holding the handles, your thigh against the pad and the roller just above your heel.", source: SL_STANDING_CURL, check: upright(20) },
      { says: "Curl your heel up toward your glutes and pause.", source: SL_STANDING_CURL, check: (s, t) => (t === 1 && kneeBendOf(s, 0) < 95 ? `knee bent only ${f1(kneeBendOf(s, 0))}°` : undefined) },
      { says: "Lower it slowly. Do your reps, then switch legs.", source: SL_STANDING_CURL },
    ],
  };
})();

const singleLegExtension: Demo = (() => {
  const start = extPose(88);
  const rest = start.legs;
  return {
    start: { ...start, legsR: rest },
    end: { ...extPose(4), legsR: rest },
    frame: "hips",
    prop: "none",
    oneSide: true,
    viewFrom: "left",
    gear: [...seatWithHandles(start, [-2.7, -7.4], [2.5, 2.5]).gear, { kind: "pad", on: "shinL" }],
    palm: legExtension.palm,
    cues: [
      { says: "Sit with your knee in line with the machine's pivot, the pad on one shin and the other leg relaxed.", source: SL_ONE_LEG_EXTENSION },
      { says: "Grip the handles and pull yourself into the seat, so your hips stay down.", source: AOM_LEG_EXTENSION },
      { says: "Extend the leg until it's straight.", source: SL_ONE_LEG_EXTENSION, check: (s, t) => (t === 1 && kneeBendOf(s, 0) > 10 ? `knee still bent ${f1(kneeBendOf(s, 0))}°` : undefined) },
      { says: "Lower the weight slowly. Do your reps, then switch legs.", source: SL_ONE_LEG_EXTENSION },
    ],
  };
})();

const pressCalf: Demo = (() => {
  const at = (point: number): Pose => ({ ...pressPose(82), legs: { ...pressFeet(82), pitch: -135 + point } });
  const start = at(-16);
  const { gear: seated, map } = seatWithHandles(start, [-5.3, -1.9], [6, 0]);
  const rail = (x: number): Gear => beam(map(add(PRESS_HIP, [x, -30, 10])), map(add(add(PRESS_HIP, [x, -30, 10]), mul(SLED, 118))), 5, 5);
  const pointed = (s: Skeleton) => {
    const l = s.legs[0]!;
    return deg(sub(l.tip, l.end), sub(l.end, l.mid));
  };
  return {
    ...fromKeys([-16, 0, 16, 32].map(at)),
    frame: "hips",
    prop: "none",
    gear: [...seated, { kind: "pad", on: "balls" }, rail(34), rail(-34)],
    palm: legPress.palm,
    cues: [
      { says: "Sit in the leg press with the balls of your feet on the platform's lower edge.", source: SL_PRESS_CALF },
      { says: "Grip the handles and pull up on them, so your hips stay on the seat.", source: AOM_LEG_PRESS },
      { says: "Keep your legs extended but not locked.", source: SL_PRESS_CALF, check: (s) => (kneeBend(s) < 5 || kneeBend(s) > 35 ? `knees bent ${f1(kneeBend(s))}°` : undefined) },
      { says: "Lower your heels as far as you can, then push up as high as you can.", source: SL_PRESS_CALF, check: (s, t) => (t === 1 && pointed(s) > 75 ? `feet still ${f1(pointed(s))}° from the shins' line` : undefined) },
    ],
  };
})();

const freeCalfRaise = (lean: number, arms: (p: Pose) => Pose): Pick<Demo, "start" | "via" | "end" | "frame"> => {
  const at = (pitch: number): Pose => {
    const l = onStep(pitch);
    return arms({ torso: lean, head: -lean / 2, hip: [0, l.ankle[1] + 83.4, -2], legs: l, arms: NO_ARMS });
  };
  return { ...fromKeys([-20, 0, 20, 40].map(at)), frame: "pose" };
};
const barbellCalf = freeCalfRaise(6, placedArms(SQUAT_GRIP));
const barbellCalfRaise: Demo = {
  ...barbellCalf,
  prop: "barbell-back",
  gear: [stepGear(inFrame(barbellCalf.start))],
  palm: backSquat.palm,
  cues: [{ says: "Stand with the bar on your shoulders and your knees straight.", source: SL_BB_CALF }, ...calfCues(SL_BB_CALF)],
};
const smithCalfRaise: Demo = {
  ...barbellCalf,
  prop: "barbell-back",
  gear: [stepGear(inFrame(barbellCalf.start)), { kind: "smith" }],
  palm: backSquat.palm,
  cues: [{ says: "Set a step under the bar and stand on it with the bar on your shoulders.", source: SL_BB_CALF }, ...calfCues(SL_BB_CALF)],
};
const dumbbellCalf = freeCalfRaise(2, armsHanging(28));
const dumbbellCalfRaise: Demo = {
  ...dumbbellCalf,
  prop: "dumbbells",
  gear: [stepGear(inFrame(dumbbellCalf.start))],
  palm: [
    [-1, 0, 0],
    [-1, 0, 0],
  ],
  cues: [
    { says: "Stand with your feet hip width apart, a dumbbell in each hand at your sides.", source: REP_DB_CALF, check: straightArms },
    { says: "Use a step or a plate under your toes for more range.", source: REP_DB_CALF },
    { says: "Keep your knees straight and rise onto your toes.", source: REP_DB_CALF, check: (s, t) => (kneeBend(s) > 25 ? `knees bent ${f1(kneeBend(s))}°` : t === 1 && s.legs[0]!.heel![1] < s.legs[0]!.tip[1] + 8 ? "heels not up" : undefined) },
    { says: "Hold, then lower slowly for 2 to 3 seconds.", source: REP_DB_CALF },
  ],
};

/** A number through the loop: eased from each [moment, value] to the next. */
const through = (keys: [number, number][]) => (t: number) => keys.reduce((v, [at, to], i) => (i ? v + (to - keys[i - 1]![1]) * easeOver(t, keys[i - 1]![0], at) : to), 0);
/** Feet `y` off the ground and `z` ahead, on their toes by `pitch`. */
const jumpFeet = (x: number, y: number, z: number, pitch: number): LegPlant => {
  const a = (pitch * Math.PI) / 180;
  return { ankle: [x, BODY.ankle + y + BODY.ball * Math.sin(a), z + BODY.ball * (1 - Math.cos(a))], pole: [0.18, 0, 1], pitch };
};
/** How far through a flight from `a` to `b`, as a height from 0 up to 1 and back. */
const flightAt = (t: number, a: number, b: number) => {
  const k = (t - a) / (b - a);
  return k <= 0 || k >= 1 ? 0 : 4 * k * (1 - k);
};

const JUMP_AIR: [number, number] = [0.26, 0.44];
const jumpSquat: Demo = (() => {
  const squat = through([[0, 1], [0.06, 1], [0.26, 0], [0.42, 0.12], [0.7, 1], [1, 1]]);
  const toes = through([[0, 0], [0.15, 0], [0.26, 45], [0.35, 52], [0.44, 28], [0.52, 0], [1, 0]]);
  return {
    ...timeline(50, (t) => {
      const k = squat(t);
      const feet = jumpFeet(16, 24 * flightAt(t, ...JUMP_AIR), 0, toes(t));
      return { torso: 4 + 28 * k, head: -4 - 16 * k, hip: [0, feet.ankle[1] + 82.7 - 45 * k, 1 - 18 * k], legs: feet, arms: CROSSED, armsR: CROSSED_OVER };
    }),
    cycle: true,
    frame: "pose",
    prop: "none",
    palm: [
      [0, 0, -1],
      [0, 0, -1],
    ],
    cues: [
      { says: "Squat down with your back straight.", source: SL_JUMP_SQUAT, check: (s, t) => (t === 0 && kneeBend(s) < 90 ? `knees bent only ${f1(kneeBend(s))}°` : undefined) },
      { says: "Drive up and jump.", source: SL_JUMP_SQUAT },
      { says: "Land softly on the balls of your feet and go straight into the next squat.", source: SL_JUMP_SQUAT, check: (s, t) => (t === 0.5 && kneeBend(s) < 15 ? "knees straight on landing" : undefined) },
    ],
  };
})();

const JUMP_TRAVEL = 46;
/** Stepping back down, right foot then left: each foot's height over the box, distance back and tip, then the hips' height, distance back and the lean. */
const DOWN_RIGHT = [
  [0, 0, 0, 89.5, 1, 3],
  [1.5, -2, 3, 87.6, -1, 3.5],
  [4, -6, 7, 85, -2, 4.5],
  [6, -13, 12, 82, -3, 6],
  [6, -22, 18, 79, -4, 8],
  [0, -34, 30, 72, -8, 11],
  [-10, -42, 38, 65, -13, 14],
  [-24, -46, 38, 58.5, -18, 17],
  [-35.5, -46, 22, 53.4, -22.5, 17],
  [-37.6, -46, 9, 51.6, -24.6, 15.3],
  [-STEP_BOX, -46, 0, 50.5, -26, 14],
];
const DOWN_LEFT = [
  [0, 0, 0, 50.5, -26, 14],
  [6, -8, 10, 51, -31, 13],
  [4, -24, 30, 51.5, -36, 11],
  [-12, -38, 35, 52, -40, 8],
  [-28, -45, 22, 51.6, -43, 5],
  [-STEP_BOX, -46, 0, 51.5, -45, 3],
];
const along = (rows: number[][], k: number): number[] => {
  const f = Math.min(1, Math.max(0, k)) * (rows.length - 1);
  const i = Math.min(rows.length - 2, Math.floor(f));
  return rows[i]!.map((v, j) => v + (rows[i + 1]![j]! - v) * (f - i));
};
const boxJump: Demo = (() => {
  const squat = through([[0, 0], [0.09, 0.5], [0.11, 0.5], [0.23, 0.08], [0.3, 0.45], [0.35, 0.4], [0.38, 0.42], [0.48, 0], [1, 0]]);
  const toes = through([[0, 0], [0.09, 0], [0.22, 36], [0.33, 14], [0.36, 10], [0.42, 0], [1, 0]]);
  const swing = through([[0, 0], [0.09, -34], [0.11, -34], [0.28, 72], [0.36, 62], [0.56, 0], [1, 0]]);
  const at = (t: number): Pose => {
    const arms = { abd: 11, flex: swing(t), turn: 0, elbow: 14 };
    if (t < 0.48) {
      const k = squat(t);
      const y = STEP_BOX * easeOver(t, 0.21, 0.3) + 9 * flightAt(t, 0.22, 0.37);
      const z = JUMP_TRAVEL * easeOver(t, 0.22, 0.37);
      const feet = jumpFeet(13, y, z, toes(t));
      return { torso: 3 + 34 * k, head: -3 - 18 * k, hip: [0, feet.ankle[1] + 82.5 - 45 * k, z + 1 - 20 * k], legs: feet, legsR: feet, arms };
    }
    const onBox = jumpFeet(13, STEP_BOX, JUMP_TRAVEL, 0);
    const right = t < 0.73;
    const [y, z, pitch, hy, hz, torso] = right ? along(DOWN_RIGHT, (t - 0.48) / 0.25) : along(DOWN_LEFT, (t - 0.73) / 0.26);
    const moving = { ...jumpFeet(13, STEP_BOX + y!, 0, pitch!) };
    moving.ankle = [13, moving.ankle[1], JUMP_TRAVEL + z!];
    return { torso: torso!, head: -torso! / 2, hip: [0, STEP_BOX + hy!, JUMP_TRAVEL + hz!], legs: right ? onBox : moving, legsR: right ? moving : jumpFeet(13, 0, 0, 0), arms };
  };
  return {
    ...timeline(60, at),
    cycle: true,
    frame: "pose",
    prop: "none",
    gear: [{ kind: "block", at: [-13, STEP_BOX / 2, JUMP_TRAVEL + 9], size: [56, STEP_BOX, 40] }],
    palm: [
      [-1, 0, 0],
      [-1, 0, 0],
    ],
    cues: [
      { says: "Stand in front of the box with your feet about shoulder width apart.", source: SL_BOX_JUMP },
      { says: "Drop into a half squat with your arms back, then swing them forward and jump.", source: SL_BOX_JUMP, check: (s, t) => (t === 0.1 && s.arms[0]!.tip[2] > s.arms[0]!.root[2] - 10 ? "arms not back" : undefined) },
      { says: "Land softly on the box with your knees slightly bent, then stand up.", source: SL_BOX_JUMP, check: (s, t) => (t === 0.4 && kneeBend(s) < 20 ? "knees straight on landing" : undefined) },
      { says: "Step back down, don't jump.", source: SL_BOX_JUMP },
    ],
  };
})();

const CLIMB_LEAN = 84;
/** A leg from tucked under the chest (0) to straight behind (1): the thigh's angle from hanging, the knee and the ankle. */
const CLIMB_LEG = [
  [55, 128, 40],
  [28, 116, 45],
  [0, 104, 50],
  [-32, 70, 30],
  [-55, 34, 12],
  [-69.5, 3, 6],
];
const mountainClimber: Demo = (() => {
  const leg = (k: number) => {
    const [thigh, knee, ankle] = along(CLIMB_LEG, k);
    return { flex: CLIMB_LEAN + thigh!, abd: 2, knee: knee!, ankle: ankle! };
  };
  const left = through([[0, 0], [0.06, 0], [0.44, 1], [0.56, 1], [0.94, 0], [1, 0]]);
  const at = (t: number): Pose => {
    const p: Pose = { torso: CLIMB_LEAN, head: -12, hip: [0, 49.6, 0], legs: leg(left(t)), legsR: leg(1 - left(t)), arms: ARMS_LATER };
    const root = skeleton(p).arms[0]!.root;
    return { ...p, arms: { hand: intoTorso(p, [root[0], root[1] - 61, root[2]]), pole: [0.4, 0, -1] } };
  };
  return {
    ...timeline(40, at),
    cycle: true,
    frame: "hips",
    prop: "none",
    hands: "flat",
    palm: FLAT_PALMS,
    cues: [
      { says: "Start in a push-up position, hands about shoulder width apart and your back flat.", source: SL_CLIMBERS, check: (s) => (Math.abs(s.arms[0]!.tip[2] - s.arms[0]!.root[2]) > 6 ? "hands not under the shoulders" : undefined) },
      { says: "Drive one knee toward your chest, then switch legs, one after the other.", source: SL_CLIMBERS, check: (s, t) => (t === 0 && s.legs[0]!.mid[2] < s.hip[2] + 20 ? "knee not under the chest" : undefined) },
      { says: "Keep your hips down.", source: SL_CLIMBERS, check: (s) => (s.hip[1] > s.arms[0]!.root[1] ? "hips above the shoulders" : undefined) },
    ],
  };
})();

/** The demos in the batches they were posed and reviewed in: the contact sheet draws one image
 * per batch (`npm run poses:sheet -- <batch>`). A new batch gets its own key. */
// --- Cardio: jumping jacks ------------------------------------------------------------------------

const LIFE_JACK = "Experience Life, How to Do Jumping Jacks: https://experiencelife.lifetime.life/article/break-it-down-the-jumping-jack/";
const NASM_JACK = "NASM, Jumping Jacks: https://www.nasm.org/resource-center/exercise-library/jumping-jacks";
/** One jack is half the loop: feet out over the first flight, back in over the second. */
const JACK_OUT: [number, number] = [0.17, 0.33];
const JACK_IN: [number, number] = [0.67, 0.83];
const jumpingJack: Demo = (() => {
  const dip = through([[0, 0.8], [0.1, 5], [0.17, 0.8], [0.33, 1], [0.42, 5], [0.5, 2.5], [0.6, 5], [0.67, 0.8], [0.83, 1], [0.92, 5], [1, 0.8]]);
  const toes = through([[0, 0], [0.06, 0], [0.18, 20], [0.32, 20], [0.45, 0], [0.55, 0], [0.68, 20], [0.82, 20], [0.95, 0], [1, 0]]);
  const at = (t: number): Pose => {
    const u = (t * 2) % 1;
    const wide = easeOver(u, ...JACK_OUT) - easeOver(u, ...JACK_IN);
    const legs = jumpFeet(8 + 20 * wide, 6 * (flightAt(u, ...JACK_OUT) + flightAt(u, ...JACK_IN)), 0, toes(u));
    const k = dip(u);
    const across = legs.ankle[0] - BODY.hipSpan;
    const up = (1 - Math.cos(2 * Math.PI * u)) / 2;
    return {
      torso: 2 + k / 3,
      head: -2,
      hip: [0, legs.ankle[1] + Math.sqrt((83.5 - k) ** 2 - across ** 2), -k / 3],
      legs,
      arms: { abd: 10 + 152 * up, flex: 4, turn: 0, elbow: 14 },
    };
  };
  return {
    ...timeline(80, at),
    cycle: true,
    frame: "pose",
    prop: "none",
    hands: "open",
    palm: [
      [-1, 0, 0.2],
      [-0.6, 0, 1],
      [-1, 0, 0.2],
      [-0.6, 0, 1],
      [-1, 0, 0.2],
    ],
    cues: [
      { says: "Stand tall with your feet together and your arms at your sides.", source: NASM_JACK, check: (s, t) => (t === 0 && (s.arms[0]!.tip[1] > s.hip[1] || s.legs[0]!.end[0] > 12) ? "not standing with feet together, arms down" : undefined) },
      {
        says: "Jump your feet out a little wider than your shoulders as your arms go overhead, then jump back in as they come down.",
        source: LIFE_JACK,
        check: (s, t) => {
          if (t !== 0.25 && t !== 0.75) return undefined;
          if (s.legs[0]!.end[0] < BODY.shoulderSpan + 4) return "feet not wider than the shoulders";
          return s.arms[0]!.tip[1] < s.head[1] ? "hands not overhead" : undefined;
        },
      },
      { says: "Keep your body upright, shoulders over your hips.", source: LIFE_JACK, check: upright(8) },
      { says: "Land softly with your knees a little bent, never locked.", source: NASM_JACK, check: (s) => (kneeBend(s) < 5 ? `knee bent only ${f1(kneeBend(s))}°` : undefined) },
    ],
  };
})();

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
  press: {
    "Bench Press": benchPress,
    "Incline Bench Press": inclineBenchPress,
    "Decline Bench Press": declineBenchPress,
    "Close-Grip Bench Press": closeGripBenchPress,
    "Dumbbell Bench Press": dumbbellBenchPress,
    "Incline Dumbbell Press": inclineDumbbellPress,
    "Overhead Press": overheadPress,
    "Dumbbell Shoulder Press": dumbbellShoulderPress,
    "Arnold Press": arnoldPress,
    "Push-Up": pushUp,
    "Kettlebell Press": kettlebellPress,
  },
  arms: {
    "Barbell Curl": barbellCurl,
    "EZ-Bar Curl": ezBarCurl,
    "Dumbbell Curl": dumbbellCurl,
    "Hammer Curl": hammerCurl,
    "Concentration Curl": concentrationCurl,
    "Skull Crusher": skullCrusher,
    "Overhead Triceps Extension": overheadTricepsExtension,
    "Triceps Kickback": tricepsKickback,
  },
  raises: {
    "Barbell Shrug": barbellShrug,
    "Dumbbell Shrug": dumbbellShrug,
    "Dumbbell Fly": dumbbellFly,
    "Front Raise": frontRaise,
    "Rear Delt Fly": rearDeltFly,
    "Dumbbell Row": dumbbellRow,
    "Dumbbell Pullover": dumbbellPullover,
  },
  pulls: {
    "Pull-Up": pullUp,
    "Chin-Up": chinUp,
    "Inverted Row": invertedRow,
    "Hanging Leg Raise": hangingLegRaise,
    "Dead Hang": deadHang,
  },
  cables: {
    "Seated Cable Row": seatedCableRow,
    "Straight-Arm Pulldown": straightArmPulldown,
    "Face Pull": facePull,
    "Cable Lateral Raise": cableLateralRaise,
    "Cable Fly": cableFly,
    "Cable Crossover": cableCrossover,
    "Triceps Pushdown": tricepsPushdown,
    "Overhead Cable Triceps Extension": overheadCableTricepsExtension,
    "Cable Curl": cableCurl,
  },
  core: {
    "Cable Crunch": cableCrunch,
    "Cable Woodchopper": cableWoodchopper,
    "Sit-Up": sitUp,
    Plank: plank,
    "Side Plank": sidePlank,
    "Farmer's Carry": farmersCarry,
    "Suitcase Carry": suitcaseCarry,
    "Wall Ball": wallBall,
  },
  machines: {
    "Leg Press": legPress,
    "Hack Squat": hackSquat,
    "Leg Extension": legExtension,
    "Seated Leg Curl": seatedLegCurl,
    "Lying Leg Curl": lyingLegCurl,
    "Standing Calf Raise": standingCalfRaise,
    "Seated Calf Raise": seatedCalfRaise,
    "Hip Abductor": hipAbductor,
    "Hip Adductor": hipAdductor,
    "Glute Kickback Machine": gluteKickbackMachine,
    "Chest Press Machine": chestPressMachine,
    "Smith Machine Bench Press": smithBenchPress,
    "Pec Deck": pecDeck,
    "Shoulder Press Machine": shoulderPressMachine,
    "Reverse Pec Deck": reversePecDeck,
    "Lat Pulldown": latPulldown,
    "Seated Row Machine": seatedRowMachine,
    "T-Bar Row": tBarRow,
    "Assisted Pull-Up": assistedPullUp,
    "Preacher Curl Machine": preacherCurlMachine,
    Dip: dip,
    "Muscle-Up": muscleUp,
    "Triceps Dip Machine": tricepsDipMachine,
    "Ab Crunch Machine": abCrunchMachine,
  },
  chest: {
    "Wide-Grip Barbell Bench Press": wideGripBenchPress,
    "Wide-Grip Decline Barbell Bench Press": wideGripDeclineBenchPress,
    "Front Raise and Pullover": frontRaiseAndPullover,
    "Wide-Grip Decline Barbell Pullover": wideDeclinePullover,
    "Bent-Arm Dumbbell Pullover": bentArmPullover,
    "Around the Worlds": aroundTheWorlds,
  },
  "chest-dumbbells": {
    "Decline Dumbbell Bench Press": declineDumbbellPress,
    "Neutral-Grip Dumbbell Bench Press": neutralGripPress,
    "Neutral-Grip Incline Dumbbell Press": neutralGripInclinePress,
    "One-Arm Dumbbell Bench Press": oneArmDumbbellPress,
    "Decline Dumbbell Fly": declineDumbbellFly,
    "Incline Dumbbell Fly": inclineDumbbellFly,
    "Incline Dumbbell Twist Fly": inclineTwistFly,
    "One-Arm Flat Bench Dumbbell Fly": oneArmDumbbellFly,
  },
  "chest-cables": {
    "Standing Cable Chest Press": standingCablePress,
    "Cable Chest Press": seatedCablePress,
    "Incline Cable Chest Press": inclineCablePress,
    "Flat Bench Cable Fly": flatCableFly,
    "Incline Cable Fly": inclineCableFly,
    "Low Cable Crossover": lowCableCrossover,
    "Single-Arm Cable Crossover": singleArmCrossover,
    "Cable Iron Cross": cableIronCross,
  },
  "chest-machines": {
    "Smith Machine Incline Bench Press": smithInclinePress,
    // The same lift twice in the catalog.
    "Smith Machine Decline Press": smithDeclinePress,
    "Decline Smith Press": smithDeclinePress,
    "Leverage Incline Chest Press": leverageIncline,
    "Leverage Decline Chest Press": leverageDecline,
  },
  "chest-push-ups": {
    "Decline Push-Up": declinePushUp,
    "Incline Push-Up": inclinePushUp,
    "Wide Incline Push-Up": wideInclinePushUp,
    "Reverse-Grip Incline Push-Up": reverseInclinePushUp,
    "Wide Push-Up": widePushUp,
    "Single-Arm Push-Up": singleArmPushUp,
    "Isometric Wipers": isometricWipers,
    "Suspended Push-Up": suspendedPushUp,
    "Isometric Chest Squeeze": isometricSqueeze,
  },
  "chest-floor-bands": {
    "One-Arm Kettlebell Floor Press": oneArmFloorPress,
    "Extended Range One-Arm Kettlebell Floor Press": extendedFloorPress,
    "Leg-Over Floor Press": legOverFloorPress,
    "Alternating Floor Press": alternatingFloorPress,
    "Band Bench Press": bandBenchPress,
    "Band Crossover": bandCrossover,
    "Svend Press": svendPress,
  },
  "chest-plyo-throws": {
    "Plyo Push-Up": plyoPushUp,
    "Medicine Ball Chest Pass": chestPass,
  },
  "back-pulldowns-cables": {
    "Close-Grip Lat Pulldown": closeGripPulldown,
    "Underhand Cable Pulldown": underhandPulldown,
    "V-Bar Pulldown": vBarPulldown,
    "One-Arm Lat Pulldown": oneArmPulldown,
    "Rope Straight-Arm Pulldown": ropeStraightArmPulldown,
    "Seated One-Arm Cable Row": oneArmCableRow,
    "Kneeling High Pulley Row": kneelingHighRow,
    "Cable Shrug": cableShrug,
  },
  "back-free-weight-rows": {
    "Bent-Over Dumbbell Row": bentDumbbellRow,
    "Bent-Over Dumbbell Row (Palms In)": neutralDumbbellRow,
    "Dumbbell Incline Row": inclineDumbbellRow,
    "One-Arm Kettlebell Row": oneArmKettlebellRow,
    "Two-Arm Kettlebell Row": twoArmKettlebellRow,
    "One-Arm Long Bar Row": oneArmLongBarRow,
    "Bent-Over Two-Arm Long Bar Row": longBarRow,
  },
  "back-pull-ups-straps": {
    "V-Bar Pull-Up": vBarPullUp,
    "Scapular Pull-Up": scapularPullUp,
    "Band-Assisted Pull-Up": bandPullUp,
    "Inverted Row with Straps": strapInvertedRow,
    "Suspended Row": suspendedRow,
  },
  "back-deadlifts-shrugs": {
    "Rack Pull": rackPull,
    "Deficit Deadlift": deficitDeadlift,
    "Behind-the-Back Barbell Shrug": behindShrug,
    "Medicine Ball Slam": slam,
  },
  "back-machines": {
    "Leverage High Row": highRow,
    "Leverage Iso Row": isoRow,
    "Leverage Shrug": leverShrug,
    "Lying T-Bar Row": lyingTBarRow,
    "Smith Machine Bent-Over Row": smithRow,
  },
  "core-floor": {
    Crunch: crunch,
    "Bicycle Crunch": bicycleCrunch,
    "Alternating Heel Touch": heelTouch,
    "Cross-Body Crunch": crossBody,
    "Oblique Crunch": obliqueCrunch,
    "Decline Crunch": declineCrunch,
    "Tuck Crunch": tuckCrunch,
    "Reverse Crunch": reverseCrunch,
    "Dead Bug": deadBug,
    "Flat Bench Lying Leg Raise": benchLegRaise,
    "Leg Pull-In": legPullIn,
    "Seated Flat Bench Leg Pull-In": benchPullIn,
    "Jackknife Sit-Up": jackknife,
    "Side Jackknife": sideJackknife,
    "Russian Twist": russianTwist,
  },
  "core-weights": {
    "Hanging Pike": hangingPike,
    "Captain's Chair Knee Raise": captainsChair,
    "Ab Roller": abRoller,
    "Suspended Fallout": suspendedFallout,
    "Pallof Press": pallofPress,
    "Standing Cable Lift": cableLift,
    "Dumbbell Side Bend": dumbbellSideBend,
    "Kettlebell Windmill": kettlebellWindmill,
    "Landmine 180": landmine180,
  },
  "shoulders-presses": {
    "Seated Barbell Military Press": seatedBarbellPress,
    "Standing Dumbbell Press": standingDumbbellPress,
    "Standing Alternating Dumbbell Press": alternatingDumbbellPress,
    "Standing Palms-In Dumbbell Press": palmsInPress,
    "Dumbbell One-Arm Shoulder Press": oneArmShoulderPress,
    "Two-Arm Kettlebell Military Press": twoKettlebellPress,
    "One-Arm Kettlebell Push Press": kettlebellPushPress,
    "Landmine Linear Jammer": landminePress,
    "Cable Shoulder Press": cableShoulderPress,
    "Band Shoulder Press": bandShoulderPress,
    "Smith Machine Overhead Shoulder Press": smithShoulderPress,
  },
  "shoulders-raises": {
    "Seated Side Lateral Raise": seatedLateralRaise,
    "One-Arm Lateral Raise": oneArmLateralRaise,
    "Dumbbell Scaption": dumbbellScaption,
    "Plate Front Raise": plateFrontRaise,
    "Cable Front Raise": cableFrontRaise,
    "Band Lateral Raise": bandLateralRaise,
    "Bent-Over Cable Lateral Raise": bentCableRaise,
    "Seated Bent-Over Rear Delt Raise": seatedRearRaise,
    "Lying Rear Delt Raise": lyingRearRaise,
    "Cable Rear Delt Fly": cableRearFly,
    "Barbell Rear Delt Row": barbellRearRow,
    "Band Pull Apart": bandPullApart,
    "Dumbbell External Rotation": sideLyingRotation,
    "Cable External Rotation": cableExternal,
    "Cable Internal Rotation": cableInternal,
    "Band External Rotation": bandExternal,
    "Kettlebell Halo": kettlebellHalo,
  },
  "arms-curls": {
    "Alternating Dumbbell Curl": alternatingCurl,
    "Seated Dumbbell Curl": seatedDumbbellCurl,
    "Incline Dumbbell Curl": inclineCurl,
    "Incline Hammer Curl": inclineHammerCurl,
    "Cross-Body Hammer Curl": crossBodyCurl,
    "Zottman Curl": zottmanCurl,
    "Preacher Curl": preacherCurl,
    "Dumbbell Preacher Curl": dumbbellPreacherCurl,
    "Spider Curl": spiderCurl,
    "Reverse Barbell Curl": reverseBarbellCurl,
    "Drag Curl": dragCurl,
    "Cable Rope Hammer Curl": ropeHammerCurl,
    "High Cable Curl": highCableCurl,
    "Standing One-Arm Cable Curl": oneArmCableCurl,
    "Machine Biceps Curl": preacherCurlMachine,
  },
  "arms-triceps": {
    "Rope Triceps Pushdown": ropePushdown,
    "V-Bar Triceps Pushdown": vBarPushdown,
    "Reverse-Grip Triceps Pushdown": reversePushdown,
    "One-Arm Cable Triceps Extension": oneArmPushdown,
    "Lying Dumbbell Triceps Extension": lyingDumbbellExtension,
    "Dumbbell One-Arm Triceps Extension": oneArmOverheadExtension,
    "Standing Overhead Barbell Triceps Extension": standingBarbellExtension,
    "Band Overhead Triceps Extension": bandOverheadExtension,
    "Machine Triceps Extension": tricepsMachine,
    "Tate Press": tatePress,
  },
  "arms-forearms": {
    "Close-Grip Push-Up": closeGripPushUp,
    "Floor Press": floorPressBarbell,
    "Dumbbell Floor Press": floorPressDumbbell,
    "Close-Grip Dumbbell Press": closeDumbbellPress,
    "Smith Machine Close-Grip Bench Press": smithCloseGrip,
    "Seated Palms-Up Barbell Wrist Curl": palmsUpWristCurl,
    "Seated Palms-Down Barbell Wrist Curl": palmsDownWristCurl,
    "Behind-the-Back Barbell Wrist Curl": behindWristCurl,
    "Wrist Roller": wristRoller,
  },
  "legs-squats": {
    "Bodyweight Squat": bodyweightSquat,
    "Dumbbell Squat": dumbbellSquat,
    "Dumbbell Plie Squat": plieSquat,
    "Box Squat": boxSquat,
    "Zercher Squat": zercherSquat,
    "Barbell Hack Squat": barbellHackSquat,
    "Double Kettlebell Front Squat": kettlebellFrontSquat,
    "Kettlebell Pistol Squat": pistolSquat,
    "Belt Squat": beltSquat,
    "Band Squat": bandSquat,
    "Dumbbell Rear Lunge": rearLunge,
    "Dumbbell Step-Up": dumbbellStepUp,
    "Barbell Step-Up": barbellStepUp,
    "Smith Machine Split Squat": smithSplitSquat,
  },
  "legs-hinges": {
    "Glute Bridge": gluteBridge,
    "Single-Leg Glute Bridge": singleLegBridge,
    "Barbell Glute Bridge": barbellGluteBridge,
    "Stiff-Legged Barbell Deadlift": stiffBarbell,
    "Stiff-Legged Dumbbell Deadlift": stiffDumbbell,
    "Kettlebell One-Legged Deadlift": oneLegDeadlift,
    "One-Arm Kettlebell Swing": oneArmSwing,
    "Glute-Ham Raise": gluteHamRaise,
    "Natural Glute-Ham Raise": nordicCurl,
    "Reverse Hyperextension": reverseHyper,
    "Glute Kickback": donkeyKick,
    "Cable Glute Kickback": cableKickback,
  },
  "legs-machines": {
    "Cable Hip Adduction": cableAdduction,
    "Standing Leg Curl": standingLegCurl,
    "Single-Leg Leg Extension": singleLegExtension,
    "Leg Press Calf Raise": pressCalf,
    "Smith Machine Calf Raise": smithCalfRaise,
    "Standing Barbell Calf Raise": barbellCalfRaise,
    "Standing Dumbbell Calf Raise": dumbbellCalfRaise,
    "Front Box Jump": boxJump,
    "Freehand Jump Squat": jumpSquat,
    "Mountain Climber": mountainClimber,
  },
  cardio: {
    "Jumping Jacks": jumpingJack,
  },
};

/** Every demo, by catalog exercise name. */
export const DEMOS: Record<string, Demo> = Object.assign({}, ...Object.values(DEMO_BATCHES));

/** Our own catalog exercises that show steps only, no demo, and why. Every one of our own
 * exercises has a demo or a line here (demos.test.ts checks). An imported one without a demo shows steps
 * only too; it's listed here once that's been decided. */
export const STEPS_ONLY: Record<string, string> = {
  // Set aside for now (Grant, 2026-12-23), on their own card.
  "Chain Press": "chains: too obscure to pose yet",
  "Chain Handle Extension": "chains: too obscure to pose yet",
  "Bench Press with Chains": "chains: too obscure to pose yet",
  "Floor Press with Chains": "chains: too obscure to pose yet",
  "Box Squat with Chains": "chains: too obscure to pose yet",
  "Squat with Chains": "chains: too obscure to pose yet",
  "Deadlift with Chains": "chains: too obscure to pose yet",
  "Sumo Deadlift with Chains": "chains: too obscure to pose yet",
  "Swimming (Backstroke)": "swimming",
  "Swimming (Breaststroke)": "swimming",
  "Swimming (Butterfly)": "swimming",
  "Swimming (Freestyle)": "swimming",
  "Kickboard Swimming": "swimming",
  "Push-Up to Side Plank": "two exercises in one, each with its own demo",
  "Medicine Ball Chest Push (Single Response)": "uncommon, and a throw and a fall in one",
  "Heavy Bag Thrust": "obscure, or a variation of a simpler move",
  "Bodyweight Fly": "obscure, or a variation of a simpler move",
  "Drop Push": "obscure, or a variation of a simpler move",
  "Incline Push-Up Depth Jump": "obscure, or a variation of a simpler move",
  "Clock Push-Up": "obscure, or a variation of a simpler move",
  "Plyo Kettlebell Push-Up": "obscure, or a variation of a simpler move",
  "Medicine Ball Chest Push (Multiple Response)": "obscure, or a variation of a simpler move",
  "Medicine Ball Chest Push from 3-Point Stance": "obscure, or a variation of a simpler move",
  "Medicine Ball Chest Push with Run Release": "obscure, or a variation of a simpler move",
  "Wind Sprints": "a sprint or running drill",
  "Prowler Sprint": "a sprint or running drill",
  "Bench Sprint": "a sprint or running drill",
  "Single-Cone Sprint Drill": "a sprint or running drill",
  "Side Hop-Sprint": "a sprint or running drill",
  "Linear 3-Part Start Technique": "a sprint or running drill",
  "Linear Acceleration Wall Drill": "a sprint or running drill",
  "Moving Claw Series": "a sprint or running drill",
  "Kneeling Arm Drill": "a sprint or running drill",
  "Carioca Quick Step": "a sprint or running drill",
  Cycling: "cardio",
  "Recumbent Bike": "cardio",
  Skating: "cardio",
  "Trail Running / Walking": "cardio",
  "Jump Rope": "cardio",
  "Rowing (On Water)": "cardio",
  "Aqua Jogging": "cardio",
  "Sled Overhead Backward Walk": "needs a sled and walking",
  "Sled Overhead Triceps Extension": "needs a sled and walking",
  "Sled Reverse Fly": "needs a sled and walking",
  "Sled Row": "needs a sled and walking",
  "Partner Back Extension": "needs a second figure",
  "Partner Hamstring Curl": "needs a second figure",
  "Turkish Get-Up": "six stages from lying to standing, the hand and feet on the floor changing on the way: needs multi-stage poses",
  // Cardio stays steps only (Grant, 2026-12-17): a steady rhythm, not a form to copy.
  Treadmill: "cardio",
  "Stationary Bike": "cardio",
  Elliptical: "cardio",
  "Rowing Machine": "cardio",
  "Stair Climber": "cardio",
  "Ski Erg": "cardio",
  "Air Bike": "cardio",
  // The rest of the imported cardio and neck exercises (2026-12-24).
  "Shadow Boxing": "warned about: overuse of the shoulders and arms",
  "Lying Face-Down Plate Neck Resistance": "warned about: the neck",
  "Lying Face-Up Plate Neck Resistance": "warned about: the neck",
  "Seated Head Harness Neck Resistance": "warned about: the neck",
  "Isometric Neck Hold (Front and Back)": "a hold against your own hands: nothing moves to show",
  "Isometric Neck Hold (Sides)": "a hold against your own hands: nothing moves to show",
  "Alternating Kettlebell Row": "obscure, or close to one with a demo",
  "Bent-Arm Barbell Pullover": "obscure, or close to one with a demo",
  "Bent-Over One-Arm Long Bar Row": "obscure, or close to one with a demo",
  "Bodyweight Mid Row": "obscure, or close to one with a demo",
  "Cable Incline Pushdown": "obscure, or close to one with a demo",
  "Calf-Machine Shoulder Shrug": "obscure, or close to one with a demo",
  "Deadlift with Bands": "obscure, or close to one with a demo",
  "Elevated Cable Row": "obscure, or close to one with a demo",
  "Full-Range Lat Pulldown": "obscure, or close to one with a demo",
  "Gironda Sternum Chin-Up": "obscure, or close to one with a demo",
  "Incline Bench Pull": "obscure, or close to one with a demo",
  "London Bridges": "obscure, or close to one with a demo",
  "Lying Cambered Barbell Row": "obscure, or close to one with a demo",
  "Middle Back Shrug": "obscure, or close to one with a demo",
  "Mixed-Grip Chin-Up": "obscure, or close to one with a demo",
  "One-Arm Chin-Up": "obscure, or close to one with a demo",
  "Rack Pull with Bands": "obscure, or close to one with a demo",
  "Reverse Band Deadlift": "obscure, or close to one with a demo",
  "Rocky Pull-Up/Pulldown": "obscure, or close to one with a demo",
  "Seated Good Morning": "obscure, or close to one with a demo",
  "Shotgun Row": "obscure, or close to one with a demo",
  "Side-to-Side Chin-Up": "obscure, or close to one with a demo",
  "Smith Machine Behind-the-Back Shrug": "obscure, or close to one with a demo",
  "Straight-Bar Bench Mid Row": "obscure, or close to one with a demo",
  "Alternating Renegade Row": "compound, explosive or travelling",
  "Medicine Ball Catch and Overhead Throw": "compound, explosive or travelling",
  "Kettlebell Sumo High Pull": "compound, explosive or travelling",
  "Kipping Muscle-Up": "compound, explosive or travelling",
  "Kneeling Single-Arm High Pulley Row": "compound, explosive or travelling",
  "Rope Climb": "compound, explosive or travelling",
  "Behind-the-Neck Lat Pulldown": "often advised against, for the shoulders",
  "Behind-the-Neck Pull-Up": "often advised against, for the shoulders",
  // A source or our own steps warn it's hard on the body, so no demo (Grant, 2026-12-23). He kept
  // Dip and Muscle-Up as exceptions (2026-12-24): popular moves.
  "Barbell Guillotine Bench Press": "warned about: the throat and shoulders",
  "Neck Press": "warned about: the throat and shoulders",
  "Reverse-Grip Barbell Row": "warned about: the wrists, elbows and biceps",
  "Cable Upright Row": "warned about: the shoulders",
  "Barbell Upright Row": "warned about: the shoulders",
  "Standing Dumbbell Upright Row": "warned about: the shoulders",
  "Band Upright Row": "warned about: the shoulders",
  "Smith Machine Upright Row": "warned about: the shoulders",
  "Handstand Push-Up": "warned about: the head",
  "Good Morning": "warned about: the lower back",
  "Stiff-Legged Good Morning": "warned about: the lower back",
  // Core: common moves first (Grant, 2026-12-23).
  "3/4 Sit-Up": "obscure, or close to one with a demo",
  "Advanced Kettlebell Windmill": "obscure, or close to one with a demo",
  "Barbell Rollout": "obscure, or close to one with a demo",
  "Barbell Rollout from Bench": "obscure, or close to one with a demo",
  "Barbell Side Bend": "obscure, or close to one with a demo",
  "Bent-Knee Hip Raise": "obscure, or close to one with a demo",
  "Bottoms-Up": "obscure, or close to one with a demo",
  "Butt-Up": "obscure, or close to one with a demo",
  "Cable Judo Flip": "obscure, or close to one with a demo",
  "Cable Reverse Crunch": "obscure, or close to one with a demo",
  "Cable Russian Twist": "obscure, or close to one with a demo",
  "Cable Seated Crunch": "obscure, or close to one with a demo",
  Cocoon: "obscure, or close to one with a demo",
  "Crunch with Hands Overhead": "obscure, or close to one with a demo",
  "Decline Oblique Crunch": "obscure, or close to one with a demo",
  "Decline Reverse Crunch": "obscure, or close to one with a demo",
  "Double Kettlebell Windmill": "obscure, or close to one with a demo",
  "Elbow to Knee": "obscure, or close to one with a demo",
  "Flat Bench Leg Pull-In": "obscure, or close to one with a demo",
  "Floor Oblique Crunch": "obscure, or close to one with a demo",
  "Frog Sit-Up": "obscure, or close to one with a demo",
  "Janda Sit-Up": "obscure, or close to one with a demo",
  "Kettlebell Figure 8": "obscure, or close to one with a demo",
  "Kettlebell Pass Between the Legs": "obscure, or close to one with a demo",
  "Kneeling Barbell Rollout": "obscure, or close to one with a demo",
  "Kneeling Cable Crunch with Alternating Oblique Twists": "obscure, or close to one with a demo",
  "Medicine Ball Crunch": "obscure, or close to one with a demo",
  "Medicine Ball Full Twist": "obscure, or close to one with a demo",
  "One-Arm High-Pulley Cable Side Bend": "obscure, or close to one with a demo",
  "Otis-Up": "obscure, or close to one with a demo",
  "Pallof Press with Rotation": "obscure, or close to one with a demo",
  "Plate Twist": "obscure, or close to one with a demo",
  "Rope Crunch": "obscure, or close to one with a demo",
  "Seated Barbell Twist": "obscure, or close to one with a demo",
  "Seated Leg Tuck": "obscure, or close to one with a demo",
  "Smith Machine Hip Raise": "obscure, or close to one with a demo",
  "Spell Caster": "obscure, or close to one with a demo",
  "Spider Crawl": "obscure, or close to one with a demo",
  "Standing Rope Crunch": "obscure, or close to one with a demo",
  "Suspended Reverse Crunch": "obscure, or close to one with a demo",
  "Weighted Sit-Up with Band": "obscure, or close to one with a demo",
  "Bent Press": "compound, explosive or travelling",
  "Gorilla Chin-Up Crunch": "compound, explosive or travelling",
  "One-Arm Medicine Ball Slam": "compound, explosive or travelling",
  "Press Sit-Up": "compound, explosive or travelling",
  "Sledgehammer Swing": "compound, explosive or travelling",
  "Supine One-Arm Overhead Throw": "compound, explosive or travelling",
  "Supine Two-Arm Overhead Throw": "compound, explosive or travelling",
  // Shoulders: common moves first (Grant, 2026-12-23).
  "Alternating Cable Shoulder Press": "obscure, or close to one with a demo",
  "Alternating Deltoid Raise": "obscure, or close to one with a demo",
  "Alternating Kettlebell Press": "obscure, or close to one with a demo",
  "Anti-Gravity Press": "obscure, or close to one with a demo",
  "Band Back Fly": "obscure, or close to one with a demo",
  "Band Internal Rotation": "obscure, or close to one with a demo",
  "Barbell Incline Shoulder Raise": "obscure, or close to one with a demo",
  "Bent-Over Dumbbell Rear Delt Raise with Head on Bench": "obscure, or close to one with a demo",
  "Bradford Press": "obscure, or close to one with a demo",
  "Cable Rope Rear Delt Row": "obscure, or close to one with a demo",
  "Cable Seated Lateral Raise": "obscure, or close to one with a demo",
  "Double Kettlebell Push Press": "obscure, or close to one with a demo",
  "Dumbbell Incline Shoulder Raise": "obscure, or close to one with a demo",
  "Dumbbell Lying One-Arm Rear Lateral Raise": "obscure, or close to one with a demo",
  "Dumbbell Lying Rear Lateral Raise": "obscure, or close to one with a demo",
  "Dumbbell One-Arm Upright Row": "obscure, or close to one with a demo",
  "Dumbbell Power Partial": "obscure, or close to one with a demo",
  "Dumbbell Raise": "obscure, or close to one with a demo",
  "Dumbbell See-Saw Press": "obscure, or close to one with a demo",
  "Front Incline Dumbbell Raise": "obscure, or close to one with a demo",
  "Iron Cross": "obscure, or close to one with a demo",
  "Kettlebell Arnold Press": "obscure, or close to one with a demo",
  "Kettlebell Pirate Ship": "obscure, or close to one with a demo",
  "Kettlebell Seated Press": "obscure, or close to one with a demo",
  "Kettlebell Seesaw Press": "obscure, or close to one with a demo",
  "Low Pulley Row to Neck": "obscure, or close to one with a demo",
  "Lying One-Arm Lateral Raise": "obscure, or close to one with a demo",
  "One-Arm Incline Lateral Raise": "obscure, or close to one with a demo",
  "One-Arm Kettlebell Military Press to the Side": "obscure, or close to one with a demo",
  "One-Arm Kettlebell Para Press": "obscure, or close to one with a demo",
  "Plate Car Driver": "obscure, or close to one with a demo",
  "Seated Cable Shoulder Press": "obscure, or close to one with a demo",
  "Single Dumbbell Raise": "obscure, or close to one with a demo",
  "Single-Arm Linear Jammer": "obscure, or close to one with a demo",
  "Smith Machine Incline Shoulder Raise": "obscure, or close to one with a demo",
  "Smith Machine One-Arm Upright Row": "obscure, or close to one with a demo",
  "Standing Bradford Press": "obscure, or close to one with a demo",
  "Standing Palm-In One-Arm Dumbbell Press": "obscure, or close to one with a demo",
  "Straight Raise on Incline Bench": "obscure, or close to one with a demo",
  "Two-Dumbbell Front Raise": "obscure, or close to one with a demo",
  "Backward Medicine Ball Throw": "compound, explosive or travelling",
  "Barbell Front Raise to Overhead": "compound, explosive or travelling",
  "Battling Ropes": "compound, explosive or travelling",
  "Cuban Press": "compound, explosive or travelling",
  "Double Kettlebell Jerk": "compound, explosive or travelling",
  "Double Kettlebell Snatch": "compound, explosive or travelling",
  "Dumbbell Front Raise to Overhead": "compound, explosive or travelling",
  "Kettlebell Halo with Overhead Extension": "compound, explosive or travelling",
  "Kettlebell Thruster": "compound, explosive or travelling",
  "Lateral to Front Raise": "compound, explosive or travelling",
  "Medicine Ball Return Push": "compound, explosive or travelling",
  "Medicine Ball Scoop Throw": "compound, explosive or travelling",
  "One-Arm Kettlebell Clean and Jerk": "compound, explosive or travelling",
  "One-Arm Kettlebell Jerk": "compound, explosive or travelling",
  "One-Arm Kettlebell Snatch": "compound, explosive or travelling",
  "One-Arm Kettlebell Split Jerk": "compound, explosive or travelling",
  "One-Arm Kettlebell Split Snatch": "compound, explosive or travelling",
  "Reverse Fly with External Rotation": "compound, explosive or travelling",
  "Standing Two-Arm Overhead Throw": "compound, explosive or travelling",
  "Turkish Get-Up (Squat Style)": "compound, explosive or travelling",
  "Two-Arm Kettlebell Clean": "compound, explosive or travelling",
  "Two-Arm Kettlebell Jerk": "compound, explosive or travelling",
  "Behind-the-Neck Press": "behind the neck",
  "JM Press": "warned about: hard on the body",
  "Triceps Dip": "warned about: hard on the body",
  "Bench Dip": "warned about: hard on the body",
  "Ring Dip": "warned about: hard on the body",
  // Arms: common moves first (Grant, 2026-12-23).
  "Alternating Hammer Curl": "obscure, or close to one with a demo",
  "Alternating Incline Dumbbell Curl": "obscure, or close to one with a demo",
  "Band Skull Crusher": "obscure, or close to one with a demo",
  "Barbell Wrist Rotation": "obscure, or close to one with a demo",
  "Board Press": "obscure, or close to one with a demo",
  "Body Triceps Press": "obscure, or close to one with a demo",
  "Body-Up": "obscure, or close to one with a demo",
  "Cable Incline Triceps Extension": "obscure, or close to one with a demo",
  "Cable Lying Triceps Extension": "obscure, or close to one with a demo",
  "Cable Preacher Curl": "obscure, or close to one with a demo",
  "Cable Wrist Curl": "obscure, or close to one with a demo",
  "Close-Grip EZ-Bar Curl": "obscure, or close to one with a demo",
  "Close-Grip EZ-Bar Curl with Band": "obscure, or close to one with a demo",
  "Close-Grip EZ-Bar Press": "obscure, or close to one with a demo",
  "Close-Grip Incline Push-Up": "obscure, or close to one with a demo",
  "Close-Grip Push-Up Off of a Dumbbell": "obscure, or close to one with a demo",
  "Close-Grip Standing Barbell Curl": "obscure, or close to one with a demo",
  "Decline Dumbbell Triceps Extension": "obscure, or close to one with a demo",
  "Decline EZ-Bar Triceps Extension": "obscure, or close to one with a demo",
  "Dumbbell Lying Pronation": "obscure, or close to one with a demo",
  "Dumbbell Lying Supination": "obscure, or close to one with a demo",
  "Dumbbell Prone Incline Curl": "obscure, or close to one with a demo",
  "Finger Curl": "obscure, or close to one with a demo",
  "Flexor Incline Dumbbell Curl": "obscure, or close to one with a demo",
  "Incline Barbell Triceps Extension": "obscure, or close to one with a demo",
  "Incline Inner Biceps Curl": "obscure, or close to one with a demo",
  "Kettlebell Overhead Triceps Extension": "obscure, or close to one with a demo",
  "Kneeling Cable Triceps Extension": "obscure, or close to one with a demo",
  "Low Cable Triceps Extension": "obscure, or close to one with a demo",
  "Lying Barbell Triceps Extension Behind the Head": "obscure, or close to one with a demo",
  "Lying Cable Curl": "obscure, or close to one with a demo",
  "Lying Close-Grip Bar Curl on High Pulley": "obscure, or close to one with a demo",
  "Lying Close-Grip Barbell Triceps Press to Chin": "obscure, or close to one with a demo",
  "Lying High Bench Barbell Curl": "obscure, or close to one with a demo",
  "Lying Incline Barbell Curl": "obscure, or close to one with a demo",
  "Lying Supine Dumbbell Curl": "obscure, or close to one with a demo",
  "One-Arm Dumbbell Preacher Curl": "obscure, or close to one with a demo",
  "One-Arm Floor Press": "obscure, or close to one with a demo",
  "One-Arm Pronated Dumbbell Triceps Extension": "obscure, or close to one with a demo",
  "One-Arm Supinated Dumbbell Triceps Extension": "obscure, or close to one with a demo",
  "Overhead Cable Curl": "obscure, or close to one with a demo",
  "Palms-Down Dumbbell Wrist Curl Over a Bench": "obscure, or close to one with a demo",
  "Palms-Down Wrist Curl Over a Bench": "obscure, or close to one with a demo",
  "Palms-Up Barbell Wrist Curl Over a Bench": "obscure, or close to one with a demo",
  "Palms-Up Dumbbell Wrist Curl Over a Bench": "obscure, or close to one with a demo",
  "Pin Press": "obscure, or close to one with a demo",
  "Plate Pinch": "obscure, or close to one with a demo",
  "Preacher Hammer Dumbbell Curl": "obscure, or close to one with a demo",
  "Pronated-Grip Dumbbell Triceps Extension": "obscure, or close to one with a demo",
  "Reverse Band Bench Press": "obscure, or close to one with a demo",
  "Reverse Cable Curl": "obscure, or close to one with a demo",
  "Reverse EZ-Bar Preacher Curl": "obscure, or close to one with a demo",
  "Reverse Plate Curl": "obscure, or close to one with a demo",
  "Reverse Triceps Bench Press": "obscure, or close to one with a demo",
  "Seated Bent-Over One-Arm Dumbbell Triceps Extension": "obscure, or close to one with a demo",
  "Seated Bent-Over Two-Arm Dumbbell Triceps Extension": "obscure, or close to one with a demo",
  "Seated Close-Grip Concentration Barbell Curl": "obscure, or close to one with a demo",
  "Seated Dumbbell Inner Biceps Curl": "obscure, or close to one with a demo",
  "Seated Dumbbell Palms-Down Wrist Curl": "obscure, or close to one with a demo",
  "Seated Dumbbell Palms-Up Wrist Curl": "obscure, or close to one with a demo",
  "Seated One-Arm Dumbbell Palms-Down Wrist Curl": "obscure, or close to one with a demo",
  "Seated One-Arm Dumbbell Palms-Up Wrist Curl": "obscure, or close to one with a demo",
  "Seated Triceps Press": "obscure, or close to one with a demo",
  "Seated Two-Arm Palms-Up Low-Pulley Wrist Curl": "obscure, or close to one with a demo",
  "Standing Bent-Over One-Arm Dumbbell Triceps Extension": "obscure, or close to one with a demo",
  "Standing Bent-Over Two-Arm Dumbbell Triceps Extension": "obscure, or close to one with a demo",
  "Standing Concentration Curl": "obscure, or close to one with a demo",
  "Standing Dumbbell Reverse Curl": "obscure, or close to one with a demo",
  "Standing Inner-Biceps Curl": "obscure, or close to one with a demo",
  "Standing Low-Pulley One-Arm Triceps Extension": "obscure, or close to one with a demo",
  "Standing Olympic Plate Hand Squeeze": "obscure, or close to one with a demo",
  "Standing One-Arm Dumbbell Curl Over Incline Bench": "obscure, or close to one with a demo",
  "Standing One-Arm Dumbbell Triceps Extension": "obscure, or close to one with a demo",
  "Standing Towel Triceps Extension": "obscure, or close to one with a demo",
  "Wide-Grip Standing Barbell Curl": "obscure, or close to one with a demo",
  "Zottman Preacher Curl": "obscure, or close to one with a demo",
  "Bottoms-Up Kettlebell Clean": "compound, explosive or travelling",
  "Decline Close-Grip Bench to Skull Crusher": "compound, explosive or travelling",
  "Supine Chest Throw": "compound, explosive or travelling",
  // Legs: common moves first (Grant, 2026-12-23).
  "Alternate Leg Diagonal Bound": "compound, explosive or travelling",
  "Alternating Hang Clean": "compound, explosive or travelling",
  "Band Monster Walk": "compound, explosive or travelling",
  "Barbell Jump Squat": "compound, explosive or travelling",
  "Barbell Walking Lunge": "compound, explosive or travelling",
  "Bench Jump": "compound, explosive or travelling",
  "Bodyweight Walking Lunge": "compound, explosive or travelling",
  "Box Jump (Multiple Response)": "compound, explosive or travelling",
  "Box Skip": "compound, explosive or travelling",
  "Depth Jump Leap": "compound, explosive or travelling",
  "Double Kettlebell Alternating Hang Clean": "compound, explosive or travelling",
  "Double-Leg Butt Kick": "compound, explosive or travelling",
  "Dumbbell Seated Box Jump": "compound, explosive or travelling",
  "Fast Skipping": "compound, explosive or travelling",
  "Front Cone Hop": "compound, explosive or travelling",
  "Hurdle Hop": "compound, explosive or travelling",
  "Kettlebell Dead Clean": "compound, explosive or travelling",
  "Kettlebell Hang Clean": "compound, explosive or travelling",
  "Kettlebell Lunge Pass-Through": "compound, explosive or travelling",
  "Knee Tuck Jump": "compound, explosive or travelling",
  "Lateral Bound": "compound, explosive or travelling",
  "Lateral Box Jump": "compound, explosive or travelling",
  "Lateral Cone Hop": "compound, explosive or travelling",
  "Linear Depth Jump": "compound, explosive or travelling",
  "Lunge Sprint": "compound, explosive or travelling",
  "One-Arm Kettlebell Clean": "compound, explosive or travelling",
  "One-Arm Open Palm Kettlebell Clean": "compound, explosive or travelling",
  "Open Palm Kettlebell Clean": "compound, explosive or travelling",
  "Platform Hamstring Slides": "compound, explosive or travelling",
  "Quick Leap": "compound, explosive or travelling",
  "Rocket Jump": "compound, explosive or travelling",
  "Scissors Jump": "compound, explosive or travelling",
  "Side Standing Long Jump": "compound, explosive or travelling",
  "Side-to-Side Box Shuffle": "compound, explosive or travelling",
  "Single-Leg Butt Kick": "compound, explosive or travelling",
  "Single-Leg Hop Progression": "compound, explosive or travelling",
  "Single-Leg Lateral Hop": "compound, explosive or travelling",
  "Single-Leg Push-Off": "compound, explosive or travelling",
  "Single-Leg Stride Jump": "compound, explosive or travelling",
  "Smith Machine Hang Power Clean": "compound, explosive or travelling",
  "Snatch Pull": "compound, explosive or travelling",
  "Split Jump": "compound, explosive or travelling",
  "Squat Jerk": "compound, explosive or travelling",
  "Standing Long Jump": "compound, explosive or travelling",
  "Star Jump": "compound, explosive or travelling",
  "Step-Up with Knee Raise": "compound, explosive or travelling",
  "Stride Jump Crossover": "compound, explosive or travelling",
  "Band Calf Raise": "obscure, or close to one with a demo",
  "Band Good Morning": "obscure, or close to one with a demo",
  "Band Hip Adduction": "obscure, or close to one with a demo",
  "Band Hip Extension": "obscure, or close to one with a demo",
  "Band Hip Flexion": "obscure, or close to one with a demo",
  "Band Hip Lift": "obscure, or close to one with a demo",
  "Band Pull-Through": "obscure, or close to one with a demo",
  "Barbell Seated Calf Raise": "obscure, or close to one with a demo",
  "Barbell Side Split Squat": "obscure, or close to one with a demo",
  "Barbell Squat to a Bench": "obscure, or close to one with a demo",
  "Box Squat with Bands": "obscure, or close to one with a demo",
  "Cable Deadlift": "obscure, or close to one with a demo",
  "Calf Press": "obscure, or close to one with a demo",
  "Calf Raise on a Dumbbell": "obscure, or close to one with a demo",
  "Chair Squat": "obscure, or close to one with a demo",
  "Deficit Romanian Deadlift": "obscure, or close to one with a demo",
  "Donkey Calf Raise": "obscure, or close to one with a demo",
  "Dumbbell Seated One-Leg Calf Raise": "obscure, or close to one with a demo",
  "Dumbbell Squat to a Bench": "obscure, or close to one with a demo",
  "Dumbbell Swing": "obscure, or close to one with a demo",
  "Elevated Back Lunge": "obscure, or close to one with a demo",
  "Floor Glute-Ham Raise": "obscure, or close to one with a demo",
  "Flutter Kick": "obscure, or close to one with a demo",
  "Frankenstein Squat": "obscure, or close to one with a demo",
  "Front Barbell Squat to a Bench": "obscure, or close to one with a demo",
  "Good Morning Off Pins": "obscure, or close to one with a demo",
  "Hanging Bar Good Morning": "obscure, or close to one with a demo",
  "Jefferson Squat": "obscure, or close to one with a demo",
  "Kneeling Squat": "obscure, or close to one with a demo",
  "Leg Lift": "obscure, or close to one with a demo",
  "Leverage Deadlift": "obscure, or close to one with a demo",
  "Lying Machine Squat": "obscure, or close to one with a demo",
  "Narrow Stance Hack Squat": "obscure, or close to one with a demo",
  "Narrow Stance Leg Press": "obscure, or close to one with a demo",
  "Narrow Stance Squat": "obscure, or close to one with a demo",
  "Olympic Squat": "obscure, or close to one with a demo",
  "One-Arm Overhead Kettlebell Squat": "obscure, or close to one with a demo",
  "One-Arm Side Deadlift": "obscure, or close to one with a demo",
  "Reverse Band Box Squat": "obscure, or close to one with a demo",
  "Reverse Band Power Squat": "obscure, or close to one with a demo",
  "Reverse Band Sumo Deadlift": "obscure, or close to one with a demo",
  "Rocking Standing Calf Raise": "obscure, or close to one with a demo",
  "Seated Band Hamstring Curl": "obscure, or close to one with a demo",
  "Single-Leg Barbell Squat": "obscure, or close to one with a demo",
  "Single-Leg High Box Squat": "obscure, or close to one with a demo",
  "Smith Machine Leg Press": "obscure, or close to one with a demo",
  "Smith Machine Pistol Squat": "obscure, or close to one with a demo",
  "Smith Machine Reverse Calf Raise": "obscure, or close to one with a demo",
  "Smith Machine Stiff-Legged Deadlift": "obscure, or close to one with a demo",
  "Speed Box Squat": "obscure, or close to one with a demo",
  "Speed Squat": "obscure, or close to one with a demo",
  "Squat with Bands": "obscure, or close to one with a demo",
  "Squat with Plate Movers": "obscure, or close to one with a demo",
  "Sumo Deadlift with Bands": "obscure, or close to one with a demo",
  "Suspended Split Squat": "obscure, or close to one with a demo",
  "Weighted Sissy Squat": "obscure, or close to one with a demo",
  "Wide Stance Barbell Squat": "obscure, or close to one with a demo",
  "Wide-Stance Stiff-Legged Deadlift": "obscure, or close to one with a demo",
  // Olympic lifts and full body (Grant, 2026-12-24): basic moves come first.
  "Burpee": "compound, explosive or travelling",
  "Clean": "an Olympic lift, or part of one",
  "Clean and Jerk": "an Olympic lift, or part of one",
  "Clean and Press": "an Olympic lift, or part of one",
  "Clean Deadlift": "an Olympic lift, or part of one",
  "Clean from Blocks": "an Olympic lift, or part of one",
  "Clean Pull": "an Olympic lift, or part of one",
  "Clean Shrug": "an Olympic lift, or part of one",
  "Dumbbell Clean": "an Olympic lift, or part of one",
  "Hang Clean": "an Olympic lift, or part of one",
  "Hang Clean Below the Knees": "an Olympic lift, or part of one",
  "Hang Snatch": "an Olympic lift, or part of one",
  "Hang Snatch Below the Knees": "an Olympic lift, or part of one",
  "Heaving Snatch Balance": "an Olympic lift, or part of one",
  "Jerk Balance": "an Olympic lift, or part of one",
  "Jerk Dip Squat": "an Olympic lift, or part of one",
  "Kneeling Jump Squat": "compound, explosive or travelling",
  "Muscle Snatch": "an Olympic lift, or part of one",
  "Overhead Squat": "an Olympic lift, or part of one",
  "Power Clean": "an Olympic lift, or part of one",
  "Power Clean from Blocks": "an Olympic lift, or part of one",
  "Power Jerk": "an Olympic lift, or part of one",
  "Power Snatch": "an Olympic lift, or part of one",
  "Power Snatch from Blocks": "an Olympic lift, or part of one",
  "Push Press": "an Olympic lift, or part of one",
  "Behind-the-Neck Push Press": "behind the neck",
  "Rack Delivery": "an Olympic lift, or part of one",
  "Snatch": "an Olympic lift, or part of one",
  "Snatch Balance": "an Olympic lift, or part of one",
  "Snatch Deadlift": "an Olympic lift, or part of one",
  "Snatch from Blocks": "an Olympic lift, or part of one",
  "Snatch Shrug": "an Olympic lift, or part of one",
  "Split Clean": "an Olympic lift, or part of one",
  "Split Jerk": "an Olympic lift, or part of one",
  "Split Snatch": "an Olympic lift, or part of one",
};

/**
 * Whether to offer "Request a demo" (DemoRequest.vue): there's none yet, and it isn't kept to its
 * steps because it's hard on the body (Grant, 2026-12-24), since that one won't be made.
 */
export function canRequestDemo(name: string): boolean {
  return !DEMOS[name] && !/^(warned about|often advised against|behind the neck)/.test(STEPS_ONLY[name] ?? "");
}
