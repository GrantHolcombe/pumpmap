import { describe, expect, it } from "vitest";
import {
  compareForm,
  formLift,
  formSets,
  growingEntries,
  logBody,
  newRecords,
  prefill,
  previousEntry,
  priorEntries,
  recordsHeld,
  roundsSoFar,
  type LogForm,
} from "./log-form";
import { personalRecords, type LogEntry, type PRKind, type SetValues } from "./lifting";

const form = (over: Partial<LogForm> = {}): LogForm => ({
  unit: "lb",
  measure: "reps",
  cardio: false,
  superset: null,
  mode: "quick",
  weight: 0,
  amount: 8,
  sets: 3,
  setRows: [],
  minutes: 30,
  seconds: 0,
  distance: NaN,
  ...over,
});
const entry = (over: Partial<LogEntry> = {}): LogEntry => ({
  id: 1,
  exercise_id: 1,
  weight: 100,
  unit: "lb",
  reps: 5,
  sets: 3,
  set_details: [],
  performed_at: "2026-12-20T18:00:00Z",
  ...over,
});
const set = (weight: number, reps: number, over: Partial<SetValues> = {}): SetValues => ({ weight, reps, ...over });
/** A per-set entry, summarized the way the API does. */
const perSet = (sets: SetValues[], over: Partial<LogEntry> = {}) => {
  const top = sets.reduce((a, b) => (b.weight > a.weight ? b : a));
  return entry({ weight: top.weight, reps: top.reps ?? null, sets: sets.length, set_details: sets, ...over });
};
const cardioEntry = (over: Partial<LogEntry> = {}) =>
  entry({ weight: null, reps: null, sets: null, duration_seconds: 1530, ...over });

describe("prefill", () => {
  it("repeats a quick last time, in quick mode whatever Settings says", () => {
    expect(prefill(form({ mode: "sets" }), entry())).toEqual({ mode: "quick", weight: 100, amount: 5, sets: 3 });
  });

  it("with no history keeps the weight and sets, and starts from the usual amount", () => {
    expect(prefill(form({ amount: 99 }), undefined)).toEqual({ amount: 8 });
    expect(prefill(form({ measure: "time" }), undefined)).toEqual({ amount: 30 });
    expect(prefill(form({ mode: "sets", weight: 45, sets: 2 }), undefined)).toEqual({
      amount: 8,
      setRows: [set(45, 8), set(45, 8)],
    });
  });

  it("starts fresh when last time measured something else, as after a change of type", () => {
    expect(prefill(form({ measure: "time" }), entry())).toEqual({ amount: 30 });
    expect(prefill(form(), cardioEntry())).toEqual({ amount: 8 });
  });

  it("repeats per-set rows, keeping warm-ups but not that day's RPE and notes", () => {
    const last = perSet([set(45, 10, { kind: "warmup" }), set(100, 5, { rpe: 9, note: "belt" })]);
    const next = prefill(form(), last);
    expect(next.mode).toBe("sets");
    expect(next.setRows).toEqual([set(45, 10, { kind: "warmup" }), set(100, 5)]);
  });

  it("converts weights and carry distances when the unit has changed", () => {
    expect(prefill(form({ unit: "kg" }), entry())).toMatchObject({ weight: 45.36, amount: 5 });
    const carry = entry({ reps: null, distance: 40 });
    expect(prefill(form({ unit: "kg", measure: "distance" }), carry)).toMatchObject({ weight: 45.36, amount: 36.58 });
    // A hold's seconds don't convert.
    expect(prefill(form({ unit: "kg", measure: "time" }), entry({ reps: null, seconds: 45 })).amount).toBe(45);
  });

  it("splits a cardio time, and leaves distance empty when there was none", () => {
    expect(prefill(form({ cardio: true }), cardioEntry())).toEqual({ minutes: 25, seconds: 30, distance: NaN });
    expect(prefill(form({ cardio: true }), undefined)).toEqual({ distance: NaN });
    const run = cardioEntry({ cardio_distance: 3.1 });
    expect(prefill(form({ cardio: true, unit: "kg" }), run).distance).toBeCloseTo(4.99, 2);
  });
});

describe("prefill for a superset round", () => {
  const round = form({ superset: 1 });
  const last = perSet([set(45, 10, { kind: "warmup" }), set(100, 8), set(105, 6), set(110, 4)]);

  it("follows last time's working sets while this time matches", () => {
    expect(prefill(round, last)).toEqual({ mode: "quick", weight: 100, amount: 8, sets: 1 });
    expect(prefill(round, last, [set(100, 8)])).toMatchObject({ weight: 105, amount: 6 });
    // A warm-up done now isn't one of the rounds either.
    expect(prefill(round, last, [set(45, 5, { kind: "warmup" }), set(100, 8)])).toMatchObject({ weight: 105 });
  });

  it("repeats the set just done once anything differs", () => {
    expect(prefill(round, last, [set(100, 9)])).toMatchObject({ weight: 100, amount: 9 });
    expect(prefill(round, last, [set(100, 8), set(120, 6)])).toMatchObject({ weight: 120, amount: 6 });
  });

  it("repeats the set just done past the end of last time", () => {
    const all = [set(100, 8), set(105, 6), set(110, 4)];
    expect(prefill(round, last, all)).toMatchObject({ weight: 110, amount: 4 });
    expect(prefill(round, last, [...all, set(110, 4)])).toMatchObject({ weight: 110, amount: 4 });
  });

  it("starts at zero with no history, then repeats round 1", () => {
    expect(prefill(round, undefined)).toEqual({ mode: "quick", weight: 0, amount: 8, sets: 1 });
    expect(prefill(round, undefined, [set(50, 12)])).toMatchObject({ weight: 50, amount: 12 });
  });

  it("still follows last time when it was logged in the other unit", () => {
    const kg = entry({ unit: "kg", weight: 50, reps: 8, sets: 2 });
    const first = prefill(round, kg);
    expect(first.weight).toBe(110.23);
    expect(prefill(round, kg, [set(first.weight!, 8)])).toMatchObject({ weight: 110.23, amount: 8 });
  });
});

describe("a superset's growing entry", () => {
  const mine = entry({ id: 7, workout_id: 3, superset: 1 });

  it("is this run's, this superset's and in the form's unit", () => {
    const others = [
      entry({ id: 2, workout_id: 4, superset: 1 }),
      entry({ id: 3, workout_id: 3, superset: 2 }),
      entry({ id: 4, workout_id: 3 }),
      entry({ id: 5, workout_id: 3, superset: 1, unit: "kg" }),
    ];
    expect(growingEntries([mine, ...others], form({ superset: 1 }), 3)).toEqual([mine]);
    expect(growingEntries([mine, ...others], form(), 3)).toEqual([]);
  });

  it("puts rounds still waiting to sync after the saved ones", () => {
    const waiting = perSet([set(110, 4)], { id: -1 });
    const saved = perSet([set(100, 8), set(105, 6)], { id: 7 });
    expect(roundsSoFar([waiting, saved])).toEqual([set(100, 8), set(105, 6), set(110, 4)]);
  });
});

describe("the lift on the form", () => {
  it("is the quick numbers, or the rows", () => {
    expect(formLift(form({ weight: 100 }))).toEqual({ unit: "lb", weight: 100, reps: 8, sets: 3 });
    expect(formLift(form({ measure: "time", amount: 45 }))).toMatchObject({ reps: null, seconds: 45 });
    const setRows = [set(100, 5), set(90, 8)];
    expect(formLift(form({ mode: "sets", setRows })).set_details).toEqual(setRows);
  });

  it("counts every round of a superset so far", () => {
    const lift = formLift(form({ superset: 1, weight: 100, amount: 6, sets: 1 }), [set(105, 8)]);
    expect(lift).toMatchObject({ weight: 105, reps: 8, sets: 2, set_details: [set(105, 8), set(100, 6)] });
  });

  it("is a time and maybe a distance for cardio", () => {
    const run = form({ cardio: true, minutes: 25, seconds: NaN });
    expect(formLift(run)).toMatchObject({ weight: null, duration_seconds: 1500, cardio_distance: null });
    expect(formLift({ ...run, distance: 3.1 }).cardio_distance).toBe(3.1);
  });
});

describe("what it's compared with", () => {
  const newest = entry({ id: 3, performed_at: "2026-12-22T18:00:00Z" });
  const middle = entry({ id: 2, performed_at: "2026-12-20T18:00:00Z" });
  const oldest = entry({ id: 1, performed_at: "2026-12-18T18:00:00Z" });
  const all = [newest, middle, oldest];
  const lift = formLift(form({ weight: 100, amount: 5 }));

  it("today, everything but the superset's own entry", () => {
    expect(priorEntries(all, [], null)).toEqual(all);
    expect(priorEntries(all, [newest], null)).toEqual([middle, oldest]);
    expect(previousEntry(all, lift, null, null)).toBe(newest);
    expect(previousEntry([], lift, null, null)).toBeUndefined();
  });

  it("for a past day, only what came before it", () => {
    const moment = "2026-12-21T12:00:00Z";
    const prior = priorEntries(all, [], moment);
    expect(prior).toEqual([middle, oldest]);
    expect(previousEntry(prior, lift, null, moment)).toBe(middle);
    expect(priorEntries(all, [], "2026-12-01T12:00:00Z")).toEqual([]);
  });

  it("partway through a superset, the same number of last time's working sets", () => {
    const last = perSet([set(45, 10, { kind: "warmup" }), set(100, 8), set(105, 6), set(110, 4)]);
    const round = form({ superset: 1, weight: 100, amount: 8, sets: 1 });
    const one = previousEntry([last], formLift(round), 1, null)!;
    expect(one).toMatchObject({ id: last.id, weight: 100, reps: 8, sets: 1, set_details: [set(100, 8)] });
    expect(compareForm(formLift(round), one, false)?.status).toBe("match");

    const two = previousEntry([last], formLift({ ...round, weight: 105, amount: 6 }, [set(100, 8)]), 1, null)!;
    expect(two.set_details).toEqual([set(100, 8), set(105, 6)]);
    // The whole session, on its own, not cut.
    expect(previousEntry([last], formLift(round), null, null)).toBe(last);
  });

  it("past last time's number of rounds, all of it", () => {
    const last = entry({ sets: 2 });
    const third = formLift(form({ superset: 1, weight: 100, amount: 5, sets: 1 }), [set(100, 5), set(100, 5)]);
    const prev = previousEntry([last], third, 1, null)!;
    expect(prev.sets).toBe(2);
    expect(compareForm(third, prev, false)?.status).toBe("beat");
  });

  it("says nothing without a last time, or when it was a lift before the exercise became cardio", () => {
    expect(compareForm(lift, undefined, false)).toBeNull();
    const run = formLift(form({ cardio: true, minutes: 26 }));
    expect(compareForm(run, entry(), true)).toBeNull();
    expect(compareForm(run, cardioEntry(), true)?.status).toBe("beat");
  });
});

describe("new records", () => {
  it("celebrates only what earlier rounds of the superset hadn't set", () => {
    const history = entry({ id: 1, weight: 100, reps: 5, sets: 1 });
    const growing = (sets: SetValues[]) => perSet(sets, { id: 2, performed_at: "2026-12-23T18:00:00Z" });
    // Round 1 is heavier: records for weight, est. 1RM and volume.
    const before = personalRecords([growing([set(110, 5)]), history]);
    const held = recordsHeld(before, [growing([set(110, 5)])]);
    expect([...held].sort()).toEqual(["e1rm", "volume", "weight"]);
    // Round 2 is the same again: nothing new. Going by the entry alone, all three would repeat.
    const after = personalRecords([growing([set(110, 5), set(110, 5)]), history]);
    expect(after.get(2)?.length).toBe(3);
    expect(newRecords(after, 2, held)).toEqual([]);
  });

  it("celebrates one a later round is first to set", () => {
    const records = new Map<number, PRKind[]>([[2, ["weight", "volume"]]]);
    expect(newRecords(records, 2, new Set(["weight"]))).toEqual(["volume"]);
  });

  it("is empty for an entry that set none", () => {
    expect(newRecords(new Map(), 5, new Set())).toEqual([]);
    expect(recordsHeld(new Map(), [entry()]).size).toBe(0);
  });
});

describe("what's sent", () => {
  const at = { performed_at: "2026-12-23T18:00:00Z", client_id: "abc", workoutId: null };
  const meta = { performed_at: at.performed_at, client_id: "abc" };

  it("quick: one weight and amount, in the exercise's own field", () => {
    expect(logBody(form({ weight: 100 }), at)).toEqual({ weight: 100, reps: 8, sets: 3, ...meta });
    expect(logBody(form({ measure: "distance", amount: 20 }), at)).toEqual({ weight: 0, distance: 20, sets: 3, ...meta });
  });

  it("per set: a copy of the rows, so later edits don't change what's queued", () => {
    const setRows = [set(100, 5, { rpe: 8 })];
    const body = logBody(form({ mode: "sets", setRows }), at);
    expect(body).toEqual({ set_details: [set(100, 5, { rpe: 8 })], ...meta });
    setRows[0]!.weight = 999;
    expect(body).toMatchObject({ set_details: [{ weight: 100 }] });
  });

  it("cardio: seconds, and a distance or null", () => {
    const run = form({ cardio: true, minutes: 25, seconds: 30 });
    expect(logBody(run, at)).toEqual({ duration_seconds: 1530, cardio_distance: null, ...meta });
    expect(logBody({ ...run, distance: 3.1 }, at)).toMatchObject({ cardio_distance: 3.1 });
  });

  it("a superset round: one set, never quick numbers, tied to its run and superset", () => {
    const round = form({ superset: 2, weight: 100, amount: 6, sets: 1 });
    expect(logBody(round, { ...at, workoutId: 9 })).toEqual({
      set_details: [set(100, 6)],
      workout_id: 9,
      superset: 2,
      ...meta,
    });
  });

  it("in a routine but not a superset, only the run", () => {
    const body = logBody(form(), { ...at, workoutId: 9 });
    expect(body.workout_id).toBe(9);
    expect(body).not.toHaveProperty("superset");
  });
});

it("quick sets are what switching to per set starts with", () => {
  expect(formSets(form({ weight: 60, sets: 2 }))).toEqual([set(60, 8), set(60, 8)]);
});
