// Timed holds (Plank: seconds per set) and carries (Farmer's Carry: distance per set).
import { describe, expect, it } from "vitest";
import {
  compareToLast,
  dailySeries,
  describeDiff,
  formatEntry,
  formatShort,
  liftMetrics,
  personalRecords,
  plainSet,
  setsOf,
  summarizeSets,
  validSets,
  weightLabel,
  wouldSetRecords,
  type LogEntry,
} from "./lifting";
import { toEntry } from "./outbox";
import { totals, type SummaryEntry } from "./summary";

let id = 0;
const entry = (over: Partial<LogEntry>, day = "2026-12-01"): LogEntry => {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return {
    id: ++id,
    exercise_id: 3,
    weight: 0,
    unit: "lb",
    reps: null,
    sets: 3,
    set_details: [],
    performed_at: new Date(y, m - 1, d, 12).toISOString(),
    ...over,
  };
};
const plank = (seconds: number, day?: string, over: Partial<LogEntry> = {}) =>
  entry({ seconds, ...over }, day);
const carry = (weight: number, distance: number, day?: string, over: Partial<LogEntry> = {}) =>
  entry({ weight, distance, sets: 2, ...over }, day);

describe("holds", () => {
  it("expand a quick entry into sets of seconds", () => {
    expect(setsOf(plank(60))).toEqual([
      { weight: 0, seconds: 60 },
      { weight: 0, seconds: 60 },
      { weight: 0, seconds: 60 },
    ]);
  });

  it("read as times, with the weight only when there is one", () => {
    expect(formatEntry(plank(60))).toBe("1 min × 3 sets");
    expect(formatShort(plank(45, undefined, { weight: 25 }))).toBe("25 lb × 45 s × 3");
    const perSet = plank(90, undefined, {
      sets: 2,
      set_details: [
        { weight: 0, seconds: 90, kind: "warmup" },
        { weight: 25, seconds: 45 },
      ],
    });
    expect(formatEntry(perSet)).toBe("2 sets: W 1 min 30 s, 25 lb × 45 s");
  });

  it("summarize per set as the heaviest set, the longest of equally heavy ones", () => {
    expect(
      summarizeSets([
        { weight: 0, seconds: 90 },
        { weight: 25, seconds: 40 },
        { weight: 25, seconds: 50 },
      ]),
    ).toEqual({ weight: 25, seconds: 50, sets: 3 });
  });

  it("have no est. 1RM or volume; their longest set and top weight chart", () => {
    const m = liftMetrics(plank(60, undefined, { weight: 10 }), "lb");
    expect(m).toMatchObject({ top: 10, e1rm: 0, volume: 0, hold: 60, distance: 0 });
    expect(dailySeries([plank(60), plank(75), plank(40, "2026-12-02")], "hold", "lb")).toEqual([
      { day: "2026-12-01", value: 75 },
      { day: "2026-12-02", value: 40 },
    ]);
  });

  it("set records for a longer hold and a heavier one", () => {
    const history = [plank(60, "2026-12-01"), plank(75, "2026-12-02"), plank(70, "2026-12-03", { weight: 10 })];
    const records = personalRecords(history);
    expect(records.get(history[1]!.id)).toEqual(["hold"]);
    expect(records.get(history[2]!.id)).toEqual(["weight"]);
    expect(wouldSetRecords(plank(80), history)).toEqual(["hold"]);
    expect(wouldSetRecords(plank(30), history)).toEqual([]);
  });

  it("compare with last time: heavier first, then the longest hold, then the total", () => {
    const last = plank(60);
    const longer = compareToLast(plank(75), last);
    expect(longer.status).toBe("beat");
    expect(describeDiff(longer, "lb")).toBe("+15 s · same sets");
    const fewer = compareToLast(plank(60, undefined, { sets: 2 }), last);
    expect(fewer.status).toBe("below");
    expect(describeDiff(fewer, "lb")).toBe("same hold · −1 set");
    const heavier = compareToLast(plank(45, undefined, { weight: 10 }), last);
    expect(heavier.status).toBe("beat");
    expect(describeDiff(heavier, "lb")).toBe("+10 lb · −15 s · same sets");
  });

  it("validate seconds, not reps", () => {
    expect(validSets([{ weight: 0, seconds: 60 }], "time")).toBe(true);
    expect(validSets([{ weight: 0, seconds: 0 }], "time")).toBe(false);
    expect(validSets([{ weight: 0, seconds: 1.5 }], "time")).toBe(false);
    expect(validSets([{ weight: 0, reps: 8 }], "time")).toBe(false);
    expect(validSets([{ weight: 0, seconds: 60, reps: 8 }], "time")).toBe(false);
    expect(validSets([{ weight: 0, seconds: 60 }])).toBe(false); // reps by default
  });

  it("copy a set's weight and seconds", () => {
    expect(plainSet({ weight: 10, seconds: 45, kind: "failure", note: "shaky" })).toEqual({ weight: 10, seconds: 45 });
  });

  it("label the weight as added weight for a bodyweight hold", () => {
    expect(weightLabel("lb", { equipment: "Bodyweight", measure: "time" })).toBe("Added weight (lb)");
    expect(weightLabel("kg", { equipment: "Dumbbell", measure: "distance" })).toBe("Weight (kg)");
    expect(weightLabel("lb", { equipment: "Bodyweight", measure: "reps" })).toBe("Weight (lb)");
  });
});

describe("carries", () => {
  it("read as weight × distance, yards with lb and meters with kg", () => {
    expect(formatEntry(carry(70, 40, undefined, { unit: "kg" }))).toBe("70 kg × 40 m × 2 sets");
    expect(formatShort(carry(150, 45))).toBe("150 lb × 45 yd × 2");
  });

  it("validate a distance to two decimals", () => {
    expect(validSets([{ weight: 50, distance: 30.5 }], "distance")).toBe(true);
    expect(validSets([{ weight: 50, distance: 30.555 }], "distance")).toBe(false);
    expect(validSets([{ weight: 50, distance: 0 }], "distance")).toBe(false);
    expect(validSets([{ weight: 50, distance: 10_001 }], "distance")).toBe(false);
  });

  it("chart the longest carry in the display unit", () => {
    // 40 m is about 43.7 yd.
    expect(dailySeries([carry(70, 40, undefined, { unit: "kg" })], "distance", "lb")).toEqual([
      { day: "2026-12-01", value: 43.7 },
    ]);
  });

  it("set records for a heavier carry and a longer one, across units", () => {
    const history = [carry(70, 40, "2026-12-01", { unit: "kg" }), carry(160, 40, "2026-12-02"), carry(150, 50, "2026-12-03")];
    const records = personalRecords(history);
    // 160 lb (72.6 kg) beats 70 kg; 40 yd (36.6 m) doesn't beat 40 m.
    expect(records.get(history[1]!.id)).toEqual(["weight"]);
    // 50 yd (45.7 m) beats 40 m.
    expect(records.get(history[2]!.id)).toEqual(["distance"]);
  });

  it("compare with last time in the lift's own units", () => {
    const c = compareToLast(carry(75, 35, undefined, { unit: "kg" }), carry(70, 40, undefined, { unit: "kg" }));
    expect(c.status).toBe("beat");
    expect(describeDiff(c, "kg")).toBe("+5 kg · −5 m · same sets");
  });

  it("count as sets in the week, with no reps or volume", () => {
    const ex = { id: 3, name: "Farmer's Carry", equipment: "Dumbbell", muscle_group: "Full body", custom: false, retired: false };
    const t = totals([{ ...carry(70, 40), exercise: ex } as SummaryEntry], "lb");
    expect(t).toMatchObject({ sets: 2, reps: 0, volume: 0 });
  });

  it("queue offline with the distance as their summary", () => {
    const queued = toEntry({
      client_id: "c",
      user_id: 1,
      exercise_id: 3,
      unit: "kg",
      body: { weight: 70, distance: 40, sets: 2, performed_at: "2026-12-01T12:00:00Z", client_id: "c" },
    });
    expect(queued).toMatchObject({ weight: 70, distance: 40, sets: 2, reps: null, seconds: null });
    expect(formatEntry(queued)).toBe("70 kg × 40 m × 2 sets");
  });
});
