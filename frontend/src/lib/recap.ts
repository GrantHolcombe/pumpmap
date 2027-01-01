// A month's or a year's recap, and the period it's compared with. The API adds up the totals and
// finds the records (backend/app/recap.py), by the same rules as lifting.ts and summary.ts:
// recap.test.ts and the API's tests check both against the same example logs.
import type { Exercise } from "./api";
import {
  convert,
  convertCardioDistance,
  convertDistance,
  formatCardioDistance,
  formatDistance,
  formatDuration,
  formatPace,
  formatWeight,
  prLabel,
  shiftDay,
  type PRKind,
  type Unit,
} from "./lifting";
import { formatPeriod, lastDayOf, periodOf, type Period } from "./periods";
import { compact, empty, inGroupOrder, MAIN_GROUPS, type GroupRow, type SetWork, type Totals } from "./summary";

export interface RecapTotals {
  days: number;
  sets: number;
  reps: number;
  volume_kg: number;
  cardio_seconds: number;
  exercises: number;
  /** Entries that set at least one record when they were logged. */
  records: number;
}

export interface RecapExercise {
  exercise: Exercise;
  total: RecapTotals;
  before: RecapTotals;
  /** The best of each record set in the period: kg, seconds, meters, or seconds per km. */
  records: Partial<Record<PRKind, number>>;
}

export interface Recap {
  /** The first day anything was logged, or null. */
  first_day: string | null;
  total: RecapTotals;
  before: RecapTotals;
  /** Most days first. Ones only done in the period before come last, with nothing in `total`. */
  exercises: RecapExercise[];
}

export interface RecapRange {
  start: string;
  end: string;
  beforeStart: string;
  beforeEnd: string;
  /** The period isn't over, so it's compared with the same part of the one before. */
  soFar: boolean;
}

/** The days a recap covers and compares with. December 1 to 10 compares with November 1 to 10 and
 *  this year with last year up to the same date, so an unfinished period doesn't read as behind
 *  (Grant, 2026-12-31). A finished one compares with all of the one before. */
export function recapRange(period: Period, now: string): RecapRange {
  const before = periodOf(period.view, shiftDay(period.start, -1));
  const soFar = now >= period.start && now < period.end;
  let beforeEnd = before.end;
  if (soFar) {
    // The same date, or that month's last day when it's shorter (March 30, February 29).
    const month = period.view === "month" ? before.start.slice(0, 7) : `${before.start.slice(0, 4)}-${now.slice(5, 7)}`;
    const same = `${month}-${now.slice(8)}`;
    const last = lastDayOf(month);
    beforeEnd = same < last ? same : last;
  }
  return { start: period.start, end: period.end, beforeStart: before.start, beforeEnd, soFar };
}

/** What it's compared with: "November 2026", "Nov 1 – 10", "2025" or "Jan 1 – Dec 10, 2025". */
export function beforeLabel(range: RecapRange, view: Period["view"]): string {
  if (!range.soFar) return formatPeriod(periodOf(view, range.beforeStart));
  const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const { beforeStart: from, beforeEnd: to } = range;
  if (view === "year") return `${day(from)} – ${day(to)}, ${from.slice(0, 4)}`;
  return from === to ? day(from) : `${day(from)} – ${Number(to.slice(8))}`;
}

/** The exercises done in the period, most used first. */
export const used = (recap: Recap) => recap.exercises.filter((e) => e.total.days > 0);

/** Each exercise's sets, for the body map. */
export const setWork = (recap: Recap): SetWork[] =>
  used(recap).map((e) => ({ exercise: e.exercise, sets: e.total.sets, day: "" }));

/** Rows for "Sets by muscle group". Days can't be added up across exercises, so they stay 0. */
export function recapGroups(recap: Recap, unit: Unit): GroupRow[] {
  const rows = new Map<string, GroupRow>(
    MAIN_GROUPS.map((group) => [group, { group, ...empty(), previous: empty() }]),
  );
  const add = (into: Totals, t: RecapTotals, name: string) => {
    if (!t.days) return;
    into.sets += t.sets;
    into.reps += t.reps;
    into.volume += convert(t.volume_kg, "kg", unit);
    into.cardioSeconds += t.cardio_seconds;
    into.exercises.push(name);
  };
  for (const { exercise, total, before } of recap.exercises) {
    const group = exercise.muscle_group;
    const row = rows.get(group) ?? { group, ...empty(), previous: empty() };
    rows.set(group, row);
    add(row, total, exercise.name);
    add(row.previous, before, exercise.name);
  }
  return inGroupOrder([...rows.values()]);
}

/** "Heaviest weight 225 lb": a record's name and value, in the person's units. */
export function recordLabel(kind: PRKind, value: number, exercise: Exercise, unit: Unit): string {
  return `${prLabel(kind, exercise)} ${recordValue(kind, value, unit)}`;
}

function recordValue(kind: PRKind, value: number, unit: Unit): string {
  switch (kind) {
    case "weight":
      return formatWeight(convert(value, "kg", unit), unit);
    case "e1rm":
    case "volume":
      return `${compact(convert(value, "kg", unit))} ${unit}`;
    case "time":
    case "hold":
      return formatDuration(value);
    case "distance":
      return formatDistance(convertDistance(value, "kg", unit), unit);
    case "farthest":
      return formatCardioDistance(convertCardioDistance(value / 1000, "kg", unit), unit);
    case "pace":
      // Seconds per km, so per mile it's longer by the km in one.
      return formatPace(value / convertCardioDistance(1, "kg", unit), unit);
  }
}
