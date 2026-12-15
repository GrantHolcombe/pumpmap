import { describe, expect, it } from "vitest";
import type { LogEntry } from "./lifting";
import { quickWeights, weightIncrement } from "./weights";

const entry = (weight: number, day: string, unit: "lb" | "kg" = "lb"): LogEntry => ({
  id: Math.random(),
  exercise_id: 1,
  weight,
  unit,
  reps: 5,
  sets: 3,
  set_details: [],
  performed_at: `${day}T17:00:00Z`,
});
const squat = { equipment: "Barbell", muscle_group: "Legs" };
const curl = { equipment: "Dumbbell", muscle_group: "Arms" };

describe("quickWeights", () => {
  it("bands: none", () => {
    expect(quickWeights({ equipment: "Band", muscle_group: "Arms" }, "lb", [])).toEqual([]);
  });

  it("without history: a starting range by equipment, heavier for legs", () => {
    expect(quickWeights(squat, "lb", [])).toEqual([95, 135, 185, 225]);
    expect(quickWeights({ equipment: "Barbell", muscle_group: "Chest" }, "lb", [])).toEqual([45, 65, 95, 135]);
    expect(quickWeights(curl, "lb", [])).toEqual([10, 15, 20, 25]);
    // In kg: converted and rounded to plate steps.
    expect(quickWeights(squat, "kg", [])).toEqual([42.5, 60, 85, 102.5]); // 95, 135, 185, 225 lb
  });

  it("with history: two lighter, your last, and one past your best", () => {
    const history = [entry(185, "2026-11-20"), entry(205, "2026-11-25"), entry(195, "2026-12-01")];
    expect(quickWeights(squat, "lb", history)).toEqual([185, 190, 195, 210]);
  });

  it("uses smaller steps for light weights and pads to four near zero", () => {
    expect(quickWeights(curl, "lb", [entry(20, "2026-12-01")])).toEqual([15, 17.5, 20, 22.5]);
    expect(quickWeights(curl, "lb", [entry(2.5, "2026-12-01")])).toEqual([0, 2.5, 5, 7.5]);
  });

  it("converts history logged in the other unit", () => {
    expect(quickWeights(squat, "kg", [entry(225, "2026-12-01", "lb")])).toEqual([97.5, 100, 102.5, 105]);
  });
});

describe("weightIncrement", () => {
  it("is plate-friendly per unit", () => {
    expect([weightIncrement(20, "lb"), weightIncrement(135, "lb"), weightIncrement(10, "kg"), weightIncrement(60, "kg")]).toEqual([2.5, 5, 1, 2.5]);
  });
});
