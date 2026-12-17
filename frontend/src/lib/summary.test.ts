import { describe, expect, it } from "vitest";
import { convert, dayKey, shiftDay } from "./lifting";
import { ACUTE_LAMBDA, acuteWindow, compact, daysBetween, FRESHNESS_HALF_LIFE, formatWeek, freshness, groupTrends, loadLabel, muscleLoad, regionHeat, signed, summarizeWeek, totals, trainedDays, trendOf, weekStart, type SummaryEntry } from "./summary";

let id = 0;
// Noon local time on a day, so the entry lands on that local day in any time zone.
function entry(day: string, name: string, group: string, lift: Partial<SummaryEntry> = {}): SummaryEntry {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return {
    id: ++id,
    exercise_id: 1,
    weight: 100,
    unit: "lb",
    reps: 10,
    sets: 3,
    set_details: [],
    performed_at: new Date(y, m - 1, d, 12).toISOString(),
    exercise: { id: 1, name, muscle_group: group },
    ...lift,
  };
}

describe("weekStart", () => {
  it("is the Monday on or before the day", () => {
    expect(weekStart("2026-11-23")).toBe("2026-11-23"); // Monday
    expect(weekStart("2026-11-27")).toBe("2026-11-23"); // Friday
    expect(weekStart("2026-11-29")).toBe("2026-11-23"); // Sunday
    expect(weekStart("2026-12-01")).toBe("2026-11-30"); // across a month
  });
});

describe("formatWeek", () => {
  it("shows the month once inside a month, twice across one", () => {
    expect(formatWeek("2026-11-23")).toMatch(/Nov 23 – 29/);
    expect(formatWeek("2026-11-30")).toMatch(/Nov 30 – Dec 6/);
  });
});

describe("totals", () => {
  it("leaves warm-up sets out of sets, reps and volume", () => {
    const t = totals(
      [
        entry("2026-11-23", "Bench Press", "Chest", {
          set_details: [
            { weight: 95, reps: 10, kind: "warmup" },
            { weight: 155, reps: 5 },
            { weight: 115, reps: 10, kind: "drop" },
          ],
          sets: 3,
        }),
      ],
      "lb",
    );
    expect([t.sets, t.reps, t.volume]).toEqual([2, 15, 155 * 5 + 115 * 10]);
  });

  it("counts days, sets, reps and volume, per set for per-set entries", () => {
    const t = totals(
      [
        entry("2026-11-23", "Bench Press", "Chest"), // 3 × 10 @ 100
        entry("2026-11-23", "Bench Press", "Chest", {
          set_details: [
            { weight: 135, reps: 8 },
            { weight: 155, reps: 5 },
          ],
          sets: 2,
        }),
        entry("2026-11-25", "Pull-Up", "Back", { weight: 0, reps: 8, sets: 4 }),
      ],
      "lb",
    );
    expect(t).toEqual({
      days: 2,
      sets: 9,
      reps: 30 + 13 + 32,
      volume: 3000 + 135 * 8 + 155 * 5, // bodyweight sets add nothing
      cardioSeconds: 0,
      exercises: ["Bench Press", "Pull-Up"],
    });
  });

  it("counts body weight on bodyweight and assisted entries that carry a load", () => {
    const t = totals(
      [
        entry("2026-11-25", "Pull-Up", "Back", {
          weight: 0,
          reps: 8,
          sets: 4,
          load: { pct: 100, assisted: false, bodyKg: convert(180, "lb", "kg") },
        }),
        entry("2026-11-25", "Assisted Pull-Up", "Back", {
          weight: 60,
          reps: 10,
          sets: 2,
          load: { pct: 100, assisted: true, bodyKg: convert(180, "lb", "kg") },
        }),
      ],
      "lb",
    );
    expect(t.volume).toBeCloseTo(180 * 32 + 120 * 20, 6);
  });

  it("converts volume to the display unit", () => {
    const t = totals([entry("2026-11-23", "Squat", "Legs", { weight: 100, unit: "kg", reps: 1, sets: 1 })], "lb");
    expect(t.volume).toBeCloseTo(220.46, 1);
  });
});

describe("summarizeWeek", () => {
  const entries = [
    entry("2026-11-16", "Bench Press", "Chest"), // last week
    entry("2026-11-18", "Squat", "Legs", { sets: 5 }),
    entry("2026-11-23", "Bench Press", "Chest", { sets: 4 }), // this week
    entry("2026-11-24", "Row", "Back", { sets: 5 }),
    entry("2026-11-29", "Burpee", "Full body", { weight: 0, sets: 2 }),
    entry("2026-11-30", "Bench Press", "Chest"), // next week: ignored
  ];
  const week = summarizeWeek(entries, "2026-11-23", "lb");

  it("totals this week and last", () => {
    expect(week.total).toMatchObject({ days: 3, sets: 11 });
    expect(week.previous).toMatchObject({ days: 2, sets: 8 });
  });

  it("lists every main group, extras when logged, most sets first", () => {
    expect(week.groups.map((g) => [g.group, g.sets, g.previous.sets])).toEqual([
      ["Back", 5, 0],
      ["Chest", 4, 3],
      ["Full body", 2, 0],
      ["Legs", 0, 5], // untrained main groups follow in body order
      ["Shoulders", 0, 0],
      ["Arms", 0, 0],
      ["Core", 0, 0],
    ]);
  });

  it("splits by local day", () => {
    expect(week.groups.find((g) => g.group === "Chest")!.exercises).toEqual(["Bench Press"]);
    expect(dayKey(entries[2]!.performed_at)).toBe("2026-11-23");
  });

  it("handles an empty week", () => {
    const none = summarizeWeek([], "2026-11-23", "kg");
    expect(none.total.sets).toBe(0);
    expect(none.groups).toHaveLength(6);
  });
});

describe("trainedDays", () => {
  it("lists the week's days with something logged, oldest first", () => {
    const rows = [
      entry("2026-11-27", "Squat", "Legs"),
      entry("2026-11-23", "Bench", "Chest", { sets: 2 }),
      entry("2026-11-27", "Lunge", "Legs"),
      entry("2026-11-22", "Row", "Back"), // the week before
      entry("2026-11-30", "Row", "Back"), // the week after
    ];
    expect(trainedDays(rows, "2026-11-23", "lb")).toEqual([
      { day: "2026-11-23", sets: 2, exercises: ["Bench"] },
      { day: "2026-11-27", sets: 6, exercises: ["Squat", "Lunge"] },
    ]);
  });
});

describe("formatting", () => {
  it("signs differences and hides no change", () => {
    expect(signed(3)).toBe("+3");
    expect(signed(-2)).toBe("−2");
    expect(signed(0)).toBe("");
  });

  it("shortens only big volumes", () => {
    expect(compact(8450)).toBe((8450).toLocaleString());
    expect(compact(124_300)).not.toContain("124,300");
  });
});

describe("muscleLoad", () => {
  const load = (entries: SummaryEntry[]) =>
    Object.fromEntries(muscleLoad(entries).map((h) => [h.group, h]));
  const load2 = (entries: SummaryEntry[], asOf: string) =>
    Object.fromEntries(muscleLoad(entries, asOf).map((h) => [h.group, h]));

  it("counts sets per group in exactly the entries given, shaded against the most-trained", () => {
    const l = load([
      entry("2026-11-23", "Bench Press", "Chest", { sets: 4 }),
      entry("2026-11-23", "Fly", "Chest", { sets: 2 }),
      entry("2026-11-24", "Squat", "Legs", { sets: 3 }),
    ]);
    expect(l.Chest).toMatchObject({ sets: 6, intensity: 1 });
    expect(l.Legs).toMatchObject({ sets: 3, intensity: 0.5 });
    expect(l.Back).toMatchObject({ sets: 0, intensity: 0 });
  });

  it("counts per-set entries by their sets", () => {
    const perSet = entry("2026-11-23", "Row", "Back", {
      sets: 2,
      set_details: [
        { weight: 100, reps: 8 },
        { weight: 110, reps: 6 },
      ],
    });
    expect(load([perSet]).Back).toMatchObject({ sets: 2, intensity: 1 });
  });

  it("full body counts half toward every group; Other toward none", () => {
    const l = load([
      entry("2026-11-23", "Burpee", "Full body", { sets: 2 }),
      entry("2026-11-23", "Curl", "Arms", { sets: 3 }),
      entry("2026-11-23", "Sled", "Other", { sets: 5 }),
    ]);
    expect(l.Arms).toMatchObject({ sets: 4, viaFullBody: false, intensity: 1 });
    expect(l.Back).toMatchObject({ sets: 1, viaFullBody: true, intensity: 0.25 });
  });

  it("is all zero for no entries", () => {
    expect(muscleLoad([]).every((g) => g.sets === 0 && g.intensity === 0)).toBe(true);
  });

  const muscled = (day: string, name: string, group: string, primary: string[], secondary: string[], sets: number) => {
    const e = entry(day, name, group, { sets });
    return { ...e, exercise: { ...e.exercise, primary_muscles: primary, secondary_muscles: secondary } };
  };
  const bench = (sets: number) => muscled("2026-11-23", "Bench Press", "Chest", ["chest"], ["shoulders", "triceps"], sets);
  const squat = (sets: number) => muscled("2026-11-24", "Squat", "Legs", ["quadriceps"], ["glutes", "hamstrings", "adductors"], sets);

  it("counts primary muscles fully and secondary ones half: bench partly shades triceps and shoulders", () => {
    const l = load([bench(4)]);
    expect(l.Chest).toMatchObject({ sets: 4, intensity: 1 });
    expect(l.Shoulders).toMatchObject({ sets: 2, intensity: 0.5, viaFullBody: false });
    expect(l.Arms).toMatchObject({ sets: 2, muscles: [{ region: "triceps", label: "Triceps", sets: 2 }] });
    expect(regionHeat([bench(4)])).toMatchObject({ chest: 1, shoulders: 0.5, triceps: 0.5, biceps: 0, lats: 0 });
  });

  it("gives a group its most-worked muscle's share, and lists its muscles by sets", () => {
    const l = load([squat(3)]);
    expect(l.Legs.sets).toBe(3); // one set of legs, not quads + glutes + hamstrings
    expect(l.Legs.muscles.map((m) => [m.label, m.sets])).toEqual([
      ["Quads", 3], // adductors fold into quads, which already count fully
      ["Hamstrings", 1.5],
      ["Glutes", 1.5],
    ]);
    const heat = regionHeat([squat(3)]);
    expect(heat).toMatchObject({ quadriceps: 1, glutes: 0.5, hamstrings: 0.5, calves: 0 });
  });

  it("shades a region by freshness-weighted sets with an as-of day", () => {
    // As of the squat's day, bench's 4 sets the day before count x0.75: 3 for chest.
    const heat = regionHeat([bench(4), squat(2)], "2026-11-24");
    expect(heat).toMatchObject({ chest: 1, triceps: 0.5, quadriceps: 2 / 3, glutes: 1 / 3 });
  });

  it("shades nothing for cardio or no entries", () => {
    const run = muscled("2026-11-23", "Run", "Cardio", ["quadriceps"], [], 1);
    expect(Object.values(regionHeat([run])).every((n) => n === 0)).toBe(true);
    expect(Object.values(regionHeat([])).every((n) => n === 0)).toBe(true);
  });

  it("with an as-of day, weights sets by freshness: x1 that day, x0.75 per day before", () => {
    const l = load2(
      [
        entry("2026-11-29", "Squat", "Legs", { sets: 4 }), // Sunday: x1 -> 4
        entry("2026-11-27", "Bench Press", "Chest", { sets: 8 }), // Friday, 2 days before: x0.5625 -> 4.5
      ],
      "2026-11-29",
    );
    expect(l.Chest).toMatchObject({ sets: 8, intensity: 1, lastDay: "2026-11-27" });
    expect(l.Chest!.weighted).toBeCloseTo(4.5);
    expect(l.Legs).toMatchObject({ sets: 4, weighted: 4, lastDay: "2026-11-29" });
    expect(l.Legs!.intensity).toBeCloseTo(4 / 4.5);
  });

  it("freshness is the EWMA decay for a 7-day window (Williams et al. 2017: lambda = 2 / (N + 1))", () => {
    expect(ACUTE_LAMBDA).toBe(0.25);
    const two = (n: number) => Math.round(n * 100) / 100;
    expect([0, 1, 2, 3, 4, 5, 6].map(freshness).map(two)).toEqual([1, 0.75, 0.56, 0.42, 0.32, 0.24, 0.18]);
    expect(freshness(1) / freshness(0)).toBeCloseTo(freshness(6) / freshness(5)); // a fixed ratio
    expect(FRESHNESS_HALF_LIFE).toBeCloseTo(2.41, 2);
    expect(freshness(FRESHNESS_HALF_LIFE)).toBeCloseTo(0.5);
    expect(freshness(-1)).toBe(1);
    expect(daysBetween("2026-11-30", "2026-12-02")).toBe(2);
  });

  it("acuteWindow: always 7 days, up to today for this week and up to Sunday for a past one", () => {
    expect(acuteWindow("2026-11-30", "2026-12-09")).toEqual({ from: "2026-11-30", to: "2026-12-07", asOf: "2026-12-06" });
    expect(acuteWindow("2026-12-07", "2026-12-09")).toEqual({ from: "2026-12-03", to: "2026-12-10", asOf: "2026-12-09" });
    // On Monday, Sunday's work is still there.
    expect(acuteWindow("2026-12-07", "2026-12-07")).toEqual({ from: "2026-12-01", to: "2026-12-08", asOf: "2026-12-07" });
    // On Sunday, that's the calendar week.
    expect(acuteWindow("2026-12-07", "2026-12-13")).toEqual({ from: "2026-12-07", to: "2026-12-14", asOf: "2026-12-13" });
  });

  it("labels sets in words", () => {
    expect([0, 1, 1.5, 6].map(loadLabel)).toEqual(["Not trained", "1 set", "1.5 sets", "6 sets"]);
  });
});

describe("groupTrends", () => {
  const SUNDAY = "2026-11-29";
  const LATER = "2027-01-01"; // "today" is past, so the as-of day is over
  /** Weekly sessions of one group, `weeks` of them, the last `daysBack` before SUNDAY. */
  const weekly = (group: string, sets: number, weeks: number, daysBack = 0) =>
    Array.from({ length: weeks }, (_, i) => entry(shiftDay(SUNDAY, -daysBack - 7 * i), group, group, { sets }));

  it("reads exactly usual for any routine that repeats weekly, whatever day it's checked", () => {
    const logs = [...weekly("Legs", 12, 9), ...weekly("Chest", 8, 9, 2), ...weekly("Chest", 8, 9, 5)];
    for (let d = 0; d < 7; d++) {
      const { ready, ratios } = groupTrends(logs, shiftDay(SUNDAY, -d), LATER);
      expect(ready).toBe(true);
      // Not 1 to the last digit: a short history's first days are only nearly level.
      expect(ratios.Legs).toBeGreaterThan(0.95);
      expect(ratios.Legs).toBeLessThan(1.05);
      expect(trendOf(ratios.Chest!)).toBe("about");
    }
  });

  it("goes up after a doubled week, and down after a skipped one", () => {
    // It builds over a few days: a doubled session reads "above" that day, "well above" by Sunday.
    const tuesdays = weekly("Legs", 6, 9, 12);
    const doubled = [...tuesdays, ...weekly("Legs", 12, 1, 5)];
    expect(trendOf(groupTrends(doubled, shiftDay(SUNDAY, -5), LATER).ratios.Legs!)).toBe("above");
    expect(trendOf(groupTrends(doubled, SUNDAY, LATER).ratios.Legs!)).toBe("well-above");
    const usual = weekly("Legs", 6, 9, 13); // due on Monday, skipped
    expect(trendOf(groupTrends(usual, SUNDAY, LATER).ratios.Legs!)).toBe("well-below");
  });

  it("counts secondary muscles half toward their group's trend", () => {
    const benches = Array.from({ length: 9 }, (_, i) => {
      const e = entry(shiftDay(SUNDAY, -7 * i), "Bench Press", "Chest", { sets: 4 });
      return { ...e, exercise: { ...e.exercise, primary_muscles: ["chest"], secondary_muscles: ["triceps"] } };
    });
    // A doubled curl week on top of usual bench work: arms read above usual, chest stays usual.
    const curls = entry(shiftDay(SUNDAY, -1), "Curl", "Arms", { sets: 4 });
    const { ratios } = groupTrends([...benches, curls], SUNDAY, LATER);
    expect(trendOf(ratios.Chest!)).toBe("about");
    expect(trendOf(ratios.Arms!)).not.toBe("about");
    expect(ratios.Shoulders).toBeUndefined();
  });

  it("waits for four weeks of logs, and cardio doesn't count toward them", () => {
    expect(groupTrends([], SUNDAY, LATER)).toEqual({ ready: false, ratios: {} });
    expect(groupTrends(weekly("Legs", 6, 4), SUNDAY, LATER).ready).toBe(false); // first log 21 days ago
    expect(groupTrends(weekly("Legs", 6, 5), SUNDAY, LATER).ready).toBe(true); // 28 days ago
    const cardio = entry(shiftDay(SUNDAY, -40), "Run", "Cardio", { weight: null, reps: null, sets: null, duration_seconds: 600 });
    expect(groupTrends([cardio, ...weekly("Legs", 6, 4)], SUNDAY, LATER).ready).toBe(false);
  });

  it("says nothing about a group not trained in four weeks, and ignores anything after the day", () => {
    const logs = [...weekly("Legs", 6, 9), entry(shiftDay(SUNDAY, -28), "Curl", "Arms"), entry(shiftDay(SUNDAY, 1), "Bench", "Chest")];
    const { ratios } = groupTrends(logs, SUNDAY, LATER);
    expect(Object.keys(ratios)).toEqual(["Legs"]);
  });

  it("doesn't count today against a group before it's trained today", () => {
    const beforeLegs = weekly("Legs", 12, 8, 7); // weekly, due today
    expect(trendOf(groupTrends(beforeLegs, SUNDAY, SUNDAY).ratios.Legs!)).toBe("about");
    // Once the day is over it was skipped.
    expect(trendOf(groupTrends(beforeLegs, SUNDAY, LATER).ratios.Legs!)).not.toBe("about");
  });

  it("counts full-body sets toward every group", () => {
    const { ratios } = groupTrends(weekly("Full body", 4, 9), SUNDAY, LATER);
    expect(Object.keys(ratios)).toHaveLength(6);
  });
});

describe("trendOf", () => {
  it("has five steps", () => {
    expect([0, 0.59, 0.6, 0.85, 0.86, 1, 1.14, 1.15, 1.29, 1.3, 4].map(trendOf)).toEqual([
      "well-below", "well-below", "below", "below", "about", "about", "about", "above", "above", "well-above", "well-above",
    ]);
  });
});
