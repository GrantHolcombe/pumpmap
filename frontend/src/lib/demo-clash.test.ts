// Nothing in a demo passes through anything it shouldn't, on the real 3D model, both builds and all
// through the rep: no part of the body through another or the floor, no equipment into the body
// (2026-12-23, after a look at every demo found forearms through hips and upper arms across the face,
// and a tester found the push-up's feet under the floor).
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { DEMOS, type Demo } from "./demos";
import { clashes, type Clashes, type Overlap } from "./mannequin";

const MOMENTS = Array.from({ length: 11 }, (_, i) => i / 10);
/** Skin that touches gives a little: an arm resting on a thigh, a hand on the chest. */
const MAX_BODY = 2; // cm
const MAX_GEAR = 1; // cm
/** The soles and a kneeling shin press into the floor a little. */
const MAX_FLOOR = 1.5; // cm
/** Equipment allowed further in, and why. Fix the pose before adding to this. */
const RESTS: Record<string, { upTo: number; why: string }> = {
  "Concentration Curl": { upTo: 1.5, why: "the dumbbell hangs just inside the shin at the bottom" },
  "Dumbbell Pullover": { upTo: 2, why: "the plate held in both palms touches the wrists" },
  "Overhead Triceps Extension": { upTo: 2, why: "the plate held in both palms touches the wrists" },
};

const worst = (at: (t: number) => Overlap | undefined, limit: number) => {
  const found = MOMENTS.flatMap((t) => {
    const o = at(t);
    return o && o.depth > limit ? [{ ...o, t }] : [];
  }).sort((a, b) => b.depth - a.depth)[0];
  return found && `${found.what} ${found.depth.toFixed(1)} cm into ${found.into} at ${found.t}`;
};

describe.each(["shoulders", "hips"] as const)("demo clashes, %s build", (shape) => {
  let check: (demo: Demo) => Clashes;
  beforeAll(async () => {
    const glb = readFileSync(new URL("../assets/mannequin/mannequin.glb", import.meta.url));
    check = await clashes(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer, shape);
  });

  it.each(Object.entries(DEMOS))("%s: nothing passes through the body", (name, demo) => {
    const c = check(demo);
    expect(worst(c.body, MAX_BODY), "the body into itself").toBeUndefined();
    expect(worst(c.gear, RESTS[name]?.upTo ?? MAX_GEAR), "equipment into the body").toBeUndefined();
    expect(worst(c.floor, MAX_FLOOR), "the body through the floor").toBeUndefined();
  });
});

describe("the clash checks", () => {
  it("catch an arm through the body and equipment in it", async () => {
    const glb = readFileSync(new URL("../assets/mannequin/mannequin.glb", import.meta.url));
    const check = await clashes(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer, "shoulders");
    const demo = DEMOS["Front Squat"]!;
    const arms = { hand: [-10, 20, -4] as [number, number, number], pole: [1, 0, 0] as [number, number, number] };
    const through: Demo = { ...demo, start: { ...demo.start, arms }, end: { ...demo.end, arms } };
    expect(worst(check(through).body, MAX_BODY)).toMatch(/(hand|forearm)[LR] .* into torso/);
    const back: Demo = { ...demo, gear: [{ kind: "block", at: [-17, 110, 0], size: [20, 20, 20] }] };
    expect(worst(check(back).gear, MAX_GEAR)).toMatch(/^gear/);
  });
  it("only excuse demos that exist", () => {
    expect(Object.keys(RESTS).filter((n) => !DEMOS[n])).toEqual([]);
  });
});
