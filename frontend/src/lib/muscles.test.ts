import { describe, expect, it } from "vitest";
import { MUSCLES } from "./api";
import { exerciseWeights, GROUP_OF, REGION_LABELS, REGION_OF, REGIONS } from "./muscles";
import { MAIN_GROUPS } from "./summary";

describe("muscle regions", () => {
  it("draws every muscle somewhere, and every region belongs to a main group", () => {
    for (const m of MUSCLES) expect(REGIONS).toContain(REGION_OF[m]);
    for (const r of REGIONS) {
      expect(MAIN_GROUPS).toContain(GROUP_OF[r]);
      expect(REGION_LABELS[r]).toBeTruthy();
    }
  });

  it("folds the small muscles into a neighbor", () => {
    expect([REGION_OF.neck, REGION_OF.adductors, REGION_OF.abductors]).toEqual(["traps", "quadriceps", "glutes"]);
  });
});

describe("exerciseWeights", () => {
  const weights = (e: Parameters<typeof exerciseWeights>[0]) => {
    const w = exerciseWeights(e);
    return { regions: Object.fromEntries(w.regions), groups: Object.fromEntries(w.groups), viaFullBody: w.viaFullBody };
  };

  it("counts primary fully and secondary half; a group takes its top muscle", () => {
    expect(weights({ muscle_group: "Chest", primary_muscles: ["chest"], secondary_muscles: ["shoulders", "triceps"] })).toEqual({
      regions: { chest: 1, shoulders: 0.5, triceps: 0.5 },
      groups: { Chest: 1, Shoulders: 0.5, Arms: 0.5 },
      viaFullBody: false,
    });
  });

  it("lets a primary muscle win over a secondary one folded into the same region", () => {
    const w = weights({ muscle_group: "Legs", primary_muscles: ["adductors"], secondary_muscles: ["quadriceps"] });
    expect(w.regions).toEqual({ quadriceps: 1 });
  });

  it("uses the group without muscles: its whole group, or half of everything for full body", () => {
    expect(weights({ muscle_group: "Arms" }).regions).toEqual({ biceps: 1, triceps: 1, forearms: 1 });
    const full = weights({ muscle_group: "Full body", primary_muscles: [], secondary_muscles: [] });
    expect(Object.keys(full.regions)).toHaveLength(REGIONS.length);
    expect(full.groups).toEqual({ Chest: 0.5, Back: 0.5, Legs: 0.5, Shoulders: 0.5, Arms: 0.5, Core: 0.5 });
    expect(full.viaFullBody).toBe(true);
  });

  it("counts nothing for cardio or Other without muscles, but Other with muscles counts", () => {
    expect(weights({ muscle_group: "Cardio", primary_muscles: ["quadriceps"] }).regions).toEqual({});
    expect(weights({ muscle_group: "Other" }).regions).toEqual({});
    expect(weights({ muscle_group: "Other", primary_muscles: ["forearms"] }).groups).toEqual({ Arms: 1 });
  });
});
