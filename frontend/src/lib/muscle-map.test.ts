import { describe, expect, it } from "vitest";
import { MUSCLES } from "./api";
import { PRIMARY, SECONDARY, muscleLevels, regionAt, type Landmarks, type VertexSpot } from "./muscle-map";
import { REGIONS } from "./muscles";
import { HELD, effort, progress } from "./pose3d";

// About the mannequin's own rest pose, in centimetres.
const M: Landmarks = { shoulderY: 142, shoulderOut: 18, hipY: 90, neckY: 150 };
const spot = (s: Partial<VertexSpot>): VertexSpot => ({ bone: "spine003", y: 130, out: 0, front: 5, along: 0, ...s });

describe("regionAt", () => {
  it("finds the torso's muscles front and back", () => {
    expect(regionAt(spot({ y: 132, out: 8, front: 8 }), M)).toBe("chest");
    expect(regionAt(spot({ bone: "spine001", y: 105, out: 5, front: 8 }), M)).toBe("abdominals");
    expect(regionAt(spot({ y: 145, out: 6, front: -6 }), M)).toBe("traps");
    expect(regionAt(spot({ y: 125, out: 4, front: -8 }), M)).toBe("middle back");
    expect(regionAt(spot({ y: 120, out: 12, front: -6 }), M)).toBe("lats");
    expect(regionAt(spot({ bone: "spine", y: 100, out: 4, front: -8 }), M)).toBe("lower back");
    expect(regionAt(spot({ bone: "pelvis", y: 92, out: 8, front: -8 }), M)).toBe("glutes");
    expect(regionAt(spot({ bone: "spine004", y: 152, front: -3 }), M)).toBe("traps");
  });

  it("wraps the lats round the flanks and caps the shoulder with the deltoid", () => {
    expect(regionAt(spot({ y: 120, out: 15, front: 2 }), M)).toBe("lats");
    expect(regionAt(spot({ bone: "shoulder", y: 143, out: 16, front: 3 }), M)).toBe("shoulders");
    expect(regionAt(spot({ bone: "upper_arm", y: 138, along: 0.1, front: 0 }), M)).toBe("shoulders");
  });

  it("splits the limbs front and back", () => {
    expect(regionAt(spot({ bone: "upper_arm", along: 0.6, front: 3 }), M)).toBe("biceps");
    expect(regionAt(spot({ bone: "upper_arm", along: 0.6, front: -3 }), M)).toBe("triceps");
    expect(regionAt(spot({ bone: "forearm", along: 0.5 }), M)).toBe("forearms");
    expect(regionAt(spot({ bone: "thigh", y: 70, front: 4 }), M)).toBe("quadriceps");
    expect(regionAt(spot({ bone: "thigh", y: 65, front: -4 }), M)).toBe("hamstrings");
    expect(regionAt(spot({ bone: "thigh", y: 84, front: -4 }), M)).toBe("glutes");
    expect(regionAt(spot({ bone: "shin", y: 35, along: 0.3, front: -4 }), M)).toBe("calves");
  });

  it("leaves the head, hands, feet and shins' fronts plain", () => {
    expect(regionAt(spot({ bone: "spine005", y: 165, front: 3 }), M)).toBeUndefined();
    expect(regionAt(spot({ bone: "hand", along: 0.5 }), M)).toBeUndefined();
    expect(regionAt(spot({ bone: "foot", y: 4 }), M)).toBeUndefined();
    expect(regionAt(spot({ bone: "shin", y: 35, along: 0.3, front: 4 }), M)).toBeUndefined();
  });
});

describe("muscleLevels", () => {
  it("shows primaries strongly and secondaries lighter, primary winning a shared region", () => {
    expect(muscleLevels(["chest"], ["shoulders", "triceps"])).toEqual({ chest: PRIMARY, shoulders: SECONDARY, triceps: SECONDARY });
    // Adductors fold into the quads: a primary quad and a secondary adductor stay primary.
    expect(muscleLevels(["quadriceps"], ["adductors"])).toEqual({ quadriceps: PRIMARY });
    expect(SECONDARY).toBeLessThan(PRIMARY);
  });

  it("covers every catalog muscle with a body map region", () => {
    for (const m of MUSCLES) expect(REGIONS).toContain(Object.keys(muscleLevels([m], []))[0]);
  });
});

describe("effort", () => {
  it("is held at the ends and peaks halfway through each movement, lowering and lifting", () => {
    const phases = Array.from({ length: 1001 }, (_, i) => i / 1000);
    for (const p of phases) {
      const t = progress(p);
      if (t === 0 || t === 1) expect(effort(p)).toBeCloseTo(HELD, 9);
      expect(effort(p)).toBeGreaterThanOrEqual(HELD - 1e-9);

      expect(effort(p)).toBeLessThanOrEqual(1);
    }
    // Halfway through the way down and the way back up.
    const peaks = phases.filter((p) => effort(p) > 0.999);
    expect(peaks.some((p) => p < 0.5)).toBe(true);
    expect(peaks.some((p) => p > 0.5)).toBe(true);
    for (const p of peaks) expect(Math.abs(progress(p) - 0.5)).toBeLessThan(0.05);
  });
});
