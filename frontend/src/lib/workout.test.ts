import { describe, expect, it } from "vitest";
import type { EntryWithExercise, Exercise } from "./api";
import { byExercise, dayTitle, formatMinutes, nextStep, routineSteps, workoutDay, workoutStats } from "./workout";

const ex = (id: number, name: string, muscle_group: string): Exercise => ({
  id,
  name,
  equipment: "Barbell",
  muscle_group,
  custom: false,
  retired: false,
});
const SQUAT = ex(1, "Back Squat", "Legs");
const BENCH = ex(2, "Bench Press", "Chest");
const ROW = ex(3, "Barbell Row", "Back");

let id = 0;
const entry = (exercise: Exercise, time: string, more: Partial<EntryWithExercise> = {}): EntryWithExercise => ({
  id: ++id,
  exercise_id: exercise.id,
  exercise,
  weight: 100,
  unit: "lb",
  reps: 5,
  sets: 3,
  set_details: [],
  performed_at: `2026-12-01T${time}:00Z`,
  workout_id: null,
  ...more,
});

describe("workoutStats", () => {
  it("totals the workout, times it and lists groups by sets", () => {
    const s = workoutStats(
      [entry(SQUAT, "17:00", { sets: 5 }), entry(BENCH, "17:20"), entry(SQUAT, "17:45", { sets: 2 })],
      "lb",
    );
    expect(s).toMatchObject({ sets: 10, minutes: 45, exercises: ["Back Squat", "Bench Press"] });
    expect(s.groups).toEqual([
      { group: "Legs", sets: 7 },
      { group: "Chest", sets: 3 },
    ]);
  });

  it("formats durations", () => {
    expect([0, 45, 60, 65].map(formatMinutes)).toEqual(["", "45 min", "1 h", "1 h 5 min"]);
  });
});

describe("routineSteps", () => {
  it("marks steps done in order, counting repeats", () => {
    const routine = [SQUAT, BENCH, SQUAT, ROW];
    const steps = routineSteps(routine, [entry(SQUAT, "17:00"), entry(BENCH, "17:10")]);
    expect(steps.map((s) => s.done)).toEqual([true, true, false, false]);
    expect(nextStep(steps)?.exercise.name).toBe("Back Squat");
  });

  it("is finished when every step has an entry", () => {
    const steps = routineSteps([BENCH], [entry(BENCH, "17:00"), entry(BENCH, "17:05")]);
    expect(nextStep(steps)).toBeUndefined();
  });
});

// Local noon on a day, so the test passes in any time zone.
const noon = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12).toISOString();

describe("workoutDay", () => {
  it("is the first entry's day, or the day it was started", () => {
    const started = { created_at: noon(2026, 12, 3) };
    expect(workoutDay({ ...started, entries: [] })).toBe("2026-12-03");
    const backfilled = entry(SQUAT, "00:00", { performed_at: noon(2026, 11, 28) });
    expect(workoutDay({ ...started, entries: [backfilled] })).toBe("2026-11-28");
  });
});

describe("dayTitle", () => {
  it("names the day after its routines, once each", () => {
    expect(dayTitle([])).toBeNull();
    expect(dayTitle([{ name: "Push" }])).toBe("Push");
    expect(dayTitle([{ name: "Push" }, { name: "Pull" }, { name: "Push" }])).toBe("Push + Pull");
  });
});

describe("byExercise", () => {
  it("one row per exercise, in the order first done", () => {
    const a = entry(SQUAT, "09:00");
    const b = entry(BENCH, "09:10");
    const c = entry(SQUAT, "09:20");
    expect(byExercise([a, b, c])).toEqual([
      { exercise: SQUAT, entries: [a, c] },
      { exercise: BENCH, entries: [b] },
    ]);
  });
});
