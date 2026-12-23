import { describe, expect, it } from "vitest";
import type { EntryWithExercise, Exercise } from "./api";
import {
  byExercise,
  dayTitle,
  formatMinutes,
  nextStep,
  roundOver,
  routineSteps,
  stepLink,
  workoutDay,
  workoutStats,
} from "./workout";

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

describe("supersets", () => {
  // Squat, then bench and row in turns for three rounds.
  const pair = { superset: 1, rounds: 3 };
  const routine = [SQUAT, { ...BENCH, ...pair }, { ...ROW, ...pair }];
  /** An exercise's entry for the superset, with this many sets so far. */
  const rounds = (exercise: Exercise, n: number, more: Partial<EntryWithExercise> = {}) =>
    entry(exercise, "17:10", {
      superset: 1,
      sets: n,
      set_details: Array.from({ length: n }, () => ({ weight: 100, reps: 5 })),
      ...more,
    });
  const squat = entry(SQUAT, "17:00");

  it("takes turns until every round is done", () => {
    let [bench, row] = [0, 0];
    const order: string[] = [];
    for (;;) {
      const logged = [squat, ...(bench ? [rounds(BENCH, bench)] : []), ...(row ? [rounds(ROW, row)] : [])];
      const next = nextStep(routineSteps(routine, logged));
      if (!next) break;
      order.push(next.label);
      if (next.label === "A1") bench++;
      else row++;
    }
    expect(order).toEqual(["A1", "A2", "A1", "A2", "A1", "A2"]);
  });

  it("does what comes before the superset first", () => {
    expect(nextStep(routineSteps(routine, [rounds(BENCH, 1)]))?.label).toBe("1");
  });

  it("catches up an exercise that's behind, and allows extra rounds", () => {
    const steps = routineSteps(routine, [squat, rounds(BENCH, 4), rounds(ROW, 1)]);
    expect(steps.map((s) => [s.logged, s.done])).toEqual([[1, true], [4, true], [1, false]]);
    expect(nextStep(steps)?.label).toBe("A2");
  });

  it("counts neither warm-ups nor drop sets as rounds", () => {
    const set_details = [
      { weight: 50, reps: 5, kind: "warmup" as const },
      { weight: 100, reps: 5 },
      { weight: 70, reps: 5, kind: "drop" as const },
    ];
    expect(routineSteps(routine, [rounds(BENCH, 3, { set_details })])[1]!.logged).toBe(1);
  });

  it("keeps the same exercise on its own apart from the one in the superset", () => {
    const twice = [...routine, BENCH];
    const both = routineSteps(twice, [squat, rounds(BENCH, 3), rounds(ROW, 3)]);
    expect(both.map((s) => s.done)).toEqual([true, true, true, false]);
    const own = routineSteps(twice, [entry(BENCH, "17:00")]);
    expect(own.map((s) => s.done)).toEqual([false, false, false, true]);
  });

  it("counts sets logged before the exercise was put in a superset", () => {
    expect(routineSteps(routine, [entry(BENCH, "17:00", { sets: 3 })])[1]!.done).toBe(true);
  });

  it("adds up entries in two units", () => {
    const steps = routineSteps(routine, [rounds(BENCH, 2), rounds(BENCH, 1, { unit: "kg" })]);
    expect(steps[1]!.done).toBe(true);
  });

  it("knows when a round is over", () => {
    const over = (...e: EntryWithExercise[]) => roundOver(routineSteps(routine, e), 1);
    expect([over(), over(rounds(BENCH, 1)), over(rounds(BENCH, 1), rounds(ROW, 1))]).toEqual([true, false, true]);
  });

  it("links to the step, saying which superset", () => {
    const [first, second] = routineSteps(routine, []);
    expect(stepLink(9, "2026-12-15", first!)).toBe("/exercise/1?workout=9&day=2026-12-15");
    expect(stepLink(9, null, second!)).toBe("/exercise/2?workout=9&superset=1");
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
