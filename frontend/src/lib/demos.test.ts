import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEMOS } from "./demos";
import { BODY, len, mix, skeleton, standing, sub, type LegAngles, type Pose } from "./pose3d";

// Catalog names, first column of exercises.csv (quoted when it has a comma).
const csv = readFileSync(new URL("../../../backend/catalog/exercises.csv", import.meta.url), "utf8");
const names = new Set(
  csv
    .trim()
    .split("\n")
    .slice(1)
    .map((line) => (line.startsWith('"') ? line.slice(1, line.indexOf('"', 1)) : line.split(",")[0]!)),
);

const STEPS = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];
const entries = Object.entries(DEMOS);

/** What a body can do (and a little slack). */
function outOfLimits(p: Pose): string[] {
  const bad: string[] = [];
  const within = (what: string, v: number, lo: number, hi: number) => {
    if (!(v >= lo && v <= hi)) bad.push(`${what} ${v}`);
  };
  within("torso", p.torso, -90, 95);
  within("head", p.head, -50, 45);
  if (!Array.isArray(p.legs.ankle)) {
    const l = p.legs as LegAngles;
    within("hip flex", l.flex, -30, 140);
    within("hip abd", l.abd, -10, 45);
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

describe("exercise demos", () => {
  it("are keyed by catalog exercise names", () => {
    for (const name of Object.keys(DEMOS)) expect(names.has(name), name).toBe(true);
  });

  it.each(entries)("%s stays within what a body can do", (_, demo) => {
    expect(outOfLimits(demo.start)).toEqual([]);
    expect(outOfLimits(demo.end)).toEqual([]);
  });

  it.each(entries)("%s: placed hands and feet are where the pose says (within reach)", (_, demo) => {
    for (const p of [demo.start, demo.end]) {
      const s = skeleton(p);
      if ("hand" in p.arms) {
        const reach = len(sub(s.arms[0]!.tip, s.arms[0]!.root));
        expect(reach).toBeLessThan(BODY.upperArm + BODY.forearm + BODY.hand / 2 - 0.3);
      }
      if (Array.isArray(p.legs.ankle)) expect(len(sub(s.legs[0]!.end, p.legs.ankle))).toBeLessThan(0.05);
    }
  });

  it.each(entries)("%s keeps both feet flat on the floor, where they started", (_, demo) => {
    const first = standing(skeleton(demo.start));
    for (const t of STEPS) {
      const s = standing(skeleton(mix(demo.start, demo.end, t)));
      for (const [i, leg] of s.legs.entries()) {
        expect(leg.end[1], `ankle ${i} at ${t}`).toBeCloseTo(BODY.ankle, 0);
        expect(len(sub(leg.end, first.legs[i]!.end)), `ankle ${i} moved at ${t}`).toBeLessThan(1);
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
      const s = standing(skeleton(mix(demo.start, demo.end, t)));
      for (const c of demo.cues) {
        const p = c.check?.(s, t);
        if (p) problems.push(`${c.says} At ${t}: ${p}`);
      }
    }
    expect(problems).toEqual([]);
  });
});
