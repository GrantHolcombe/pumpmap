// A recap is added up in the database (backend/app/recap.py), everything else on the phone. These
// work out the shared example logs with the phone's own rules, and backend/tests/test_recap.py
// with the SQL, so the two can't drift apart.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { weighIns, withLoad } from "./body-weight";
import { convert, dayKey, personalRecords, shiftDay, type LogEntry, type PRKind } from "./lifting";
import { periodOf } from "./periods";
import { beforeLabel, recapGroups, recapRange, recordLabel, setWork, type Recap, type RecapTotals } from "./recap";
import { heatOf, regionHeat, totals, trainedDays, weekStart, type SummaryEntry } from "./summary";
import type { Exercise } from "./api";

const cases = JSON.parse(readFileSync(new URL("../../../backend/tests/data/recap_cases.json", import.meta.url), "utf8"));

const before = process.env.TZ;
beforeEach(() => (process.env.TZ = cases.tz));
afterEach(() => {
  if (before === undefined) delete process.env.TZ;
  else process.env.TZ = before;
});

/** The shared example's entries as the API would send them, with their body weight. */
function load(): SummaryEntry[] {
  const list = weighIns(
    cases.weigh_ins.map((w: { at: string }, i: number) => ({ ...w, id: i, kind: "weight", measured_at: w.at })),
  );
  const entries = cases.entries.map((e: Record<string, unknown>, i: number) => ({
    weight: null,
    reps: null,
    sets: null,
    set_details: [],
    ...e,
    id: i + 1,
    duration_seconds: e.duration,
    performed_at: e.at,
    exercise: cases.exercises.find((x: { name: string }) => x.name === e.exercise),
  }));
  return withLoad(entries as SummaryEntry[], (e) => e.exercise, list);
}

const round = (n: number) => Math.round(n * 1e4) / 1e4;

function recapOf(entries: SummaryEntry[]) {
  const inside = ([from, to]: [string, string], list: SummaryEntry[]) =>
    list.filter((e) => dayKey(e.performed_at) >= from && dayKey(e.performed_at) <= to);
  const names = [...new Set(entries.map((e) => e.exercise.name))];
  const records = new Map<number, PRKind[]>(
    names.flatMap((n) => [...personalRecords(entries.filter((e) => e.exercise.name === n) as LogEntry[])]),
  );
  const total = (list: SummaryEntry[]) => {
    const t = totals(list, "kg");
    return {
      days: t.days,
      sets: t.sets,
      reps: t.reps,
      volume_kg: round(t.volume),
      cardio_seconds: t.cardioSeconds,
      exercises: t.exercises.length,
      records: list.filter((e) => records.has(e.id)).length,
    };
  };
  const now = inside(cases.period, entries);
  const then = inside(cases.before, entries);
  return {
    total: total(now),
    before: total(then),
    exercises: Object.fromEntries(
      names
        .filter((n) => [...now, ...then].some((e) => e.exercise.name === n))
        .map((n) => {
          const of = (list: SummaryEntry[]) => list.filter((e) => e.exercise.name === n);
          const kinds = new Set(of(now).flatMap((e) => records.get(e.id) ?? []));
          return [n, { total: total(of(now)), before: total(of(then)), records: [...kinds].sort() }];
        }),
    ),
  };
}

describe("the shared recap cases", () => {
  it("come out the same by the app's own rules", () => {
    expect(recapOf(load())).toEqual(cases.expected);
  });

  it("match the week summaries' days, added up", () => {
    const entries = load();
    let days = 0;
    let sets = 0;
    for (let week = weekStart(cases.period[0]); week <= cases.period[1]; week = shiftDay(week, 7)) {
      for (const d of trainedDays(entries, week, "lb")) {
        if (d.day < cases.period[0] || d.day > cases.period[1]) continue;
        days += 1;
        sets += d.sets;
      }
    }
    expect({ days, sets }).toEqual({ days: cases.expected.total.days, sets: cases.expected.total.sets });
  });

  it("volume is the same added up in kg and shown in lb", () => {
    const entries = load();
    expect(convert(totals(entries, "kg").volume, "kg", "lb")).toBeCloseTo(totals(entries, "lb").volume, 6);
  });
});

describe("recapRange", () => {
  const range = (view: "month" | "year", day: string, now: string) => {
    const r = recapRange(periodOf(view, day), now);
    return [r.start, r.end, r.beforeStart, r.beforeEnd, r.soFar];
  };

  it("compares a finished period with all of the one before", () => {
    expect(range("month", "2026-11-15", "2026-12-31")).toEqual(["2026-11-01", "2026-11-30", "2026-10-01", "2026-10-31", false]);
    expect(range("year", "2025-06-01", "2026-12-31")).toEqual(["2025-01-01", "2025-12-31", "2024-01-01", "2024-12-31", false]);
  });

  it("compares an unfinished one with the same days of the one before", () => {
    expect(range("month", "2026-12-10", "2026-12-10")).toEqual(["2026-12-01", "2026-12-31", "2026-11-01", "2026-11-10", true]);
    expect(range("year", "2026-12-10", "2026-12-10")).toEqual(["2026-01-01", "2026-12-31", "2025-01-01", "2025-12-10", true]);
    expect(range("month", "2027-01-01", "2027-01-01").slice(2)).toEqual(["2026-12-01", "2026-12-01", true]);
  });

  it("stops at the end of a shorter month", () => {
    expect(range("month", "2026-03-30", "2026-03-30")[3]).toBe("2026-02-28");
    expect(range("year", "2028-02-29", "2028-02-29")[3]).toBe("2027-02-28");
  });

  it("is over on its last day: the whole period counts", () => {
    expect(range("month", "2026-12-31", "2026-12-31").slice(3)).toEqual(["2026-11-30", false]);
    expect(range("month", "2027-02-28", "2027-02-28").slice(3)).toEqual(["2027-01-31", false]);
  });

  it("says what it compares with", () => {
    const label = (view: "month" | "year", day: string, now: string) => beforeLabel(recapRange(periodOf(view, day), now), view);
    expect(label("month", "2026-11-15", "2026-12-31")).toBe("October 2026");
    expect(label("month", "2026-12-10", "2026-12-10")).toBe("Nov 1 – 10");
    expect(label("month", "2026-12-01", "2026-12-01")).toBe("Nov 1");
    expect(label("year", "2025-01-01", "2026-12-10")).toBe("2024");
    expect(label("year", "2026-12-10", "2026-12-10")).toBe("Jan 1 – Dec 10, 2025");
  });
});

describe("what a recap shows", () => {
  const t = (over: Partial<RecapTotals> = {}): RecapTotals => ({
    days: 0, sets: 0, reps: 0, volume_kg: 0, cardio_seconds: 0, exercises: 0, records: 0, ...over,
  });
  const exercise = (name: string, muscle_group: string, over: Partial<Exercise> = {}): Exercise => ({
    id: 1, name, muscle_group, equipment: "Barbell", custom: false, retired: false, ...over,
  });
  const bench = exercise("Bench Press", "Chest", { primary_muscles: ["chest"], secondary_muscles: ["triceps"] });
  const recap: Recap = {
    first_day: "2026-01-01",
    total: t(),
    before: t(),
    exercises: [
      { exercise: bench, total: t({ days: 3, sets: 9, volume_kg: 1000 }), before: t({ days: 1, sets: 4 }), records: {} },
      { exercise: exercise("Fly", "Chest"), total: t({ days: 1, sets: 3, volume_kg: 100 }), before: t(), records: {} },
      { exercise: exercise("Run", "Cardio"), total: t({ days: 1, cardio_seconds: 600 }), before: t(), records: {} },
      { exercise: exercise("Squat", "Legs"), total: t(), before: t({ days: 2, sets: 6 }), records: {} },
    ],
  };

  it("adds exercises up by muscle group, like the week summary's rows", () => {
    const rows = recapGroups(recap, "kg");
    expect(rows.map((r) => r.group)).toEqual(["Chest", "Back", "Legs", "Shoulders", "Arms", "Core", "Cardio"]);
    expect(rows[0]).toMatchObject({ sets: 12, volume: 1100, exercises: ["Bench Press", "Fly"], previous: { sets: 4 } });
    expect(rows[2]).toMatchObject({ sets: 0, exercises: [], previous: { sets: 6 } });
    expect(rows[6]).toMatchObject({ cardioSeconds: 600 });
  });

  it("shades the body map as the same sets would one by one", () => {
    const one = { ...recap, exercises: recap.exercises.slice(0, 1) };
    const entry = { id: 1, exercise_id: 1, weight: 1, unit: "kg", reps: 1, sets: 9, set_details: [], performed_at: "2026-12-01T12:00:00Z", exercise: bench } as SummaryEntry;
    expect(heatOf(setWork(one))).toEqual(regionHeat([entry]));
    // Nothing from an exercise only done in the period before.
    expect(setWork(recap).map((w) => w.sets)).toEqual([9, 3, 0]);
  });

  it("writes records in the person's units", () => {
    expect(recordLabel("weight", 225 / 2.2046226218, bench, "lb")).toBe("Heaviest weight 225 lb");
    expect(recordLabel("weight", 30, { ...bench, body_weight_pct: 95, assisted: true }, "kg")).toBe("Least assist 30 kg");
    expect(recordLabel("volume", 2122.8, bench, "kg")).toBe("Most volume 2,123 kg");
    expect(recordLabel("hold", 75, bench, "lb")).toBe("Longest hold 1 min 15 s");
    expect(recordLabel("distance", 45 * 0.9144, bench, "lb")).toBe("Longest carry 45 yd");
    expect(recordLabel("farthest", 8000, bench, "kg")).toBe("Longest distance 8 km");
    expect(recordLabel("farthest", 5 * 1609.344, bench, "lb")).toBe("Longest distance 5 mi");
    expect(recordLabel("pace", 300, bench, "kg")).toBe("Fastest pace 5:00 /km");
    expect(recordLabel("pace", 300, bench, "lb")).toBe("Fastest pace 8:03 /mi");
  });
});
