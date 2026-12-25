import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEMOS, DEMO_BATCHES, STEPS_ONLY, canRequestDemo, keyframes, poseAt } from "./demos";
import { BODY, cross, dot, len, norm, skeleton, standing, sub, type LegAngles, type Pose } from "./pose3d";

// Catalog names, first column of exercises.csv (quoted when it has a comma).
const csv = readFileSync(new URL("../../../backend/catalog/exercises.csv", import.meta.url), "utf8");
const rows = csv
  .trim()
  .split("\n")
  .slice(1)
  .map((line) => ({
    // The third column (names may have commas, but equipment never does).
    group: line.replace(/^"[^"]*"/, "").split(",")[2],
    name: line.startsWith('"') ? line.slice(1, line.indexOf('"', 1)) : line.split(",")[0]!,
    imported: line.trimEnd().split(",").at(-1) !== "", // the last column: where an imported row came from
  }));
const names = new Set(rows.map((r) => r.name));
/** Our own exercises, not imported from an outside list. */
const own = rows.filter((r) => !r.imported).map((r) => r.name);
/** Muscle groups whose imported exercises have been through the same choice: add one when it's done. */
const FINISHED_IMPORTS = ["Chest", "Back", "Core", "Shoulders", "Arms", "Legs", "Cardio", "Other", "Full body"];

const STEPS = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];
const entries = Object.entries(DEMOS);

/** What a body can do (and a little slack). */
function outOfLimits(p: Pose): string[] {
  const bad: string[] = [];
  const within = (what: string, v: number, lo: number, hi: number) => {
    if (!(v >= lo && v <= hi)) bad.push(`${what} ${v}`);
  };
  // Past 90 either way: head down, on a decline bench or with the feet up. A pelvis rolled up off the
  // floor goes further, the curled spine bringing the chest back.
  within("torso", p.torso < -90 ? p.torso + (p.curl ?? 0) : p.torso, -120, 105);
  within("head", p.head, -50, 45);
  within("spine curl", p.curl ?? 0, -20, 60);
  within("side bend", p.bend ?? 0, -40, 40);
  within("spine turn", p.wring ?? 0, -50, 50);
  if (!Array.isArray(p.legs.ankle)) {
    const l = p.legs as LegAngles;
    within("hip flex", l.flex, -30, 140);
    within("hip abd", l.abd, -15, 45);
    within("knee", l.knee, 0, 150);
    within("ankle", l.ankle, -40, 50);
  }
  if (!("hand" in p.arms)) {
    within("shoulder abd", p.arms.abd, 0, 180);
    within("shoulder flex", p.arms.flex, -60, 180);
    within("arm turn", p.arms.turn, -90, 90);
    within("elbow", p.arms.elbow, 0, 150);
  }
  return bad;
}

describe("canRequestDemo", () => {
  it("is for exercises without a demo, except those kept to their steps for safety", () => {
    expect(canRequestDemo("Back Squat")).toBe(false); // has one
    expect(canRequestDemo("Swimming (Freestyle)")).toBe(true);
    expect(canRequestDemo("Neck Press")).toBe(false);
    // Their steps put the bar behind the neck, or warn about the back.
    for (const n of ["Rocky Pull-Up/Pulldown", "Seated Barbell Twist", "Plate Twist"]) expect(canRequestDemo(n)).toBe(false);
    const refused = Object.keys(STEPS_ONLY).filter((n) => !canRequestDemo(n));
    expect(new Set(refused.map((n) => STEPS_ONLY[n]!.split(/[:,]| about/)[0]))).toEqual(
      new Set(["warned", "often advised against", "behind the neck"]),
    );
  });
});

describe("exercise demos", () => {
  it("are in one batch each", () => {
    const all = Object.values(DEMO_BATCHES).flatMap((b) => Object.keys(b));
    expect(all.length).toBe(new Set(all).size);
    expect(Object.keys(DEMOS).length).toBe(all.length);
  });

  it("are keyed by catalog exercise names", () => {
    for (const name of Object.keys(DEMOS)) expect(names.has(name), name).toBe(true);
  });

  it("cover every one of our own exercises, or say why one shows steps only", () => {
    expect(own.length).toBeGreaterThan(90);
    expect(own.filter((n) => !DEMOS[n] && !STEPS_ONLY[n])).toEqual([]);
  });

  it.each(FINISHED_IMPORTS)("cover every imported %s exercise, or say why one shows steps only", (group) => {
    const imported = rows.filter((r) => r.imported && r.group === group).map((r) => r.name);
    expect(imported.length).toBeGreaterThan(group === "Other" ? 4 : 15);
    expect(imported.filter((n) => !DEMOS[n] && !STEPS_ONLY[n])).toEqual([]);
  });

  it("give a one-arm exercise one cable or weight, in the working (left) hand", () => {
    // Grant, 2026-12-23: the single-arm crossover had a loaded cable in the resting hand too.
    const both = new Set(["dumbbells", "kettlebells", "barbell", "ez-bar"]);
    const oneArm = Object.entries(DEMOS).filter(([name, d]) => d.oneSide || /(One|Single)-Arm/.test(name));
    const wrong = oneArm.filter(([, d]) => both.has(d.prop) || (d.gear ?? []).some((g) => (g.kind === "cable" || g.kind === "landmine") && g.grip !== "left" && g.grip !== "ankle"));
    expect(wrong.map(([name]) => name)).toEqual([]);
  });
  it("never put a straight cable bar through hands whose palms face each other", () => {
    // It would run through the fists crossways: that grip needs the V-handle.
    const wrong = Object.entries(DEMOS).filter(
      ([, d]) => (d.gear ?? []).some((g) => g.kind === "cable" && g.grip === "bar") && d.palm?.some((p) => Math.abs(p[0]) > 0.7 * Math.hypot(...p)),
    );
    expect(wrong.map(([name]) => name)).toEqual([]);
  });
  it("list as steps only only catalog exercises without a demo", () => {
    for (const name of Object.keys(STEPS_ONLY)) {
      expect(names.has(name), name).toBe(true);
      expect(DEMOS[name], name).toBeUndefined();
    }
  });

  it.each(entries)("%s stays within what a body can do", (_, demo) => {
    for (const p of keyframes(demo)) expect(outOfLimits(p)).toEqual([]);
  });

  it.each(entries)("%s: placed hands and feet are where the pose says (within reach)", (_, demo) => {
    for (const p of keyframes(demo)) {
      const s = skeleton(p);
      if ("hand" in p.arms) {
        const reach = len(sub(s.arms[0]!.tip, s.arms[0]!.root));
        expect(reach).toBeLessThan(BODY.upperArm + BODY.forearm + BODY.hand / 2 - 0.3);
      }
      if (Array.isArray(p.legs.ankle)) expect(len(sub(s.legs[0]!.end, p.legs.ankle))).toBeLessThan(0.05);
    }
  });

  it.each(entries)("%s keeps its feet where they started, standing on something", (_, demo) => {
    if (demo.ground || demo.frame) return; // on the floor, walking, or placed by a machine's frame
    const first = standing(skeleton(demo.start));
    const bench = demo.gear?.find((g) => g.kind === "bench");
    for (const t of STEPS) {
      const s = standing(skeleton(poseAt(demo, t)));
      for (const [i, leg] of s.legs.entries()) {
        const at = `foot ${i} at ${t}`;
        if (i === 1 && demo.freeFoot) continue;
        const spec = i === 1 ? demo.start.legsR : undefined;
        if (spec && "over" in spec) {
          // Hooked over a round pad, it turns about that: the pad stays in the crook of the ankle,
          // touching the shin and the top of the foot.
          const pad = demo.gear?.find((g) => g.kind === "roller");
          if (pad?.kind !== "roller") throw new Error(`${at}: nothing to hook over`);
          const [shin, to] = [norm(sub(leg.end, leg.mid)), sub(pad.at, leg.end)];
          const front = norm(cross(shin, [1, 0, 0]));
          expect(dot(to, front) - pad.radius, `${at}: pad off the shin`).toBeCloseTo(BODY.shinFront, 0);
          expect(-dot(to, shin) - pad.radius, `${at}: pad off the foot`).toBeCloseTo(BODY.footTop, 0);
          continue;
        }
        expect(len(sub(leg.end, first.legs[i]!.end)), `${at} moved`).toBeLessThan(1);
        const pitch = leg.pitch ?? 0;
        // The renderer stands the figure on its left foot, so that one stays flat.
        if (i === 0) expect(pitch, `${at}: the left foot tipped`).toBe(0);
        if (demo.raise || demo.hold) continue; // on a machine's footplate or held up by the hands
        if (pitch === 0) {
          expect(leg.end[1], `${at}: flat, ankle off the floor`).toBeCloseTo(BODY.ankle, 0);
          // Flat means the sole too: a lean must not tip the toes into the floor.
          expect(Math.abs(leg.tip[1] - leg.heel![1]), `${at}: foot tipped, toes and heel apart`).toBeLessThan(2.5);
        }
        else if (pitch < 90) expect(leg.tip[1], `${at}: on its toes, toes off the floor`).toBeCloseTo(BODY.ankle, 0);
        else {
          // Lying on a bench, laces down: the foot along the bench's top, just above it.
          expect(bench, `${at}: a foot off the floor needs a bench`).toBeDefined();
          const top = bench!.kind === "bench" ? bench!.top[1] : 0;
          for (const y of [leg.end[1], leg.tip[1]]) expect(y - top, at).toBeGreaterThan(2);
          for (const y of [leg.end[1], leg.tip[1]]) expect(y - top, at).toBeLessThan(BODY.ankle + 3);
        }
      }
    }
  });

  it.each(entries)("%s cites a source for every cue", (_, demo) => {
    expect(demo.cues.length).toBeGreaterThan(0);
    for (const c of demo.cues) expect(c.source).toMatch(/https:\/\//);
  });

  it.each(entries)("%s follows its cues through the whole rep", (_, demo) => {
    const problems: string[] = [];
    for (const t of STEPS) {
      const s = standing(skeleton(poseAt(demo, t)));
      for (const c of demo.cues) {
        const p = c.check?.(s, t);
        if (p) problems.push(`${c.says} At ${t}: ${p}`);
      }
    }
    expect(problems).toEqual([]);
  });
});
