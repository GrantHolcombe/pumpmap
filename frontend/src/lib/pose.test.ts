import { describe, expect, it } from "vitest";
import { pose } from "./demos";
import { FLOOR, at, capsule, ease, frame, mixPose, outOfLimits, place, viewBox, type Demo } from "./pose";

const standing = pose({});
const near = (k: ReturnType<typeof place>) => ({
  arm: k.arms.find((a) => a.side === "near")!,
  leg: k.legs.find((l) => l.side === "near")!,
});

describe("place (forward kinematics)", () => {
  it("stands tall: feet under hips, head on top, arms hanging", () => {
    const k = place(standing, { point: "hip", x: 100, y: 100 }, "side", "shoulders");
    const { arm, leg } = near(k);
    expect(k.shoulder[0]).toBeCloseTo(100);
    expect(k.shoulder[1]).toBeLessThan(100);
    expect(k.head[1]).toBeLessThan(k.shoulder[1]);
    expect(leg.ankle[0]).toBeCloseTo(100);
    expect(leg.ankle[1]).toBeCloseTo(100 + 44 + 42);
    expect(leg.toe[0]).toBeGreaterThan(leg.ankle[0]); // feet point the way the figure faces
    expect(arm.hand[0]).toBeCloseTo(100);
    expect(arm.hand[1]).toBeGreaterThan(k.shoulder[1]);
  });

  it("turns each joint the documented way", () => {
    const at = (p: Parameters<typeof pose>[0]) => near(place(pose(p), { point: "hip", x: 0, y: 0 }, "side", "shoulders"));
    // Shoulder 90: arm reaches forward. Elbow 90 from hanging: forearm forward (a curl).
    expect(at({ arms: { shoulder: 90 } }).arm.hand[0]).toBeGreaterThan(60);
    const curl = at({ arms: { elbow: 90 } }).arm;
    expect(curl.hand[0] - curl.elbow[0]).toBeGreaterThan(25);
    // Hip 90: thigh forward. Knee 90 from standing: shin back.
    const seated = at({ legs: { hip: 90 } }).leg;
    expect(seated.knee[0]).toBeCloseTo(44);
    const kneel = at({ legs: { knee: 90 } }).leg;
    expect(kneel.ankle[0]).toBeLessThan(kneel.knee[0] - 40);
    // Torso -90: lying on the back, head to the left.
    expect(place(pose({ torso: -90 }), { point: "hip", x: 0, y: 0 }, "side", "shoulders").head[0]).toBeLessThan(-60);
  });

  it("puts the anchor point exactly where the keyframe says", () => {
    const k = place(pose({ legs: { hip: 100, knee: 100, ankle: -20 }, torso: 40 }), { point: "ankleNear", x: 90, y: 189 }, "side", "hips");
    expect(near(k).leg.ankle[0]).toBeCloseTo(90);
    expect(near(k).leg.ankle[1]).toBeCloseTo(189);
  });

  it("tips the forearm down with a negative front-view elbow", () => {
    const k = place(pose({ arms: { shoulder: 92, elbow: -14 } }), { point: "hip", x: 100, y: 100 }, "front", "shoulders");
    for (const a of k.arms) expect(a.hand[1]).toBeGreaterThan(a.elbow[1] + 3);
  });

  it("mirrors the far side in the front view", () => {
    const k = place(pose({ arms: { shoulder: 90 } }), { point: "hip", x: 100, y: 100 }, "front", "shoulders");
    const [a, b] = k.arms;
    expect(a!.hand[0] - 100).toBeCloseTo(-(b!.hand[0] - 100));
    expect(a!.hand[1]).toBeCloseTo(b!.hand[1]);
  });

  it("draws the two figures differently", () => {
    const d = (shape: "shoulders" | "hips") =>
      at({ view: "front", start: { pose: standing, anchor: { point: "hip", x: 100, y: 100 } }, end: { pose: standing, anchor: { point: "hip", x: 100, y: 100 } }, props: [] }, 0, shape)
        .arms[0]!.shoulder[0];
    expect(d("shoulders")).not.toBeCloseTo(d("hips"));
  });
});

describe("easing and the loop", () => {
  const squat: Demo = {
    view: "side",
    start: { pose: standing, anchor: { point: "ankleNear", x: 96, y: FLOOR - 3 } },
    end: { pose: pose({ torso: 40, legs: { hip: 120, knee: 110, ankle: -25 } }), anchor: { point: "ankleNear", x: 96, y: FLOOR - 3 } },
    props: [],
  };

  it("eases from 0 to 1, slowly at both ends", () => {
    expect(ease(0)).toBe(0);
    expect(ease(1)).toBe(1);
    expect(ease(0.5)).toBeCloseTo(0.5);
    expect(ease(0.1)).toBeLessThan(0.1);
    expect(ease(-1)).toBe(0);
  });

  it("mixes angles linearly", () => {
    const m = mixPose(standing, pose({ torso: 40, legs: { knee: 100 } }), 0.25);
    expect(m.torso).toBe(10);
    expect(m.legNear.knee).toBe(25);
  });

  it("holds, moves, holds and comes back, keeping the anchored feet still", () => {
    const hipY = (p: number) => frame(squat, p, "shoulders").hip[1];
    expect(hipY(0)).toBeCloseTo(hipY(0.1)); // held at the start
    expect(hipY(0.5)).toBeGreaterThan(hipY(0) + 30); // at the bottom
    expect(hipY(0.99)).toBeCloseTo(hipY(0), 0); // back up
    expect(hipY(1.25)).toBeCloseTo(hipY(0.25)); // loops
    for (const p of [0, 0.2, 0.4, 0.6]) {
      const ankle = frame(squat, p, "shoulders").legs[0]!.ankle;
      expect(ankle[0]).toBeCloseTo(96);
      expect(ankle[1]).toBeCloseTo(FLOOR - 3);
    }
  });

  it("goes through the mid keyframe half-way", () => {
    const mid = { pose: pose({ torso: 10 }), anchor: squat.start.anchor };
    expect(at({ ...squat, mid }, 0.5, "shoulders").shoulder[0]).toBeCloseTo(at({ ...squat, end: mid }, 1, "shoulders").shoulder[0]);
  });

  it("refuses keyframes pinned by different points", () => {
    expect(() => at({ ...squat, end: { ...squat.end, anchor: { point: "hip", x: 0, y: 0 } } }, 0.5, "shoulders")).toThrow(/different points/);
  });

  it("fits arms overhead into a bigger view box, floor at the bottom", () => {
    expect(viewBox(squat, "shoulders")).toEqual([0, 0, 200, 200]);
    const press = { ...squat, end: { ...squat.start, pose: pose({ arms: { shoulder: 180 } }) } };
    const [, y, w, h] = viewBox(press, "shoulders");
    expect(w).toBeGreaterThan(200);
    expect(w).toBe(h);
    expect(y + h).toBeCloseTo(FLOOR + 6);
  });
});

describe("drawing helpers", () => {
  it("makes a closed capsule path, or a circle for a zero-length one", () => {
    expect(capsule([0, 0], [0, 40], 6, 4)).toMatch(/^M.*Z$/);
    expect(capsule([5, 5], [5, 5], 3, 3)).toContain("A3 3");
  });

  it("flags angles outside the joint limits", () => {
    expect(outOfLimits(standing)).toEqual([]);
    // A front view may tip the forearm down (the top of a lateral raise); a side view may not.
    expect(outOfLimits(pose({ arms: { elbow: -15 } }), "front")).toEqual([]);
    expect(outOfLimits(pose({ armNear: { elbow: -15 } }))).toEqual(["armNear elbow -15"]);
    expect(outOfLimits(pose({ legs: { knee: -10 }, arms: { elbow: 170 } }))).toEqual([
      "armNear elbow 170",
      "armFar elbow 170",
      "legNear knee -10",
      "legFar knee -10",
    ]);
  });
});
