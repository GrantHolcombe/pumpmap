// Cardio entries log a time (duration_seconds) and maybe a distance, not weight × reps × sets.
import { describe, expect, it } from "vitest";
import {
  compareCardio,
  dailySeries,
  formatDuration,
  formatEntry,
  formatShort,
  isCardio,
  cardioDistanceOf,
  liftMetrics,
  matches,
  personalRecords,
  setsOf,
  validCardioDistance,
  validCardioTime,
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
    expect(formatDuration(3930)).toBe("1 h 5 min 30 s");
    expect(formatDuration(3630)).toBe("1 h 30 s");
    expect(formatDuration(0)).toBe("0 s");
    expect(formatEntry(run(30))).toBe("30 min");
    expect(formatShort(run(90))).toBe("1 h 30 min");
  });

  it("have no sets, volume or weight; just minutes", () => {
    expect(setsOf(run(30))).toEqual([]);
    expect(liftMetrics(run(30), "kg")).toEqual({ top: 0, e1rm: 0, volume: 0, minutes: 30, hold: 0, distance: 0, cardioDistance: 0, pace: 0 });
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

  it("chart times to the second", () => {
    const [point] = dailySeries([run(1477 / 60)], "minutes", "lb");
    expect(formatDuration(point!.value * 60)).toBe("24 min 37 s");
  });

  it("take whole minutes and seconds, 1 s to 24 h, with empty seconds as 0", () => {
    const valid = [[24, 37], [30, NaN], [0, 45], [1440, 0]] as const;
    const invalid = [[0, 0], [NaN, 30], [24, 60], [24, 1.5], [1.5, 0], [-1, 30], [1440, 1]] as const;
    expect(valid.every(([m, s]) => validCardioTime(m, s))).toBe(true);
    expect(invalid.some(([m, s]) => validCardioTime(m, s))).toBe(false);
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
    expect(compareCardio(run(30), run(25))).toEqual({ status: "beat", text: "+5 min" });
    expect(compareCardio(run(25), run(25))).toEqual({ status: "match", text: "same time" });
    expect(compareCardio(run(22.5), run(25))).toEqual({ status: "below", text: "−2 min 30 s" });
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

describe("cardio with a distance", () => {
  const went = (km: number, minutes: number, day?: string) =>
    run(minutes, day, { unit: "kg", cardio_distance: km });
  const miles = (mi: number, minutes: number, day?: string) => run(minutes, day, { cardio_distance: mi });

  it("shows its pace: 5 km in 25 min is 5:00 /km", () => {
    expect(formatEntry(went(5, 25))).toBe("5 km in 25 min · 5:00 /km");
    expect(formatShort(went(5, 25))).toBe("5 km in 25 min");
    expect(formatEntry(miles(3.1, 25))).toBe("3.1 mi in 25 min · 8:04 /mi");
    // Seconds round into the minute, never "4:60".
    expect(formatEntry(went(1, 299.6 / 60))).toContain("5:00 /km");
  });

  it("sets records for distance and pace, from the first entry that has a distance", () => {
    const timed = run(20, "2026-11-19", { unit: "kg" });
    const first = went(5, 20, "2026-11-20"); // nothing to beat yet
    const faster = went(4, 15, "2026-11-21");
    const farther = went(6, 30, "2026-11-22");
    const records = personalRecords([timed, first, faster, farther]);
    expect([...records]).toEqual([
      [faster.id, ["pace"]],
      [farther.id, ["time", "farthest"]],
    ]);
    expect(wouldSetRecords(went(5, 10), [timed])).toEqual([]);
    expect(wouldSetRecords(went(5, 19), [timed, first])).toEqual(["pace"]);
    expect(wouldSetRecords(run(10), [timed, first])).toEqual([]); // no distance, no pace record
  });

  it("doesn't make a record of switching units, but does of 0.01 more", () => {
    expect(wouldSetRecords(miles(3.11, 25), [went(5, 25)])).toEqual([]); // 5 km as the form converts it
    expect(wouldSetRecords(went(4.83, 25), [miles(3, 25)])).toEqual([]);
    expect(wouldSetRecords(went(5.01, 25.05), [went(5, 25)])).toContain("farthest");
    expect(compareCardio(miles(3.11, 25), went(5, 25)).status).toBe("match");
  });

  it("compares with last time: farther, then faster, wins over longer", () => {
    expect(compareCardio(went(5, 24), went(5, 25))).toEqual({
      status: "beat",
      text: "same distance · 0:12 /km faster",
    });
    expect(compareCardio(went(5, 26), went(5, 25))).toMatchObject({ status: "below" });
    expect(compareCardio(went(5.5, 33), went(5, 25))).toEqual({
      status: "beat",
      text: "+0.5 km · 1:00 /km slower",
    });
    expect(compareCardio(went(4, 20), went(5, 25))).toEqual({ status: "below", text: "−1 km · same pace" });
    expect(compareCardio(went(5, 25), went(5, 25))).toEqual({
      status: "match",
      text: "same distance · same pace",
    });
    // Only one has a distance: the times are all there is to compare.
    expect(compareCardio(went(5, 30), run(25))).toEqual({ status: "beat", text: "+5 min" });
  });

  it("charts the day's distance and its fastest pace, only for days with a distance", () => {
    const log = [
      went(5, 25, "2026-11-23"),
      went(2.11, 12, "2026-11-23"),
      run(30, "2026-11-24", { unit: "kg" }),
      miles(2, 20, "2026-11-25"),
    ];
    expect(dailySeries(log, "cardioDistance", "kg")).toEqual([
      { day: "2026-11-23", value: 7.11 },
      { day: "2026-11-25", value: 3.22 },
    ]);
    expect(dailySeries(log, "pace", "kg").map((p) => p.value)).toEqual([300, 372.8]);
  });

  it("queues offline with its distance", () => {
    const body = { duration_seconds: 1500, cardio_distance: 5, performed_at: "2026-11-23T12:00:00Z", client_id: "c2" };
    const queued = toEntry({ client_id: "c2", user_id: 1, exercise_id: 7, unit: "kg", body });
    expect(formatEntry(queued)).toBe("5 km in 25 min · 5:00 /km");
  });

  it("takes an empty field or 0 as no distance", () => {
    expect([NaN, 0, 5].map(cardioDistanceOf)).toEqual([null, null, 5]);
    expect([NaN, 0, 0.01, 42.2, 1000].every(validCardioDistance)).toBe(true);
    expect([-1, 5.123, 1000.01].some(validCardioDistance)).toBe(false);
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
