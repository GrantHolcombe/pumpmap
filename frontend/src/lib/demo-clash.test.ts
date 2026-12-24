// Nothing in a demo passes through anything it shouldn't, on the real 3D model, both builds and all
// through the rep: no part of the body through another or the floor, no equipment into the body
// (2026-12-23, after a look at every demo found forearms through hips and upper arms across the face,
// and a tester found the push-up's feet under the floor).
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { DEMOS, type Demo, type Gear } from "./demos";
import { clashes, type Clashes, type Overlap } from "./mannequin";
import { skeleton } from "./pose3d";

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
  // Grant, 2026-12-24: pulling yourself into the seat is part of good form, so the hips are in it.
  // Raised 1.5 cm, the seat reaches the body; brought 2.5 cm forward, so does the back pad.
  it.each(["shoulders", "hips"] as const)("sit the body in a machine's seat, its back on the pad (%s)", async (shape) => {
    const glb = readFileSync(new URL("../assets/mannequin/mannequin.glb", import.meta.url));
    const check = await clashes(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer, shape);
    for (const name of ["Leg Extension", "Single-Leg Leg Extension", "Leg Press", "Leg Press Calf Raise", "Hip Abductor", "Hip Adductor", "Seated Leg Curl"]) {
      const demo = DEMOS[name]!;
      const [seat, back] = demo.gear!;
      if (seat?.kind !== "bench" || back?.kind !== "block") throw new Error(`${name}: no seat and back pad`);
      const a = (back.tilt! * Math.PI) / 180;
      expect(check({ ...demo, gear: [{ ...seat, top: [seat.top[0], seat.top[1] + 1.5, seat.top[2]] }] }).gear(0, 0), `${name}: seat`).toBeDefined();
      expect(check({ ...demo, gear: [{ ...back, at: [back.at[0], back.at[1] + 2.5 * Math.cos(a), back.at[2] + 2.5 * Math.sin(a)] }] }).gear(0, 0), `${name}: back pad`).toBeDefined();
    }
  });
  it.each(["shoulders", "hips"] as const)("rest the upper arms and chest on the preacher machine's pad (%s)", async (shape) => {
    // Grant, 2026-12-23: they should touch it, not go through it. Moved 1.5 cm nearer, it
    // reaches both.
    const glb = readFileSync(new URL("../assets/mannequin/mannequin.glb", import.meta.url));
    const check = await clashes(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer, shape);
    const demo = DEMOS["Preacher Curl Machine"]!;
    const pad = demo.gear!.find((g) => g.kind === "block")!;
    if (pad.kind !== "block") throw new Error("no pad");
    const slope = (pad.tilt! * Math.PI) / 180;
    const [up, back] = [[Math.cos(slope), Math.sin(slope)], [Math.sin(slope), -Math.cos(slope)]];
    const into = (dx: number, w: number, [y, z]: number[]) =>
      check({ ...demo, gear: [{ ...pad, at: [pad.at[0] + dx, pad.at[1] + 1.5 * y!, pad.at[2] + 1.5 * z!], size: [w, pad.size[1], pad.size[2]] }] }).gear(0, 0)?.into;
    expect(check(demo).gear(0, 0)?.depth ?? 0).toBeLessThan(1);
    expect(into(18, 14, up!)).toMatch(/^upper_arm/);
    expect(into(0, 22, back!)).toMatch(/^spine/);
  });
  it.each(["shoulders", "hips"] as const)("rest the free hand on the thigh in the bent-over cable raise (%s)", async (shape) => {
    const glb = readFileSync(new URL("../assets/mannequin/mannequin.glb", import.meta.url));
    const c = (await clashes(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer, shape))(DEMOS["Bent-Over Cable Lateral Raise"]!);
    for (const t of [0, 0.5, 1]) expect(c.gap(t, "handR", "thighR"), `at ${t}`).toBeLessThan(1);
  });
  it.each(["shoulders", "hips"] as const)("rest the free elbow on the knee in the one-arm kettlebell row (%s)", async (shape) => {
    // Grant, 2026-12-23: it floated 13 cm above; the skeleton's elbow and knee looked close enough.
    const glb = readFileSync(new URL("../assets/mannequin/mannequin.glb", import.meta.url));
    const c = (await clashes(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer, shape))(DEMOS["One-Arm Kettlebell Row"]!);
    for (const t of [0, 0.5, 1]) expect(Math.min(c.gap(t, "upper_armR", "thighR"), c.gap(t, "forearmR", "thighR")), `at ${t}`).toBeLessThan(1);
  });
  it.each(["shoulders", "hips"] as const)("rest the free fist on the thigh in the one-arm long bar row (%s)", async (shape) => {
    const glb = readFileSync(new URL("../assets/mannequin/mannequin.glb", import.meta.url));
    const c = (await clashes(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer, shape))(DEMOS["One-Arm Long Bar Row"]!);
    for (const t of [0, 0.5, 1]) expect(c.gap(t, "handR", "thighR"), `at ${t}`).toBeLessThan(1);
  });
  it.each(["shoulders", "hips"] as const)("keep the band under the knees in the band-assisted pull-up (%s)", async (shape) => {
    const glb = readFileSync(new URL("../assets/mannequin/mannequin.glb", import.meta.url));
    const c = (await clashes(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer, shape))(DEMOS["Band-Assisted Pull-Up"]!);
    // Touching them (it presses in a little), not hanging clear in front.
    for (const t of [0, 0.5, 1]) expect(c.gear(t, 0)?.into, `at ${t}`).toMatch(/^(thigh|shin)/);
  });
  it.each(["shoulders", "hips"] as const)("rest the forearms on the captain's chair's pads, and a free hand on the hip (%s)", async (shape) => {
    const glb = readFileSync(new URL("../assets/mannequin/mannequin.glb", import.meta.url));
    const check = await clashes(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer, shape);
    const chair = DEMOS["Captain's Chair Knee Raise"]!;
    // The left pad, 1 cm higher, presses into the forearm: so it's less than that away.
    const pad = chair.gear![0] as Extract<Gear, { kind: "block" }>;
    const raised = check({ ...chair, gear: [{ ...pad, at: [pad.at[0], pad.at[1] + 1, pad.at[2]] }] });
    for (const t of [0, 0.5, 1]) expect(raised.gear(t, 0)?.into, `at ${t}`).toMatch(/^(fore|upper_)arm/);
    for (const name of ["Cable Hip Adduction", "Dumbbell Side Bend", "Dumbbell One-Arm Shoulder Press", "Standing One-Arm Cable Curl", "One-Arm Cable Triceps Extension", "Dumbbell One-Arm Triceps Extension"]) {
      const d = check(DEMOS[name]!); // after the chair: they share one model
      for (const t of [0, 0.5, 1]) expect(Math.min(d.gap(t, "handR", "torso"), d.gap(t, "handR", "thighR")), `${name} at ${t}`).toBeLessThan(1);
    }
  });
  it.each(["shoulders", "hips"] as const)("rest the forearms on the thighs in the seated wrist curls (%s)", async (shape) => {
    const glb = readFileSync(new URL("../assets/mannequin/mannequin.glb", import.meta.url));
    const check = await clashes(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer, shape);
    for (const name of ["Seated Palms-Up Barbell Wrist Curl", "Seated Palms-Down Barbell Wrist Curl"]) {
      const d = check(DEMOS[name]!);
      for (const t of [0, 0.5, 1]) for (const k of ["L", "R"]) expect(d.gap(t, `forearm${k}`, `thigh${k}`), `${name} at ${t}`).toBeLessThan(1);
    }
  });
  it.each(["shoulders", "hips"] as const)("rest the knees on the glute-ham pad and the belly on the reverse hyper's (%s)", async (shape) => {
    const glb = readFileSync(new URL("../assets/mannequin/mannequin.glb", import.meta.url));
    const check = await clashes(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer, shape);
    // 1.5 cm higher, the pad presses into them.
    for (const [name, part] of [["Glute-Ham Raise", /^(shin|thigh)/], ["Reverse Hyperextension", /^spine/]] as const) {
      const pad = DEMOS[name]!.gear![0] as Extract<Gear, { kind: "block" }>;
      const raised = check({ ...DEMOS[name]!, gear: [{ ...pad, at: [pad.at[0], pad.at[1] + 1.5, pad.at[2]] }] });
      for (const t of [0.3, 0.6, 1]) expect(raised.gear(t, 0)?.into, `${name} at ${t}`).toMatch(part);
    }
  });
  it.each(["shoulders", "hips"] as const)("rest a lying body's back on the floor (%s)", async (shape) => {
    // 2026-12-23: with the feet planted, the floor presses and the sit-up floated 7 cm up. A slab 4 cm
    // high under the hips reaches them.
    const glb = readFileSync(new URL("../assets/mannequin/mannequin.glb", import.meta.url));
    const check = await clashes(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer, shape);
    const lying = Object.entries(DEMOS).filter(([, d]) => d.ground && !d.gear && d.start.torso < -80);
    expect(lying.length).toBeGreaterThan(4);
    const floating = lying.filter(([, d]) => {
      const s = skeleton(d.start);
      // The left ankle stands at 0, or the hips when they hold the body there.
      const z = typeof d.ground === "string" ? 0 : s.hip[2] - s.legs[0]!.end[2];
      return !/^(spine|thigh)/.test(check({ ...d, prop: "none", gear: [{ kind: "block", at: [0, -6, z - 10], size: [40, 20, 30] }] }).gear(0, 0)?.into ?? "");
    });
    expect(floating.map(([n]) => n)).toEqual([]);
  });
  it.each(["shoulders", "hips"] as const)("keep a sitting or lying body on the floor all through the rep (%s)", async (shape) => {
    // Grant, 2026-12-24: the Russian twist's hips floated 11 cm up, its feet holding it there. The
    // sit-up's did too, once it left its back.
    const glb = readFileSync(new URL("../assets/mannequin/mannequin.glb", import.meta.url));
    const check = await clashes(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer, shape);
    const heldUp = ["Plank", "Inverted Row with Straps"]; // low, but by the hands and feet
    const floating = Object.entries(DEMOS).flatMap(([name, d]) => {
      if (!d.ground || d.gear?.some((g) => g.kind === "block" || g.kind === "bench") || heldUp.includes(name)) return [];
      const c = check(d);
      return [0, 0.5, 1].flatMap((t) => {
        const torso = c.low(t, "torso");
        const up = Math.min(torso, c.low(t, "thighL"), c.low(t, "thighR"));
        return torso < 20 && up > 2.5 ? [`${name} ${up.toFixed(1)} cm up at ${t}`] : [];
      });
    });
    expect(floating).toEqual([]);
  });
  it.each(["shoulders", "hips"] as const)("rest the side jackknife's top hand on the head and its lower one on the floor (%s)", async (shape) => {
    const glb = readFileSync(new URL("../assets/mannequin/mannequin.glb", import.meta.url));
    const c = (await clashes(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer, shape))(DEMOS["Side Jackknife"]!);
    for (const t of [0, 0.5, 1]) {
      expect(c.gap(t, "handR", "head"), `at ${t}`).toBeLessThan(1);
      expect(c.low(t, "handL"), `at ${t}`).toBeLessThan(3.5);
    }
  });
  it("catch a thin square bar through the chest, between the skin's points", async () => {
    // Grant, 2026-12-23: the wide incline push-up's bar ran 4.6 cm into the chest and passed, since
    // only round bars were checked along their length.
    const glb = readFileSync(new URL("../assets/mannequin/mannequin.glb", import.meta.url));
    const check = await clashes(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer, "shoulders");
    const demo = DEMOS["Wide Incline Push-Up"]!;
    const nearer = (g: Gear): Gear => (g.kind === "block" ? { ...g, at: [g.at[0], g.at[1] + 4, g.at[2] - 3] } : g);
    expect(worst(check({ ...demo, gear: demo.gear!.map(nearer) }).gear, MAX_GEAR)).toMatch(/^gear .* into spine/);
  });
  it("only excuse demos that exist", () => {
    expect(Object.keys(RESTS).filter((n) => !DEMOS[n])).toEqual([]);
  });
});
