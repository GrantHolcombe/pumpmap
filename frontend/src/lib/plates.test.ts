import { describe, expect, it } from "vitest";
import {
  barWeight,
  formatPlates,
  loadBar,
  nearestLoadable,
  usesPlates,
  warmupSets,
  withWarmups,
  workingWeight,
} from "./plates";

describe("barWeight", () => {
  it("uses each bar's own label in each unit, and standard when unset", () => {
    expect(barWeight("standard", "lb")).toBe(45);
    expect(barWeight("standard", "kg")).toBe(20);
    expect(barWeight("light", "lb")).toBe(35);
    expect(barWeight("training", "kg")).toBe(10);
    expect(barWeight(undefined, "lb")).toBe(45);
  });
});

describe("usesPlates", () => {
  it("is barbell exercises on a straight bar", () => {
    expect(usesPlates({ name: "Back Squat", equipment: "Barbell" })).toBe(true);
    expect(usesPlates({ name: "My Pin Press", equipment: "Barbell" })).toBe(true);
    expect(usesPlates({ name: "EZ-Bar Curl", equipment: "Barbell" })).toBe(false);
    expect(usesPlates({ name: "Trap Bar Deadlift", equipment: "Barbell" })).toBe(false);
    expect(usesPlates({ name: "Goblet Squat", equipment: "Dumbbell" })).toBe(false);
    expect(usesPlates(undefined)).toBe(false);
  });
});

describe("loadBar", () => {
  it("puts the heaviest plates on first, the same each side", () => {
    expect(loadBar(225, "lb", "standard")).toMatchObject({ perSide: [45, 45], total: 225, exact: true });
    expect(loadBar(185, "lb", "standard").perSide).toEqual([45, 25]);
    expect(loadBar(100, "kg", "standard").perSide).toEqual([25, 15]);
    expect(loadBar(62.5, "kg", "standard").perSide).toEqual([20, 1.25]);
  });

  it("counts the chosen bar", () => {
    expect(loadBar(135, "lb", "light").perSide).toEqual([45, 5]);
    expect(loadBar(50, "kg", "training").perSide).toEqual([20]);
  });

  it("an empty bar has no plates", () => {
    expect(loadBar(45, "lb", "standard")).toMatchObject({ perSide: [], exact: true, belowBar: false });
  });

  it("a weight it can't make gets the closest one under it", () => {
    expect(loadBar(187, "lb", "standard")).toMatchObject({ perSide: [45, 25], total: 185, exact: false });
  });

  it("under the bar says so", () => {
    expect(loadBar(30, "lb", "standard")).toMatchObject({ belowBar: true, total: 45, exact: false });
  });
});

describe("formatPlates", () => {
  it("groups repeated plates", () => {
    expect(formatPlates([45, 45, 45, 10, 2.5])).toBe("45 × 3 + 10 + 2.5");
    expect(formatPlates([25, 1.25])).toBe("25 + 1.25");
    expect(formatPlates([])).toBe("Empty bar");
  });
});

describe("nearestLoadable", () => {
  it("rounds to pairs of the smallest plate, never under the bar", () => {
    expect(nearestLoadable(91, "lb", "standard")).toBe(90);
    expect(nearestLoadable(93, "lb", "standard")).toBe(95);
    expect(nearestLoadable(41, "kg", "standard")).toBe(40);
    expect(nearestLoadable(20, "lb", "standard")).toBe(45);
  });
});

describe("warmupSets", () => {
  const weights = (sets: { weight: number; reps?: number | null }[]) => sets.map((s) => `${s.weight}×${s.reps}`);

  it("ramps: empty bar twice, then about 40, 60 and 80 percent", () => {
    const sets = warmupSets(225, "lb", "standard");
    expect(weights(sets)).toEqual(["45×5", "45×5", "90×5", "135×3", "180×2"]);
    expect(sets.every((s) => s.kind === "warmup")).toBe(true);
    expect(weights(warmupSets(100, "kg", "standard"))).toEqual(["20×5", "20×5", "40×5", "60×3", "80×2"]);
  });

  it("skips steps that would be the bar again or not lighter than the work", () => {
    expect(weights(warmupSets(95, "lb", "standard"))).toEqual(["45×5", "45×5", "55×3", "75×2"]);
    expect(weights(warmupSets(50, "lb", "standard"))).toEqual(["45×5", "45×5"]);
  });

  it("none at or under the empty bar", () => {
    expect(warmupSets(45, "lb", "standard")).toEqual([]);
    expect(warmupSets(0, "kg", "standard")).toEqual([]);
  });
});

describe("workingWeight and withWarmups", () => {
  const sets = [
    { weight: 45, reps: 10, kind: "warmup" as const },
    { weight: 185, reps: 5 },
    { weight: 195, reps: 3, rpe: 9 },
  ];

  it("works up to the heaviest working set", () => {
    expect(workingWeight(sets)).toBe(195);
    expect(workingWeight([])).toBe(0);
  });

  it("replaces old warm-ups and puts the new ones first", () => {
    const warm = warmupSets(195, "lb", "standard");
    const out = withWarmups(sets, warm);
    expect(out.slice(0, warm.length)).toEqual(warm);
    expect(out.slice(warm.length)).toEqual([sets[1], sets[2]]);
  });
});
