import { describe, expect, it } from "vitest";
import { ARM, BUILDS, reshape } from "./body-build";
import { add, len, sub, type V } from "./pose3d";

const hips = BUILDS.hips!;
/** The same spot on the body (or the arm), reshaped. */
const body = (p: V) => reshape(hips, p, 0);
const arm = (p: V) => reshape(hips, p, 1);

describe("mannequin builds", () => {
  it("leaves the model as it comes for broader shoulders", () => {
    expect(BUILDS.shoulders).toBeUndefined();
  });

  it("widens the hips and thighs, and narrows the waist, ribcage and shoulders", () => {
    expect(body([15, 90, 0])[0]).toBeGreaterThan(17);
    expect(body([16, 72, 0])[0]).toBeGreaterThan(17);
    expect(body([13.4, 110, 0])[0]).toBeLessThan(12.2);
    expect(body([15, 125, 0])[0]).toBeLessThan(13.8);
    // The outside of the shoulder, 6 cm square to the arm from its joint, comes in.
    const edge = add(ARM[0], [5.05, 3.23, 0]);
    expect(len(sub(arm(edge), ARM[0]))).toBeLessThan(5.2);
  });

  it("never moves anything up or down on the body, so feet stay flat and heights match", () => {
    for (let y = 0; y <= 172; y += 4) for (const f of [-8, 0, 8]) expect(body([10, y, f])[1]).toBe(y);
  });

  it("leaves the feet, shins and head alone", () => {
    for (const y of [0, 7, 30, 46, 158, 170]) expect(body([7, y, 5])).toEqual([7, y, 5]);
  });

  it("thins the arm around its own bones, and leaves the hand its size so it still closes on a bar", () => {
    for (const joint of ARM) expect(len(sub(arm(joint), joint))).toBeCloseTo(0);
    const off: V = [0, 0, 4];
    const elbow = sub(arm(add(ARM[1], off)), ARM[1]);
    expect(len(elbow)).toBeLessThan(3.7);
    const knuckle: V = [50, 88, 4];
    arm(knuckle).forEach((x, i) => expect(x).toBeCloseTo(knuckle[i]!));
  });

  it("treats both sides alike", () => {
    for (const w of [0, 0.4, 1]) {
      const [x, y, z] = reshape(hips, [18, 134, -5], w);
      expect(reshape(hips, [-18, 134, -5], w)).toEqual([-x, y, z]);
    }
  });

  it("has no steps between its rings", () => {
    for (let y = 40; y < 165; y += 0.25) {
      const [a, b] = [body([15, y, 10]), body([15, y + 0.25, 10])];
      expect(Math.abs(b[0] - a[0]), `width at ${y}`).toBeLessThan(0.12);
      expect(Math.abs(b[2] - a[2]), `depth at ${y}`).toBeLessThan(0.12);
    }
    const heights = hips.rings.map((r) => r[0]);
    expect(heights).toEqual([...heights].sort((a, b) => a - b));
  });
});
