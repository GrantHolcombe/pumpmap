// Weekly training summary: totals for a week and per muscle group, compared with the week
// before. Pure functions over log entries (each with its exercise), so the muscle-group heat map
// can reuse the per-group totals later.
import { CARDIO, dayKey, liftMetrics, setsOf, shiftDay, today, type LoadFields, type LogEntry, type Unit } from "./lifting";

/** Always listed, trained or not, so a skipped group stands out. Others appear when logged. */
export const MAIN_GROUPS = ["Chest", "Back", "Legs", "Shoulders", "Arms", "Core"] as const;

export type SummaryEntry = LogEntry & {
  exercise: { id: number; name: string; muscle_group: string } & LoadFields;
};

export interface Totals {
  /** Distinct days with at least one entry. */
  days: number;
  sets: number;
  reps: number;
  /** Weight × reps over every set, in the display unit. Bodyweight and assisted sets count body
   *  weight when entries carry a `load` (lib/body-weight.ts); otherwise only the logged weight. */
  volume: number;
  /** Time on cardio, which adds no sets, reps or volume. */
  cardioSeconds: number;
  /** Exercise names, in the order first done. */
  exercises: string[];
}

export interface GroupRow extends Totals {
  group: string;
  /** The same group in the week before. */
  previous: Totals;
}

export interface WeekSummary {
  /** Monday, YYYY-MM-DD. */
  start: string;
  total: Totals;
  previous: Totals;
  /** Most sets first; untrained main groups last, in body order. */
  groups: GroupRow[];
}

/** The Monday on or before a day (weeks run Monday to Sunday). */
export function weekStart(day: string): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const weekday = new Date(y, m - 1, d, 12).getDay(); // 0 = Sunday
  return shiftDay(day, -((weekday + 6) % 7));
}

/** "Nov 23 – 29", or "Nov 30 – Dec 6" across a month. */
export function formatWeek(start: string): string {
  const end = shiftDay(start, 6);
  const at = (day: string) => new Date(`${day}T12:00:00`);
  const month = (day: string) => at(day).toLocaleDateString(undefined, { month: "short" });
  const date = (day: string) => at(day).getDate();
  return month(start) === month(end)
    ? `${month(start)} ${date(start)} – ${date(end)}`
    : `${month(start)} ${date(start)} – ${month(end)} ${date(end)}`;
}

const empty = (): Totals => ({ days: 0, sets: 0, reps: 0, volume: 0, cardioSeconds: 0, exercises: [] });

export function totals(entries: SummaryEntry[], unit: Unit): Totals {
  const t = empty();
  const days = new Set<string>();
  for (const entry of entries) {
    days.add(dayKey(entry.performed_at));
    const sets = setsOf(entry);
    t.sets += sets.length;
    t.reps += sets.reduce((sum, s) => sum + s.reps, 0);
    t.volume += liftMetrics(entry, unit).volume;
    t.cardioSeconds += entry.duration_seconds ?? 0;
    if (!t.exercises.includes(entry.exercise.name)) t.exercises.push(entry.exercise.name);
  }
  t.days = days.size;
  return t;
}

function byGroup(entries: SummaryEntry[]): Map<string, SummaryEntry[]> {
  const groups = new Map<string, SummaryEntry[]>();
  for (const entry of entries) {
    const list = groups.get(entry.exercise.muscle_group) ?? [];
    list.push(entry);
    groups.set(entry.exercise.muscle_group, list);
  }
  return groups;
}

/**
 * Summarizes the week starting `start` (a Monday) against the week before it. `entries` may
 * cover both weeks (and nothing else matters: they're split by local day).
 */
export function summarizeWeek(entries: SummaryEntry[], start: string, unit: Unit): WeekSummary {
  const sorted = [...entries].sort((a, b) => a.performed_at.localeCompare(b.performed_at));
  const prevStart = shiftDay(start, -7);
  const end = shiftDay(start, 7);
  const inRange = (from: string, to: string) =>
    sorted.filter((e) => {
      const day = dayKey(e.performed_at);
      return day >= from && day < to;
    });
  const thisWeek = inRange(start, end);
  const lastWeek = inRange(prevStart, start);

  return {
    start,
    total: totals(thisWeek, unit),
    previous: totals(lastWeek, unit),
    groups: groupRows(thisWeek, lastWeek, unit),
  };
}

/** The days of a week (Monday `start`) with anything logged, oldest first, each with its sets
 *  and exercises: the week summary's list of days, each opening that day's summary. */
export function trainedDays(
  entries: SummaryEntry[],
  start: string,
  unit: Unit,
): { day: string; sets: number; exercises: string[] }[] {
  const end = shiftDay(start, 7);
  const byDay = new Map<string, SummaryEntry[]>();
  for (const e of entries) {
    const day = dayKey(e.performed_at);
    if (day >= start && day < end) byDay.set(day, [...(byDay.get(day) ?? []), e]);
  }
  return [...byDay]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, list]) => {
      const t = totals(list, unit);
      return { day, sets: t.sets, exercises: t.exercises };
    });
}

/**
 * Totals per muscle group for some entries, each with the same group's totals from `before`
 * (empty when there's nothing to compare with, e.g. one workout). Every main group is listed,
 * trained or not; most sets first, untrained main groups last in body order. Cardio, when
 * logged, comes last (it has time, not sets). Used by the week summary and the workout summary,
 * so they read the same.
 */
export function groupRows(entries: SummaryEntry[], before: SummaryEntry[], unit: Unit): GroupRow[] {
  const now = byGroup(entries);
  const then = byGroup(before);
  const names = new Set<string>([...MAIN_GROUPS, ...now.keys(), ...then.keys()]);
  const order = (g: string) => {
    if (g === CARDIO) return MAIN_GROUPS.length + 1;
    const i = (MAIN_GROUPS as readonly string[]).indexOf(g);
    return i === -1 ? MAIN_GROUPS.length : i;
  };
  return [...names]
    .map((group) => ({
      group,
      ...totals(now.get(group) ?? [], unit),
      previous: totals(then.get(group) ?? [], unit),
    }))
    .sort(
      (a, b) =>
        Number(a.group === CARDIO) - Number(b.group === CARDIO) ||
        b.sets - a.sets ||
        order(a.group) - order(b.group) ||
        a.group.localeCompare(b.group),
    );
}

/** "+3", "−2" or "" for no change, for "vs last week" labels. */
export function signed(diff: number, format: (n: number) => string = String): string {
  if (Math.abs(diff) < 0.005) return "";
  return `${diff > 0 ? "+" : "−"}${format(Math.abs(diff))}`;
}

/** Big volumes read better short: 8,450 → "8,450", 124,300 → "124K". */
export function compact(n: number): string {
  return Math.round(n).toLocaleString(undefined, n >= 100_000 ? { notation: "compact", maximumFractionDigits: 1 } : {});
}

// ---------------------------------------------------------------------------------------------
// Acute load: how much each muscle group did within one summary's scope
// ---------------------------------------------------------------------------------------------

/**
 * Acute load is an exponentially weighted moving average (EWMA) over a 7-day window, as in
 * Williams, West, Cross & Stokes (2017), "Better way to determine the acute:chronic workload
 * ratio?", Br J Sports Med 51(3):209-210 (Grant, 2026-12-10; it replaced a straight-line
 * x1, x0.9 ... x0.4). The decay is lambda = 2 / (N + 1), so each day back counts x(1 - lambda).
 */
export const ACUTE_DAYS = 7;
export const ACUTE_LAMBDA = 2 / (ACUTE_DAYS + 1);

/** Weight for a set done `daysAgo` days before the "as of" day: x1 that day, then x0.75 per day
 * before (1, 0.75, 0.56, 0.42, 0.32, 0.24, 0.18). The future counts in full. */
export const freshness = (daysAgo: number) => (1 - ACUTE_LAMBDA) ** Math.max(0, daysAgo);

/** Days for a set's weight to halve (about 2.4). */
export const FRESHNESS_HALF_LIFE = Math.log(0.5) / Math.log(1 - ACUTE_LAMBDA);

/** Which entries a week summary's body map covers ([from, to), local days) and the day its
 *  freshness is measured from. Past weeks run Monday to Sunday, as of Sunday. The current week
 *  is a Beta experiment (lib/experiments.ts "acute-window", Grant 2026-12-10): Monday to today
 *  ("week", fits the week summary), or the last 7 days ("rolling", what the EWMA window means). */
export function acuteWindow(
  week: string,
  today: string,
  variant: "week" | "rolling",
): { from: string; to: string; asOf: string } {
  const sunday = shiftDay(week, 6);
  if (sunday < today) return { from: week, to: shiftDay(week, 7), asOf: sunday };
  if (variant === "rolling") return { from: shiftDay(today, 1 - ACUTE_DAYS), to: shiftDay(today, 1), asOf: today };
  return { from: week, to: shiftDay(week, 7), asOf: today };
}

/** Whole calendar days from one YYYY-MM-DD to another (local days, DST-safe). */
export function daysBetween(from: string, to: string): number {
  const noon = (day: string) => {
    const [y, m, d] = day.split("-").map(Number) as [number, number, number];
    return new Date(y, m - 1, d, 12).getTime();
  };
  return Math.round((noon(to) - noon(from)) / 86_400_000);
}

export interface GroupLoad {
  group: (typeof MAIN_GROUPS)[number];
  /** Sets that count toward this group: its own, plus half of every full-body set. */
  sets: number;
  /** The same sets weighted by freshness (equal to `sets` when there's no "as of" day). */
  weighted: number;
  /** 0 (untrained) to 1 (the most-loaded group in this scope), for the shading. */
  intensity: number;
  /** True when only full-body sets counted toward it. */
  viaFullBody: boolean;
  /** The last local day (YYYY-MM-DD) it was trained in this scope, or null. */
  lastDay: string | null;
}

/**
 * Load per main muscle group from exactly the entries given: one workout, or one week (Grant,
 * 2026-12-02: Acute load has the same scope as the summary it's on). Shaded relative to the
 * most-loaded group. A full-body set counts half toward every group; "Other" toward none.
 *
 * With `asOf` (the week view: today, or a past week's Sunday), each set is weighted by
 * freshness(days before asOf), the EWMA decay above, so recent work counts more. A day is a
 * single day, so it passes no `asOf`.
 */
export function muscleLoad(entries: SummaryEntry[], asOf?: string): GroupLoad[] {
  const own = new Map<string, { sets: number; weighted: number; last: string }>();
  const body = { sets: 0, weighted: 0, last: "" };
  for (const entry of entries) {
    const day = dayKey(entry.performed_at);
    const sets = setsOf(entry).length;
    const weighted = sets * (asOf ? freshness(daysBetween(day, asOf)) : 1);
    const group = entry.exercise.muscle_group;
    // Cardio has no sets to shade with; "Other" belongs to no group.
    if (group === "Other" || group === CARDIO) continue;
    const into = group === "Full body" ? body : own.get(group) ?? { sets: 0, weighted: 0, last: "" };
    into.sets += sets;
    into.weighted += weighted;
    if (day > into.last) into.last = day;
    if (group !== "Full body") own.set(group, into);
  }
  const rows = MAIN_GROUPS.map((group) => {
    const g = own.get(group);
    const last = [g?.last ?? "", body.last].sort().at(-1) || null;
    return {
      group,
      sets: (g?.sets ?? 0) + body.sets / 2,
      weighted: (g?.weighted ?? 0) + body.weighted / 2,
      viaFullBody: !g && body.sets > 0,
      lastDay: last,
    };
  });
  const max = Math.max(0, ...rows.map((r) => r.weighted));
  return rows.map((r) => ({ ...r, intensity: max ? r.weighted / max : 0 }));
}

/** "6 sets", "1 set", "1.5 sets" (half sets come from full-body work), or "Not trained". */
export function loadLabel(sets: number): string {
  if (sets <= 0) return "Not trained";
  const n = Number.isInteger(sets) ? String(sets) : sets.toFixed(1);
  return `${n} ${sets === 1 ? "set" : "sets"}`;
}

// ---------------------------------------------------------------------------------------------
// Trend: each muscle group's last 7 days against its own usual (Pro; Grant, 2026-12-10)
// ---------------------------------------------------------------------------------------------

/** Chronic load, "your usual": the same EWMA over 28 days (Williams et al., 2017, as above). */
export const CHRONIC_DAYS = 28;
export const CHRONIC_LAMBDA = 2 / (CHRONIC_DAYS + 1);
/** How many days of logs, ending on the "as of" day, the trend is worked out from: far enough
 *  back that anything older would count under 2%. */
export const TREND_HISTORY_DAYS = 2 * CHRONIC_DAYS;
/** Acute / chronic cutoffs. Between `below` and `above` is "about usual". */
export const TREND_CUTOFFS = { wellBelow: 0.6, below: 0.85, above: 1.15, wellAbove: 1.3 } as const;

export type Trend = "well-below" | "below" | "about" | "above" | "well-above";

/** Words only, never a safety claim: no "risk", "danger" or "sweet spot" (Grant, 2026-12-10). */
export const TREND_LABELS: Record<Trend, string> = {
  "well-below": "Well below usual",
  below: "Below usual",
  about: "About usual",
  above: "Above usual",
  "well-above": "Well above usual",
};

export function trendOf(ratio: number): Trend {
  if (ratio < TREND_CUTOFFS.wellBelow) return "well-below";
  if (ratio <= TREND_CUTOFFS.below) return "below";
  if (ratio < TREND_CUTOFFS.above) return "about";
  return ratio < TREND_CUTOFFS.wellAbove ? "above" : "well-above";
}

export interface GroupTrends {
  /** False until there are about 4 weeks of logs to call "usual". */
  ready: boolean;
  /** Acute / chronic per group; no entry for a group not trained in the last 28 days. */
  ratios: Partial<Record<(typeof MAIN_GROUPS)[number], number>>;
}

/**
 * Compares each group's acute load with its chronic load as of a day, from sets (counted as
 * muscleLoad does). `entries` should cover TREND_HISTORY_DAYS up to `asOf`.
 *
 * The plain ratio swings with the day of the week: legs once a week, never changing, reads 1.64
 * on leg day and 0.45 six days later. So both sides are averaged over the last 7 days, which makes
 * any routine that repeats weekly read exactly 1 (Grant, 2026-12-10). For the same reason, today
 * only counts for a group once it's been trained today: the day isn't over.
 */
export function groupTrends(entries: SummaryEntry[], asOf: string, now = today()): GroupTrends {
  const counted = entries
    .map((e) => ({ day: dayKey(e.performed_at), group: e.exercise.muscle_group, sets: setsOf(e).length }))
    .filter((e) => e.sets && e.day <= asOf && e.group !== "Other" && e.group !== CARDIO);
  const first = counted.reduce((min, e) => (e.day < min ? e.day : min), asOf);
  const lastIndex = daysBetween(first, asOf);
  if (lastIndex < CHRONIC_DAYS) return { ready: false, ratios: {} };

  const ratios: GroupTrends["ratios"] = {};
  for (const group of MAIN_GROUPS) {
    const work = counted
      .filter((e) => e.group === group || e.group === "Full body")
      .map((e) => ({ at: daysBetween(first, e.day), sets: e.group === group ? e.sets : e.sets / 2 }));
    const end = asOf === now && !work.some((w) => w.at === lastIndex) ? lastIndex - 1 : lastIndex;
    if (!work.some((w) => w.at > end - CHRONIC_DAYS)) continue;

    // The EWMA on each of the last 7 days, added up. Dividing by the weight of the days there
    // are logs for keeps a short history from reading low.
    const average = (lambda: number) => {
      let sum = 0;
      for (let d = end - ACUTE_DAYS + 1; d <= end; d++) {
        const load = work.reduce((s, w) => (w.at <= d ? s + w.sets * lambda * (1 - lambda) ** (d - w.at) : s), 0);
        sum += load / (1 - (1 - lambda) ** (d + 1));
      }
      return sum;
    };
    ratios[group] = average(ACUTE_LAMBDA) / average(CHRONIC_LAMBDA);
  }
  return { ready: true, ratios };
}
