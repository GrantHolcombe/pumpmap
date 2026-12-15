// Cardio entries log a time (duration_seconds) instead of weight × reps × sets.
import { describe, expect, it } from "vitest";
import {
  compareTime,
  dailySeries,
  formatDuration,
  formatEntry,
  formatShort,
  isCardio,
  liftMetrics,
  matches,
  personalRecords,
  setsOf,
  wouldSetRecords,
  type LogEntry,
} from "./lifting";
import { toEntry } from "./outbox";
import { muscleLoad, summarizeWeek, totals, type SummaryEntry } from "./summary";
import { quickWeights } from "./weights";

let id = 0;
const run = (minutes: number, day = "2026-11-23", over: Partial<LogEntry> = {}): LogEntry => {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return {
    id: ++id,
    exercise_id: 7,
    weight: null,
    unit: "lb",
    reps: null,
    sets: null,
    duration_seconds: minutes * 60,
    set_details: [],
    performed_at: new Date(y, m - 1, d, 12).toISOString(),
    ...over,
  };
};
const onTreadmill = (e: LogEntry): SummaryEntry => ({
  ...e,
  exercise: { id: 7, name: "Treadmill", muscle_group: "Cardio" },
});
const bench = (day: string, sets = 3): SummaryEntry => ({
  ...run(0, day),
  weight: 100,
  reps: 10,
  sets,
  duration_seconds: null,
  exercise: { id: 1, name: "Bench Press", muscle_group: "Chest" },
});

describe("cardio entries", () => {
  it("are told apart by their duration", () => {
    expect(isCardio(run(30))).toBe(true);
    expect(isCardio(bench("2026-11-23"))).toBe(false);
  });

  it("format as a time", () => {
    expect(formatDuration(45)).toBe("45 s");
    expect(formatDuration(1800)).toBe("30 min");
    expect(formatDuration(750)).toBe("12 min 30 s");
    expect(formatDuration(3900)).toBe("1 h 5 min");
    expect(formatDuration(7200)).toBe("2 h");
    expect(formatEntry(run(30))).toBe("30 min");
    expect(formatShort(run(90))).toBe("1 h 30 min");
  });

  it("have no sets, volume or weight; just minutes", () => {
    expect(setsOf(run(30))).toEqual([]);
    expect(liftMetrics(run(30), "kg")).toEqual({ top: 0, e1rm: 0, volume: 0, minutes: 30, hold: 0, distance: 0 });
  });

  it("chart total minutes per day", () => {
    const series = dailySeries(
      [run(20, "2026-11-23"), run(15, "2026-11-23"), run(30, "2026-11-25")],
      "minutes",
      "lb",
    );
    expect(series).toEqual([
      { day: "2026-11-23", value: 35 },
      { day: "2026-11-25", value: 30 },
    ]);
  });

  it("set a record for the longest time, never for weight", () => {
    const first = run(20, "2026-11-20");
    const longer = run(25, "2026-11-21");
    const shorter = run(10, "2026-11-22");
    const tie = run(25, "2026-11-23");
    const records = personalRecords([first, longer, shorter, tie]);
    expect([...records]).toEqual([[longer.id, ["time"]]]);
    expect(wouldSetRecords(run(26), [first, longer])).toEqual(["time"]);
    expect(wouldSetRecords(run(25), [first, longer])).toEqual([]);
    expect(wouldSetRecords(run(26), [])).toEqual([]); // the first one is the baseline
  });

  it("compare with last time: longer is better", () => {
    expect(compareTime(1800, run(25))).toEqual({ status: "beat", text: "+5 min" });
    expect(compareTime(1500, run(25))).toEqual({ status: "match", text: "same time" });
    expect(compareTime(1350, run(25))).toEqual({ status: "below", text: "−2 min 30 s" });
  });

  it("queue offline like any entry", () => {
    const queued = toEntry({
      client_id: "c1",
      user_id: 1,
      exercise_id: 7,
      unit: "lb",
      body: { duration_seconds: 1200, performed_at: "2026-11-23T12:00:00Z", client_id: "c1" },
    });
    expect(queued).toMatchObject({ weight: null, reps: null, sets: null, duration_seconds: 1200 });
    expect(formatEntry(queued)).toBe("20 min");
  });

  it("get no quick-pick weights", () => {
    expect(quickWeights({ equipment: "Machine", muscle_group: "Cardio" }, "lb", [run(30)])).toEqual([]);
  });
});

describe("cardio search", () => {
  it("finds the ergs by the names people use", () => {
    const ski = { name: "Ski Erg", equipment: "Machine", muscle_group: "Cardio" };
    const row = { name: "Rowing Machine", equipment: "Machine", muscle_group: "Cardio" };
    expect(matches("skierg", ski)).toBe(true);
    expect(matches("erg", row)).toBe(true);
    expect(matches("rower", row)).toBe(true);
    expect(matches("cardio", ski)).toBe(true);
  });
});

describe("cardio in summaries", () => {
  it("adds time, not sets, reps or volume", () => {
    const t = totals([bench("2026-11-23"), onTreadmill(run(30)), onTreadmill(run(15, "2026-11-24"))], "lb");
    expect(t).toMatchObject({ days: 2, sets: 3, reps: 30, volume: 3000, cardioSeconds: 2700 });
    expect(t.exercises).toEqual(["Bench Press", "Treadmill"]);
  });

  it("lists Cardio last in the week's groups, by time", () => {
    const week = summarizeWeek(
      [onTreadmill(run(20, "2026-11-17")), onTreadmill(run(30, "2026-11-24")), bench("2026-11-24")],
      "2026-11-23",
      "lb",
    );
    const cardio = week.groups.at(-1)!;
    expect(cardio.group).toBe("Cardio");
    expect(cardio.cardioSeconds).toBe(1800);
    expect(cardio.previous.cardioSeconds).toBe(1200);
    expect(week.groups[0]!.group).toBe("Chest");
  });

  it("leaves Cardio out of Acute load", () => {
    const load = muscleLoad([onTreadmill(run(60)), bench("2026-11-23")]);
    expect(load.map((g) => g.group)).not.toContain("Cardio");
    expect(load.find((g) => g.group === "Chest")!.intensity).toBe(1);
    expect(muscleLoad([onTreadmill(run(60))]).every((g) => g.intensity === 0)).toBe(true);
  });
});
