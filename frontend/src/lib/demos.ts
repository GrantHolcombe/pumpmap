// Pose data for the exercise demos (lib/pose.ts draws them), keyed by catalog exercise name
// as in backend/catalog/exercises.csv. Lifts that move the same way share one movement and
// only swap props (barbell / dumbbell bench press). Every pose is checked by eye on the contact
// sheet (`npm run poses:sheet`) before it ships, and demos.test.ts checks the names and limits.
//
// Exercises without an entry show their steps only.
import { FLOOR, type Arm, type Demo, type Keyframe, type Leg, type Pose, type Prop } from "./pose.ts";

interface PoseIn {
  torso?: number;
  head?: number;
  /** Both arms, unless armNear / armFar say otherwise. */
  arms?: Partial<Arm>;
  armNear?: Partial<Arm>;
  armFar?: Partial<Arm>;
  legs?: Partial<Leg>;
  legNear?: Partial<Leg>;
  legFar?: Partial<Leg>;
}

const ARM: Arm = { shoulder: 0, elbow: 0 };
const LEG: Leg = { hip: 0, knee: 0, ankle: 0 };

/** A pose from the angles that differ from standing tall, arms at the sides. */
export function pose(p: PoseIn): Pose {
  return {
    torso: p.torso ?? 0,
    head: p.head ?? 0,
    armNear: { ...ARM, ...p.arms, ...p.armNear },
    armFar: { ...ARM, ...p.arms, ...p.armFar },
    legNear: { ...LEG, ...p.legs, ...p.legNear },
    legFar: { ...LEG, ...p.legs, ...p.legFar },
  };
}

/** Ankle height when the foot is flat on the floor. */
const ANKLE_Y = FLOOR - 3;
/** Standing, pinned by the near ankle (feet stay put). */
const feet = (p: PoseIn, x = 96): Keyframe => ({
  pose: pose(p),
  anchor: { point: "ankleNear", x, y: ANKLE_Y },
});

const BENCH_TOP = 138;

/** The same movement with other props. */
const swap = (demo: Demo, props: Prop[]): Demo => ({ ...demo, props });

// --- Movements ------------------------------------------------------------------------------

const backSquat: Demo = {
  view: "side",
  start: feet({ armNear: { shoulder: -15, elbow: 150 }, armFar: { shoulder: -15, elbow: 150 } }, 92),
  end: feet(
    {
      torso: 42,
      head: -20,
      arms: { shoulder: -15, elbow: 150 },
      legs: { hip: 120, knee: 112, ankle: -28 },
    },
    92,
  ),
  props: [{ kind: "barbell", on: "back" }],
};

const deadlift: Demo = {
  view: "side",
  start: feet({ torso: 68, head: -40, arms: { shoulder: 54 }, legs: { hip: 125, knee: 72, ankle: -12 } }),
  end: feet({}),
  props: [{ kind: "barbell" }],
};

const benchLying = (arms: Partial<Arm>): Keyframe => ({
  pose: pose({ torso: -90, arms, legs: { hip: -18, knee: 72, ankle: 5 } }),
  anchor: { point: "hip", x: 112, y: BENCH_TOP - 13 },
});
const benchPress: Demo = {
  view: "side",
  start: benchLying({ shoulder: 90 }),
  end: benchLying({ shoulder: -30, elbow: 115 }),
  props: [{ kind: "bench", x: 34, y: BENCH_TOP, length: 92 }, { kind: "barbell" }],
};

const overheadPress: Demo = {
  view: "side",
  start: feet({ arms: { shoulder: 28, elbow: 150 } }),
  end: feet({ arms: { shoulder: 172, elbow: 4 } }),
  props: [{ kind: "barbell" }],
};

const curl: Demo = {
  view: "side",
  start: feet({ arms: { shoulder: 4, elbow: 6 } }),
  end: feet({ arms: { shoulder: 12, elbow: 140 } }),
  props: [{ kind: "barbell" }],
};

const BAR = { x: 100, y: 12 };
const hang = (p: PoseIn): Keyframe => ({ pose: pose(p), anchor: { point: "handNear", ...BAR } });
const pullUp: Demo = {
  view: "side",
  // Knees bent, feet behind, as most people hang (and so the figure fits the frame).
  start: hang({ arms: { shoulder: 178 }, legs: { hip: -8, knee: 85, ankle: 30 } }),
  end: hang({ torso: -8, arms: { shoulder: 34, elbow: 148 }, legs: { hip: 0, knee: 80, ankle: 30 } }),
  props: [{ kind: "bar", ...BAR }],
};

const lateralRaise: Demo = {
  view: "front",
  start: { pose: pose({ arms: { shoulder: 12, elbow: 8 } }), anchor: { point: "hip", x: 100, y: 100 } },
  // "Pour the kettle": elbows finish a little above the hands (Grant, 2026-12-17).
  end: { pose: pose({ arms: { shoulder: 92, elbow: -14 } }), anchor: { point: "hip", x: 100, y: 100 } },
  props: [{ kind: "dumbbell" }],
};

const plankHands = (p: PoseIn): Keyframe => ({
  pose: pose(p),
  anchor: { point: "toeNear", x: 14, y: FLOOR - 2 },
});
const pushUp: Demo = {
  view: "side",
  start: plankHands({ torso: 71, head: 10, arms: { shoulder: 71 }, legs: { ankle: 30 } }),
  end: plankHands({ torso: 83, head: 4, arms: { shoulder: 2, elbow: 112 }, legs: { ankle: 40 } }),
  props: [],
};

export const DEMOS: Record<string, Demo> = {
  "Back Squat": backSquat,
  Deadlift: deadlift,
  "Bench Press": benchPress,
  "Dumbbell Bench Press": swap(benchPress, [
    { kind: "bench", x: 34, y: BENCH_TOP, length: 92 },
    { kind: "dumbbell" },
  ]),
  "Overhead Press": overheadPress,
  "Barbell Curl": curl,
  "Dumbbell Curl": swap(curl, [{ kind: "dumbbell" }]),
  "Pull-Up": pullUp,
  "Chin-Up": pullUp,
  "Lateral Raise": lateralRaise,
  "Push-Up": pushUp,
};
