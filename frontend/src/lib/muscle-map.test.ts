import { describe, expect, it } from "vitest";
import { MUSCLES } from "./api";
import { PRIMARY, SECONDARY, muscleLevels } from "./muscle-map";
import { REGIONS } from "./muscles";
import { HELD, effort, progress } from "./pose3d";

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
