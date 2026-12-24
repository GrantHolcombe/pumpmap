// How the demos move, on the real 3D model through the whole rep (Grant, 2026-12-22, after
// spotting wrists twisting, a hand sliding along the pull-up bar and legs apart while hanging).
// demos.test.ts checks the poses against their cues on the skeleton; these catch what only shows
// between poses or on the model itself, which the contact sheet's three moments can miss.
import { readFileSync } from "node:fs";
import type { Quaternion } from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { DEMOS, momentAt, type Demo } from "./demos";
import { hidesFromBehind, hidesFromFront, oneGrip, poser, type Moment } from "./mannequin";
import { BODY, LOOP_MS, len, progress, sub } from "./pose3d";

const FRAMES = 100;
/** Faster than this and a joint looks like it snaps. An elbow or knee locking out, the quickest
 * real movement in the demos, reaches about 310; the spins this was written for passed 1,000. */
const MAX_SPEED = 340; // degrees a second
/** How much further a joint may turn than its start and end are apart: more, and it twists one way
 * and back for no reason. */
const MAX_DETOUR = 35; // degrees
/** Reps that really go there and back one way: a muscle-up bends the elbows to the bar, then straightens
 * them over it. Their speed still counts. */
const THERE_AND_BACK: Record<string, RegExp> = { "Muscle-Up": /^(upper_arm|forearm)/ };
const MAX_SLIDE = 0.5; // cm
const MAX_BAR_SLIDE = 3.5; // cm, over a rep that lifts the bar 30 or so
const MAX_ANKLE = 45; // degrees
const MAX_WRIST = 45; // degrees
const MAX_CROSSING = 1; // cm
const MIN_PALM = 15; // degrees from the forearm's line
/** Ankle to ankle with the feet together. */
const TOGETHER = 13; // cm

let at: (demo: Demo, t: number) => Moment;
beforeAll(async () => {
  const glb = readFileSync(new URL("../assets/mannequin/mannequin.glb", import.meta.url));
  at = await poser(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer);
});

/** One way through the rep (all the way round for a cycle), evenly spaced in time as it plays. */
function frames(demo: Demo): { moments: Moment[]; seconds: number } {
  const share = demo.cycle ? 1 : 0.38; // the rest of the loop is holds and the way back
  const from = demo.cycle ? 0 : 0.12;
  return {
    moments: Array.from({ length: FRAMES + 1 }, (_, i) => at(demo, progress(from + (share * i) / FRAMES, demo.cycle))),
    seconds: (share * LOOP_MS) / 1000 / FRAMES,
  };
}
const turned = (a: Quaternion, b: Quaternion) => (a.angleTo(b) * 180) / Math.PI;
const entries = Object.entries(DEMOS);

describe("demo motion", () => {
  it.each(entries)("%s: no joint snaps, spins or twists there and back", (name, demo) => {
    const { moments, seconds } = frames(demo);
    const problems: string[] = [];
    for (const joint of Object.keys(moments[0]!.joints)) {
      const q = moments.map((m) => m.joints[joint]!);
      const steps = q.slice(1).map((x, i) => turned(q[i]!, x));
      const speed = Math.max(...steps) / seconds;
      if (speed > MAX_SPEED) problems.push(`${joint} turns ${speed.toFixed(0)}°/s at ${steps.indexOf(Math.max(...steps))}% of the way`);
      const detour = steps.reduce((a, b) => a + b, 0) - turned(q[0]!, q.at(-1)!);
      if (!demo.cycle && !THERE_AND_BACK[name]?.test(joint) && !(demo.wristR && joint.startsWith("hand")) && !(demo.freeFoot && /^(thigh|shin|foot).R/.test(joint)) && detour > MAX_DETOUR) problems.push(`${joint} turns ${detour.toFixed(0)}° more than it needs to`);
    }
    expect(problems).toEqual([]);
  });

  it.each(entries.filter(([, d]) => d.hold))("%s: neither hand slides on what it holds", (_, demo) => {
    // Pushed up off the floor, the hands are free; they come down where they were.
    const inAir = (i: number) => !!demo.lift && momentAt(demo.lift, i / FRAMES) > 0;
    const moments = frames(demo).moments.filter((_, i) => !inAir(i));
    expect(moments.length).toBeGreaterThan(FRAMES / 2);
    for (const hand of [0, 1] as const) {
      if (hand && demo.oneHand) continue; // free
      const slide = Math.max(...moments.map((m) => len(sub(m.grips[hand], moments[0]!.grips[hand]))));
      expect(slide, hand ? "right hand" : "left hand").toBeLessThan(MAX_SLIDE);
    }
  });

  // Grant, 2026-12-24: the glute kickback's hands floated 5 cm over the bar they steadied it with.
  /** Their thin bar is a frame: the hands hold straps, a V-bar over it, or a T-bar's grips. */
  const HOLD_ELSE = new Set(["V-Bar Pull-Up", "Inverted Row with Straps", "Suspended Row", "Suspended Fallout", "Lying T-Bar Row"]);
  const thinBars = (demo: Demo) => (demo.gear ?? []).flatMap((g) => (g.kind === "block" && [...g.size].sort((a, b) => a - b)[1]! <= 4 ? [g] : []));
  const offBar = (p: readonly number[], g: ReturnType<typeof thinBars>[number]) => {
    const [x, y, z] = p.map((v, i) => v - g.at[i]!) as [number, number, number];
    const a = ((g.tilt ?? 0) * Math.PI) / 180;
    const local = [x, y * Math.cos(a) + z * Math.sin(a), z * Math.cos(a) - y * Math.sin(a)];
    return Math.hypot(...local.map((v, i) => Math.max(0, Math.abs(v) - g.size[i]! / 2)));
  };
  const holding = entries.filter(([name, d]) => d.prop === "none" && d.hands !== "flat" && thinBars(d).length && !HOLD_ELSE.has(name));
  it.each(holding)("%s: a fist near a bar or handle is closed round it, all through the rep", (_, demo) => {
    const near = frames(demo).moments.flatMap((m) => m.grips.map((p) => Math.min(...thinBars(demo).map((g) => offBar(p, g))))).filter((d) => d < 12);
    expect(near.length).toBeGreaterThanOrEqual(FRAMES + 1);
    expect(Math.max(...near)).toBeLessThan(1);
  });

  // Grant, 2026-12-24: on the hip machines the body slid sideways as the legs moved. Sitting, only the
  // working limbs move, and the body is in the middle of the seat.
  const seated = entries.filter(([name, d]) => d.gear?.some((g) => g.kind === "bench") && !["Box Squat", "Dumbbell Row"].includes(name)); // one stands up; the other kneels beside it
  it.each(seated)("%s: the body stays in the middle of the seat", (_, demo) => {
    const seat = demo.gear!.find((g) => g.kind === "bench")!;
    if (seat.kind !== "bench") throw new Error("no seat");
    const hips = frames(demo).moments.map((m) => m.hips);
    if (Math.abs(hips[0]![2] - seat.top[2]) > 45) return; // the bench is under the hands or feet
    expect(Math.max(...hips.map((h) => Math.abs(h[0] - seat.top[0]))), "off centre").toBeLessThan(0.7);
    // An upright seat is under the hips, not behind them.
    if (seat.size?.[1] === 34) expect(Math.abs(hips[0]![2] - seat.top[2]), "front to back").toBeLessThan(3);
    for (const i of [0, 1, 2] as const) expect(Math.max(...hips.map((h) => h[i])) - Math.min(...hips.map((h) => h[i])), "xyz"[i]).toBeLessThan(1);
  });

  // Rowed on an anchored barbell, the hands swing round its far end; they can't slide along it.
  const anchored = entries.flatMap(([name, demo]) => (demo.gear ?? []).flatMap((g) => (g.kind === "landmine" && g.grip !== "end" ? [{ name, demo, g }] : [])));
  it.each(anchored)("$name: the hands stay as far along the anchored bar", ({ demo, g }) => {
    const along = frames(demo).moments.map(({ grips: [l, r] }) => {
      const hold = g.grip === "left" ? l : ([0, 1, 2] as const).map((i) => (l[i]! + r[i]!) / 2);
      return Math.hypot(...hold.map((x, i) => x - g.at[i]!));
    });
    expect(Math.max(...along) - Math.min(...along)).toBeLessThan(MAX_BAR_SLIDE);
  });

  it.each(entries.filter(([, d]) => oneGrip(d)))("%s: the hands stay as far apart on the bar or handle", (_, demo) => {
    const apart = frames(demo).moments.map((m) => len(sub(m.grips[0], m.grips[1])));
    expect(Math.max(...apart) - Math.min(...apart)).toBeLessThan(MAX_SLIDE);
  });

  it.each(entries.filter(([, d]) => !d.ground && !d.frame && !d.cycle && (!d.hold || d.toes)))("%s: the feet stay where they stand", (_, demo) => {
    const { moments } = frames(demo);
    const planted = (m: Moment) => (demo.toes ? m.toes : m.ankles);
    for (const foot of [0, 1] as const) {
      if (foot && demo.freeFoot) continue;
      // Hooked over a round pad, a foot turns about it: demos.test.ts checks that one.
      if (foot && demo.start.legsR && "over" in demo.start.legsR) continue;
      const slide = Math.max(...moments.map((m) => len(sub(planted(m)[foot], planted(moments[0]!)[foot]))));
      expect(slide, foot ? "right foot" : "left foot").toBeLessThan(MAX_SLIDE);
    }
  });

  // A palm can't face along its own forearm: asked to, the hand turns any which way.
  it.each(entries.filter(([, d]) => d.hands !== "flat"))("%s: the palms face across the forearms", (_, demo) => {
    for (const m of frames(demo).moments) expect(Math.min(...m.palms)).toBeGreaterThan(MIN_PALM);
  });

  it.each(entries)("%s: no foot turns round on its shin", (_, demo) => {
    for (const m of frames(demo).moments) expect(Math.max(...m.ankleTwists)).toBeLessThan(MAX_ANKLE);
  });

  it.each(entries.filter(([, d]) => d.standsRight))("%s: the right foot stays where it stands, on the floor", (_, demo) => {
    const { moments } = frames(demo);
    for (const m of moments) expect(len(sub(m.ankles[1]!, moments[0]!.ankles[1]!))).toBeLessThan(0.5);
    expect(moments[0]!.ankles[1]![1]).toBeCloseTo(BODY.ankle, 0);
  });

  it.each(entries)("%s: no hand turns round on its forearm", (_, demo) => {
    for (const m of frames(demo).moments) expect(Math.max(...m.wristTwists)).toBeLessThan(MAX_WRIST);
  });

  it.each(entries.filter(([, d]) => d.gear?.some((g) => g.kind === "lever" && !g.bare)))("%s: the machine's arms stay on one side of the fists", (_, demo) => {
    for (const m of frames(demo).moments) expect(Math.max(...m.leverCrossings)).toBeLessThan(MAX_CROSSING);
  });

  // Kneeling on a pad is the exception: the knees rest where the pad holds them. So is a push-up with
  // the toes up on a box.
  const hanging = entries.filter(([, d]) => d.hold && !d.toes && !d.gear?.some((g) => g.kind === "pad"));
  it("knows which demos hang clear of the floor", () => {
    expect(offFloor().sort()).toEqual(["Band-Assisted Pull-Up", "Chin-Up", "Dead Hang", "Dip", "Hanging Leg Raise", "Hanging Pike", "Muscle-Up", "Pull-Up", "Scapular Pull-Up", "V-Bar Pull-Up"]);
  });
  const offFloor = () => hanging.filter(([, d]) => Math.min(...at(d, 0).ankles.map((a) => a[1])) > 20).map(([name]) => name);
  it("keeps the feet together while hanging", () => {
    for (const name of offFloor())
      for (const m of frames(DEMOS[name]!).moments) expect(len(sub(m.ankles[0], m.ankles[1])), name).toBeLessThan(TOGETHER);
  });
});

describe("wrists", () => {
  it("bend by what the demo says, and only the hand moves", () => {
    for (const name of ["Seated Palms-Up Barbell Wrist Curl", "Seated Palms-Down Barbell Wrist Curl"]) {
      const { moments } = frames(DEMOS[name]!);
      expect(turned(moments[0]!.joints["hand.L"]!, moments.at(-1)!.joints["hand.L"]!), name).toBeCloseTo(90, 0);
      expect(turned(moments[0]!.joints["forearm.L"]!, moments.at(-1)!.joints["forearm.L"]!), name).toBeLessThan(10);
    }
  });
});

describe("the front view", () => {
  it("fades a wall the figure faces, not one behind it or up at a target", () => {
    expect(hidesFromFront(DEMOS["Medicine Ball Chest Pass"]!)).toBe(true);
    for (const name of ["Wall Sit", "Wall Ball"]) expect(hidesFromFront(DEMOS[name]!), name).toBe(false);
  });
});

// Seen from behind, equipment that would cover the body fades (setView); the rest stays solid.
describe("the back view", () => {
  it("fades walls, backrests, benches and weight stacks", () => {
    for (const name of ["Wall Sit", "Dumbbell Shoulder Press", "Hack Squat", "Cable Pull-Through", "Leg Extension"])
      expect(hidesFromBehind(DEMOS[name]!), name).toBe(true);
    // A backrest alone, its size given lying flat and tipped up.
    expect(hidesFromBehind({ gear: [{ kind: "block", at: [0, 80, 0], size: [28, 6, 50], tilt: 85 }] })).toBe(true);
  });
  it("keeps bars, rails and free weights solid", () => {
    for (const name of ["Pull-Up", "Assisted Pull-Up", "Dip", "Inverted Row", "Smith Machine Squat", "T-Bar Row", "Back Squat"])
      expect(hidesFromBehind(DEMOS[name]!), name).toBe(false);
  });
});
