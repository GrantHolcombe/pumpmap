import { describe, expect, it } from "vitest";
import {
  atDay,
  bodyLoad,
  compareToLast,
  convert,
  dayKey,
  inLastWeek,
  dayRange,
  describeDiff,
  shiftDay,
  entryBefore,
  formatEntry,
  formatShort,
  liftMetrics,
  personalRecords,
  today,
  wouldSetRecords,
  weightLabel,
  prLabel,
  dailySeries,
  estimatedOneRepMax,
  matches,
  mergeById,
  relativeDay,
  formatRpe,
  setExtras,
  summarizeSets,
  validSets,
  type LogEntry,
} from "./lifting";

const entry = (over: Partial<LogEntry>): LogEntry => ({
  id: 1,
  exercise_id: 1,
  weight: 100,
  unit: "lb",
  reps: 5,
  sets: 3,
  set_details: [],
  performed_at: "2026-11-20T18:00:00",
  ...over,
});

describe("lifting math", () => {
  it("converts kg and lb both ways", () => {
    expect(convert(100, "kg", "lb")).toBeCloseTo(220.46, 2);
    expect(convert(220.46, "lb", "kg")).toBeCloseTo(100, 2);
    expect(convert(135, "lb", "lb")).toBe(135);
  });

  it("estimates 1RM with Epley, and a single is the weight", () => {
    expect(estimatedOneRepMax(100, 10)).toBeCloseTo(133.33, 2);
    expect(estimatedOneRepMax(100, 1)).toBe(100);
  });

  it("keeps the best entry per day for top weight, oldest day first", () => {
    const series = dailySeries(
      [
        entry({ weight: 140, performed_at: "2026-11-22T18:00:00" }),
        entry({ weight: 135, performed_at: "2026-11-20T18:00:00" }),
        entry({ weight: 145, performed_at: "2026-11-22T18:30:00" }),
      ],
      "top",
      "lb",
    );
    expect(series).toEqual([
      { day: "2026-11-20", value: 135 },
      { day: "2026-11-22", value: 145 },
    ]);
  });

  it("sums volume per day and converts units", () => {
    const series = dailySeries(
      [
        entry({ weight: 100, reps: 10, sets: 3 }),
        entry({ weight: 50, unit: "kg", reps: 1, sets: 1 }),
      ],
      "volume",
      "lb",
    );
    expect(series[0]!.value).toBeCloseTo(3000 + 110.2, 0);
  });
});

describe("search", () => {
  const bench = { name: "Incline Dumbbell Press", equipment: "Dumbbell", muscle_group: "Chest" };
  it("finds machines by the words people use for them", () => {
    const abductor = { name: "Hip Abductor", equipment: "Machine", muscle_group: "Legs" };
    const adductor = { name: "Hip Adductor", equipment: "Machine", muscle_group: "Legs" };
    expect(matches("outer thigh", abductor)).toBe(true);
    expect(matches("outer thigh", adductor)).toBe(false);
    expect(matches("inner thigh", adductor)).toBe(true);
    expect(matches("inward", adductor)).toBe(true);
  });

  it("matches every word in any order, across fields", () => {
    expect(matches("press incline", bench)).toBe(true);
    expect(matches("db chest", bench)).toBe(false);
    expect(matches("dumbbell chest", bench)).toBe(true);
    expect(matches("", bench)).toBe(true);
  });
  it("treats hyphens as spaces", () => {
    expect(matches("pull up", { name: "Pull-Up", equipment: "Bodyweight", muscle_group: "Back" })).toBe(true);
  });
  it("finds other names for the same lift", () => {
    const back = { equipment: "Barbell", muscle_group: "Back" };
    expect(matches("pullup", { ...back, name: "Pull-Up" })).toBe(true);
    expect(matches("military press", { ...back, name: "Overhead Press" })).toBe(true);
    expect(matches("lying triceps extension", { ...back, name: "Skull Crusher" })).toBe(true);
    expect(matches("farmers walk", { ...back, name: "Farmer's Carry" })).toBe(true);
  });
});

describe("dates", () => {
  it("puts a picked day at the given time of day, in local time", () => {
    const time = new Date("2026-11-26T19:45:00");
    const iso = atDay("2026-11-20", time);
    const d = new Date(iso);
    expect([d.getFullYear(), d.getMonth() + 1, d.getDate()]).toEqual([2026, 11, 20]);
    expect([d.getHours(), d.getMinutes()]).toEqual([19, 45]);
    expect(dayKey(iso)).toBe("2026-11-20");
  });
  it("gives a local day's start and end, and steps across month ends", () => {
    const [start, end] = dayRange("2026-11-30");
    expect(new Date(start).getDate()).toBe(30);
    expect(new Date(start).getHours()).toBe(0);
    expect(new Date(end).getDate()).toBe(1);
    expect(new Date(end).getTime() - new Date(start).getTime()).toBeGreaterThan(22 * 3600e3);
    expect(shiftDay("2026-11-30", 1)).toBe("2026-12-01");
    expect(shiftDay("2026-03-01", -1)).toBe("2026-02-28");
  });
  it("gives today as a date-input value", () => {
    expect(today(new Date("2026-11-26T23:30:00"))).toBe("2026-11-26");
  });
});

describe("relativeDay", () => {
  const now = new Date("2026-11-26T12:00:00");
  it("names recent days", () => {
    expect(relativeDay("2026-11-26T08:00:00", now)).toBe("Today");
    expect(relativeDay("2026-11-25T20:00:00", now)).toBe("Yesterday");
    expect(relativeDay("2026-11-23T20:00:00", now)).toBe("3 days ago");
  });
});

describe("personal records", () => {
  const log = (id: number, day: string, weight: number, reps: number, unit: "lb" | "kg" = "lb") =>
    entry({ id, performed_at: `${day}T18:00:00`, weight, reps, sets: 3, unit });

  it("flags entries that beat everything before them, not the first one or ties", () => {
    const records = personalRecords([
      log(1, "2026-11-01", 135, 8),
      log(2, "2026-11-03", 135, 8), // a tie is not a record
      log(3, "2026-11-05", 140, 6), // heavier, but est. 1RM and volume are lower
      log(4, "2026-11-08", 135, 12), // more reps: est. 1RM and volume, not weight
    ]);
    expect(records.get(1)).toBeUndefined();
    expect(records.get(2)).toBeUndefined();
    expect(records.get(3)).toEqual(["weight"]);
    expect(records.get(4)).toEqual(["e1rm", "volume"]);
  });

  it("compares across units and goes by date, not list order", () => {
    const records = personalRecords([
      log(2, "2026-11-10", 70, 5, "kg"), // about 154 lb, logged later
      log(1, "2026-11-01", 150, 5),
    ]);
    expect(records.get(2)).toEqual(["weight", "e1rm", "volume"]);
    expect(records.get(1)).toBeUndefined();
  });

  it("says which records a lift would set", () => {
    const history = [log(1, "2026-11-01", 135, 8), log(2, "2026-11-05", 145, 5)];
    const lift = (weight: number, reps: number) => ({ weight, unit: "lb" as const, reps, sets: 3 });
    expect(wouldSetRecords(lift(150, 5), history)).toEqual(["weight", "e1rm"]);
    expect(wouldSetRecords(lift(145, 5), history)).toEqual([]);
    expect(wouldSetRecords(lift(999, 5), [])).toEqual([]);
  });
});

describe("compared with last time", () => {
  const last = entry({ weight: 150, reps: 7, sets: 3 });
  const lift = (weight: number, reps: number, sets = 3) => ({ weight, unit: "lb" as const, reps, sets });

  it("beats, matches or falls below by est. 1RM, then volume", () => {
    expect(compareToLast(lift(155, 7), last).status).toBe("beat");
    expect(compareToLast(lift(150, 7), last).status).toBe("match");
    expect(compareToLast(lift(150, 7, 4), last).status).toBe("beat");
    expect(compareToLast(lift(150, 6), last).status).toBe("below");
    expect(compareToLast(lift(160, 6), last).status).toBe("beat"); // heavier, fewer reps
  });

  it("describes the difference in the lift's unit", () => {
    expect(describeDiff(compareToLast(lift(155, 6), last), "lb")).toBe("+5 lb · −1 rep · same sets");
    expect(describeDiff(compareToLast(lift(150, 7), last), "lb")).toBe(
      "same weight · same reps · same sets",
    );
  });

  it("finds the entry before a moment", () => {
    const a = entry({ id: 1, performed_at: "2026-11-01T18:00:00" });
    const b = entry({ id: 2, performed_at: "2026-11-05T18:00:00" });
    expect(entryBefore([b, a], "2026-11-04T00:00:00")?.id).toBe(1);
    expect(entryBefore([b, a], "2026-11-30T00:00:00")?.id).toBe(2);
    expect(entryBefore([b, a], "2026-10-01T00:00:00")).toBeUndefined();
  });
});

describe("per-set entries", () => {
  const pyramid = entry({
    weight: 155,
    reps: 6,
    sets: 3,
    set_details: [
      { weight: 135, reps: 10 },
      { weight: 155, reps: 6 },
      { weight: 145, reps: 8 },
    ],
  });

  it("measures each set: top weight, best est. 1RM, summed volume", () => {
    const m = liftMetrics(pyramid, "lb");
    expect(m.top).toBe(155);
    expect(m.e1rm).toBeCloseTo(186, 2); // best set on Epley: 155 × 6 (145 × 8 is 183.7)
    expect(m.volume).toBe(135 * 10 + 155 * 6 + 145 * 8);
  });

  it("formats each set", () => {
    expect(formatEntry(pyramid)).toBe("3 sets: 135×10, 155×6, 145×8 lb");
    expect(formatShort(pyramid)).toBe("135×10, 155×6, 145×8 lb");
  });

  it("compares by top set and total reps when either side is per set", () => {
    const quickLast = entry({ weight: 150, reps: 6, sets: 3 }); // est. 1RM 180, 18 reps
    const c = compareToLast(
      { weight: 0, unit: "lb", reps: 0, sets: 0, set_details: pyramid.set_details },
      quickLast,
    );
    expect(c.basis).toBe("sets");
    expect(c.status).toBe("beat");
    expect(describeDiff(c, "lb")).toBe("top set +5 lb · +6 total reps · same sets");
  });

  it("counts per-set entries in records", () => {
    const first = entry({ id: 1, performed_at: "2026-11-01T18:00:00", weight: 150, reps: 5, sets: 3 });
    const second = { ...pyramid, id: 2, performed_at: "2026-11-05T18:00:00" };
    expect(personalRecords([first, second]).get(2)).toEqual(["weight", "e1rm", "volume"]);
  });
});

describe("set types, RPE and notes", () => {
  // A 225 warm-up single (heavier than anything else), two working sets, a drop set.
  const day = entry({
    id: 2,
    performed_at: "2026-11-05T18:00:00",
    weight: 185,
    reps: 5,
    sets: 4,
    set_details: [
      { weight: 225, reps: 1, kind: "warmup" },
      { weight: 185, reps: 5, rpe: 8, note: "felt fast" },
      { weight: 185, reps: 4, kind: "failure", rpe: 10 },
      { weight: 135, reps: 10, kind: "drop" },
    ],
  });

  it("leaves warm-ups out of top weight, est. 1RM and volume", () => {
    const m = liftMetrics(day, "lb");
    expect(m.top).toBe(185);
    expect(m.e1rm).toBeCloseTo(185 * (1 + 5 / 30), 5);
    expect(m.volume).toBe(185 * 5 + 185 * 4 + 135 * 10); // drop and failure sets count
  });

  it("never sets a record with a warm-up", () => {
    const before = entry({ id: 1, performed_at: "2026-11-01T18:00:00", weight: 200, reps: 1, sets: 1 });
    expect(personalRecords([before, day]).get(2)).toEqual(["e1rm", "volume"]); // not weight
    expect(wouldSetRecords({ ...day, set_details: [{ weight: 300, reps: 1, kind: "warmup" }] }, [before])).toEqual([]);
  });

  it("compares working sets with last time", () => {
    const last = entry({ weight: 185, reps: 5, sets: 2 }); // 2 × 5 @ 185
    const c = compareToLast(day, last);
    expect(c.weightDiff).toBe(0); // the 225 warm-up isn't the top set
    expect(c.setsDiff).toBe(1);
  });

  it("summarizes like the API: the heaviest working set, every set counted", () => {
    expect(summarizeSets(day.set_details)).toEqual({ weight: 185, reps: 5, sets: 4 });
    expect(summarizeSets([{ weight: 95, reps: 10, kind: "warmup" }])).toEqual({ weight: 95, reps: 10, sets: 1 });
  });

  it("marks set types and lists RPE and notes", () => {
    expect(formatShort(day)).toBe("W 225×1, 185×5, F 185×4, D 135×10 lb");
    expect(setExtras(day)).toEqual(["Set 2: RPE 8, felt fast", "Set 3: RPE 10"]);
    expect(formatRpe(8)).toBe("RPE 8 · 2 in reserve");
    expect(formatRpe(9.5)).toBe("RPE 9.5 · 0.5 in reserve");
    expect(formatRpe(6)).toBe("RPE 6 · 4+ in reserve");
  });

  it("accepts RPE 1–10 in half steps and notes up to 200 characters", () => {
    const set = (over: object) => [{ weight: 100, reps: 5, ...over }];
    expect(validSets(set({ rpe: 7.5, note: "ok" }))).toBe(true);
    expect(validSets(set({ rpe: 8.25 }))).toBe(false);
    expect(validSets(set({ rpe: 11 }))).toBe(false);
    expect(validSets(set({ note: "x".repeat(201) }))).toBe(false);
  });
});

describe("mergeById", () => {
  it("keeps each id once, whichever list it came in, newest version winning", () => {
    const a = { id: 1, v: "old" };
    const b = { id: 2, v: "b" };
    const a2 = { id: 1, v: "new" };
    expect(mergeById([a, b], [a2])).toEqual([a2, b]);
    expect(mergeById([], [a, b])).toEqual([a, b]);
    expect(mergeById([a], [])).toEqual([a]);
  });
});

describe("bodyweight and assisted exercises", () => {
  const pullUp = (bodyKg: number | null) => bodyLoad({ body_weight_pct: 100 }, bodyKg);
  const pushUp = (bodyKg: number | null) => bodyLoad({ body_weight_pct: 64 }, bodyKg);
  const assisted = (bodyKg: number | null) => bodyLoad({ body_weight_pct: 100, assisted: true }, bodyKg);
  const kg = (over: Partial<LogEntry>) => entry({ unit: "kg", ...over });

  it("is an ordinary exercise without body_weight_pct", () => {
    expect(bodyLoad({}, 80)).toBeNull();
    expect(bodyLoad(null, 80)).toBeNull();
  });

  it("counts body weight plus added weight", () => {
    const m = liftMetrics(kg({ weight: 10, reps: 5, sets: 3, load: pullUp(80) }), "kg");
    expect(m.top).toBeCloseTo(90);
    expect(m.volume).toBeCloseTo(90 * 15);
  });

  it("counts only the exercise's share of body weight", () => {
    const m = liftMetrics(kg({ weight: 0, reps: 10, sets: 2, load: pushUp(100) }), "kg");
    expect(m.volume).toBeCloseTo(64 * 20);
  });

  it("takes the assist off body weight, so more assist is less volume", () => {
    const less = liftMetrics(kg({ weight: 20, reps: 8, sets: 3, load: assisted(80) }), "kg");
    const more = liftMetrics(kg({ weight: 40, reps: 8, sets: 3, load: assisted(80) }), "kg");
    expect(less.volume).toBeCloseTo(60 * 24);
    expect(more.volume).toBeCloseTo(40 * 24);
    // An assist heavier than the lifter can't make the load negative.
    expect(liftMetrics(kg({ weight: 100, load: assisted(80) }), "kg").volume).toBe(0);
  });

  it("converts body weight and logged weight to the display unit", () => {
    const m = liftMetrics(entry({ weight: 20, unit: "lb", reps: 1, sets: 1, load: pullUp(convert(180, "lb", "kg")) }), "lb");
    expect(m.top).toBeCloseTo(200);
  });

  it("keeps the old behavior with no weigh-in", () => {
    expect(liftMetrics(kg({ weight: 10, reps: 5, sets: 1, load: pullUp(null) }), "kg").volume).toBeCloseTo(50);
    const help = liftMetrics(kg({ weight: 30, reps: 5, sets: 1, load: assisted(null) }), "kg");
    expect(help.volume).toBe(0);
    expect(help.top).toBe(0);
  });

  it("labels the weight field and the weight record", () => {
    expect(weightLabel("lb")).toBe("Weight (lb)");
    expect(weightLabel("kg", { body_weight_pct: 100 })).toBe("Added weight (kg)");
    expect(weightLabel("lb", { body_weight_pct: 100, assisted: true })).toBe("Assist (lb)");
    expect(prLabel("weight")).toBe("Heaviest weight");
    expect(prLabel("weight", { body_weight_pct: 100 })).toBe("Heaviest added weight");
    expect(prLabel("weight", { body_weight_pct: 100, assisted: true })).toBe("Least assist");
    expect(prLabel("volume", { body_weight_pct: 100, assisted: true })).toBe("Most volume");
  });

  it("makes less assist a record", () => {
    const records = personalRecords([
      kg({ id: 1, weight: 40, reps: 8, sets: 3, performed_at: "2026-11-01T10:00:00", load: assisted(80) }),
      kg({ id: 2, weight: 30, reps: 8, sets: 3, performed_at: "2026-11-08T10:00:00", load: assisted(80) }),
      kg({ id: 3, weight: 50, reps: 8, sets: 3, performed_at: "2026-11-15T10:00:00", load: assisted(80) }),
    ]);
    expect(records.get(2)).toEqual(["weight", "e1rm", "volume"]);
    expect(records.has(3)).toBe(false);
  });

  it("makes less assist a record even with no weigh-in", () => {
    const history = [kg({ id: 1, weight: 40, reps: 8, sets: 3, load: assisted(null) })];
    expect(wouldSetRecords({ weight: 35, unit: "kg", reps: 8, sets: 3, load: assisted(null) }, history)).toEqual([
      "weight",
    ]);
    expect(wouldSetRecords({ weight: 45, unit: "kg", reps: 8, sets: 3, load: assisted(null) }, history)).toEqual([]);
  });

  it("never makes a record from a weigh-in alone", () => {
    // Same sets, but the lifter weighed 5 kg more the second time.
    const records = personalRecords([
      kg({ id: 1, weight: 0, reps: 10, sets: 3, performed_at: "2026-11-01T10:00:00", load: pullUp(75) }),
      kg({ id: 2, weight: 0, reps: 10, sets: 3, performed_at: "2026-11-08T10:00:00", load: pullUp(80) }),
    ]);
    expect(records.size).toBe(0);
    const last = kg({ weight: 0, reps: 10, sets: 3, load: pullUp(75) });
    expect(compareToLast({ weight: 0, unit: "kg", reps: 10, sets: 3, load: pullUp(80) }, last).status).toBe("match");
  });

  it("compares added weight on bodyweight exercises", () => {
    const records = personalRecords([
      kg({ id: 1, weight: 0, reps: 10, sets: 3, performed_at: "2026-11-01T10:00:00", load: pullUp(80) }),
      kg({ id: 2, weight: 10, reps: 6, sets: 3, performed_at: "2026-11-08T10:00:00", load: pullUp(80) }),
    ]);
    expect(records.get(2)).toContain("weight");
  });

  it("says less assist beats last time", () => {
    const last = kg({ weight: 40, reps: 8, sets: 3, load: assisted(80) });
    const c = compareToLast({ weight: 35, unit: "kg", reps: 8, sets: 3, load: assisted(80) }, last);
    expect(c.status).toBe("beat");
    expect(c.assisted).toBe(true);
    expect(describeDiff(c, "kg")).toBe("−5 kg assist · same reps · same sets");
    const worse = compareToLast({ weight: 45, unit: "kg", reps: 8, sets: 3, load: assisted(80) }, last);
    expect(worse.status).toBe("below");
    expect(describeDiff(worse, "kg")).toBe("+5 kg assist · same reps · same sets");
  });

  it("falls back to assist, then reps, with no weigh-in", () => {
    const last = kg({ weight: 40, reps: 8, sets: 3, load: assisted(null) });
    const lift = (weight: number, reps: number) => ({ weight, unit: "kg" as const, reps, sets: 3, load: assisted(null) });
    expect(compareToLast(lift(35, 8), last).status).toBe("beat");
    expect(compareToLast(lift(40, 9), last).status).toBe("beat");
    expect(compareToLast(lift(40, 7), last).status).toBe("below");
    expect(compareToLast(lift(40, 8), last).status).toBe("match");
  });

  it("names the least-assist set for per-set entries", () => {
    const last = kg({ weight: 40, reps: 8, sets: 2, set_details: [{ weight: 40, reps: 8 }, { weight: 50, reps: 8 }], load: assisted(80) });
    const c = compareToLast(
      { weight: null, unit: "kg", reps: null, sets: null, set_details: [{ weight: 35, reps: 8 }, { weight: 50, reps: 8 }], load: assisted(80) },
      last,
    );
    expect(describeDiff(c, "kg")).toBe("least-assist set −5 kg assist · same total reps · same sets");
  });
});

it("counts the last 7 local days, today included", () => {
  const at = (day: string, time: string) => inLastWeek(new Date(`${day}T${time}`).toISOString(), "2026-12-28");
  expect(at("2026-12-28", "23:59:00")).toBe(true);
  expect(at("2026-12-22", "00:01:00")).toBe(true);
  expect(at("2026-12-21", "23:59:00")).toBe(false);
});
