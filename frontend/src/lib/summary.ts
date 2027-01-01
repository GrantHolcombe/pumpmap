// Weekly training summary: totals for a week and per muscle group, compared with the week
// before. Pure functions over log entries (each with its exercise), so the muscle-group heat map
// can reuse the per-group totals later.
import {
  CARDIO,
  dayKey,
  liftMetrics,
  setsOf,
  shiftDay,
  today,
  workingSets,
  type LoadFields,
  type LogEntry,
  type Unit,
} from "./lifting";
import { exerciseWeights, GROUP_OF, REGION_LABELS, REGIONS, type MuscleFields, type Region } from "./muscles";
// The help page quotes them (pages/values.ts reads this module).
export { FULL_BODY_WEIGHT, SECONDARY_WEIGHT } from "./muscles";

/** Always listed, trained or not, so a skipped group stands out. Others appear when logged. */
export const MAIN_GROUPS = ["Chest", "Back", "Legs", "Shoulders", "Arms", "Core"] as const;

export type SummaryEntry = LogEntry & {
  exercise: { id: number; name: string } & MuscleFields & LoadFields;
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

export const empty = (): Totals => ({ days: 0, sets: 0, reps: 0, volume: 0, cardioSeconds: 0, exercises: [] });

export function totals(entries: SummaryEntry[], unit: Unit): Totals {
  const t = empty();
  const days = new Set<string>();
  for (const entry of entries) {
    days.add(dayKey(entry.performed_at));
    // Warm-ups are left out of sets, reps and volume.
    const sets = workingSets(setsOf(entry));
    t.sets += sets.length;
    t.reps += sets.reduce((sum, s) => sum + (s.reps ?? 0), 0); // holds and carries have none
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
  return inGroupOrder(
    [...names].map((group) => ({
      group,
      ...totals(now.get(group) ?? [], unit),
      previous: totals(then.get(group) ?? [], unit),
    })),
  );
}

/** Most sets first, untrained main groups last in body order, then Cardio. */
export function inGroupOrder(rows: GroupRow[]): GroupRow[] {
  const order = (g: string) => {
    if (g === CARDIO) return MAIN_GROUPS.length + 1;
    const i = (MAIN_GROUPS as readonly string[]).indexOf(g);
    return i === -1 ? MAIN_GROUPS.length : i;
  };
  return [...rows].sort(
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
 *  freshness is measured from: always 7 days. For the current week that's the last 7 days up to
 *  today, so Sunday's work still shows on Monday (Grant, 2026-12-10); a past week is its Monday to
 *  Sunday, as of Sunday. */
export function acuteWindow(week: string, today: string): { from: string; to: string; asOf: string } {
  const sunday = shiftDay(week, 6);
  const asOf = sunday < today ? sunday : today;
  return { from: shiftDay(asOf, 1 - ACUTE_DAYS), to: shiftDay(asOf, 1), asOf };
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
  /** Sets that count toward this group: 1 per set where it's the main work, 0.5 where it only
   *  helps (lib/muscles.ts), so bench press is 1 set of chest and 0.5 of arms and shoulders. */
  sets: number;
  /** The same sets weighted by freshness (equal to `sets` when there's no "as of" day). */
  weighted: number;
  /** 0 (untrained) to 1 (the most-loaded group in this scope), for the list's swatch. */
  intensity: number;
  /** True when only full-body sets without muscles counted toward it. */
  viaFullBody: boolean;
  /** The last local day (YYYY-MM-DD) it was trained in this scope, or null. */
  lastDay: string | null;
  /** Its trained regions, most sets first ("Quads 6 · Glutes 2.5"). */
  muscles: { region: Region; label: string; sets: number }[];
}

interface Tally {
  sets: number;
  weighted: number;
  last: string;
}
const tally = (): Tally => ({ sets: 0, weighted: 0, last: "" });

/** Working sets of one exercise on a day. A recap has only an exercise's total for the period, and
 *  no day (lib/recap.ts). */
export interface SetWork {
  exercise: MuscleFields;
  sets: number;
  day: string;
}

const workOf = (entries: SummaryEntry[]): SetWork[] =>
  entries.map((e) => ({ exercise: e.exercise, sets: workingSets(setsOf(e)).length, day: dayKey(e.performed_at) }));

/** Sets per group and per region, as muscleLoad describes. */
function tallies(work: SetWork[], asOf?: string) {
  const groups = new Map<string, Tally & { own: boolean }>();
  const regions = new Map<Region, Tally>();
  const count = (into: Tally, sets: number, fresh: number, weight: number, day: string) => {
    into.sets += sets * weight;
    into.weighted += sets * fresh * weight;
    if (day > into.last) into.last = day;
  };
  for (const { exercise, sets, day } of work) {
    const fresh = asOf ? freshness(daysBetween(day, asOf)) : 1;
    const w = exerciseWeights(exercise);
    for (const [group, weight] of w.groups) {
      const into = groups.get(group) ?? { ...tally(), own: false };
      count(into, sets, fresh, weight, day);
      if (!w.viaFullBody) into.own = true;
      groups.set(group, into);
    }
    for (const [region, weight] of w.regions) {
      const into = regions.get(region) ?? tally();
      count(into, sets, fresh, weight, day);
      regions.set(region, into);
    }
  }
  return { groups, regions };
}

/**
 * Load per main muscle group from exactly the entries given: one day, or 7 days
 * (acuteWindow). Each set counts toward the muscles its exercise works: fully for primary, half
 * for secondary (lib/muscles.ts, which also covers exercises without muscles). A group gets its
 * most-worked muscle's share, so a squat is one set of legs. Shaded relative to the most-loaded
 * group.
 *
 * With `asOf` (the week view: today, or a past week's Sunday), each set is weighted by
 * freshness(days before asOf), the EWMA decay above, so recent work counts more. A day is a
 * single day, so it passes no `asOf`.
 */
export function muscleLoad(entries: SummaryEntry[], asOf?: string): GroupLoad[] {
  return loadOf(workOf(entries), asOf);
}

/** muscleLoad, from sets already added up per exercise. */
export function loadOf(work: SetWork[], asOf?: string): GroupLoad[] {
  const { groups, regions } = tallies(work, asOf);
  const rows = MAIN_GROUPS.map((group) => {
    const g = groups.get(group);
    const muscles = REGIONS.filter((r) => GROUP_OF[r] === group && regions.get(r)?.sets)
      .map((region) => ({ region, label: REGION_LABELS[region], sets: regions.get(region)!.sets }))
      .sort((a, b) => b.sets - a.sets);
    return {
      group,
      sets: g?.sets ?? 0,
      weighted: g?.weighted ?? 0,
      viaFullBody: !!g?.sets && !g.own,
      lastDay: g?.last || null,
      muscles,
    };
  });
  const max = Math.max(0, ...rows.map((r) => r.weighted));
  return rows.map((r) => ({ ...r, intensity: max ? r.weighted / max : 0 }));
}

/** The body map's shading: each region's (freshness-weighted) sets against the most-loaded
 *  region's, 0 to 1, counted as muscleLoad counts them. */
export function regionHeat(entries: SummaryEntry[], asOf?: string): Record<Region, number> {
  return heatOf(workOf(entries), asOf);
}

/** regionHeat, from sets already added up per exercise. */
export function heatOf(work: SetWork[], asOf?: string): Record<Region, number> {
  const { regions } = tallies(work, asOf);
  const max = Math.max(0, ...[...regions.values()].map((r) => r.weighted));
  return Object.fromEntries(REGIONS.map((r) => [r, max ? (regions.get(r)?.weighted ?? 0) / max : 0])) as Record<
    Region,
    number
  >;
}

/** "6 sets", "1 set", "1.5 sets" (half sets come from secondary muscles and full-body work), or
 *  "Not trained". */
export function loadLabel(sets: number): string {
  if (sets <= 0) return "Not trained";
  return `${setCount(sets)} ${sets === 1 ? "set" : "sets"}`;
}

/** 6 → "6", 2.5 → "2.5". */
export const setCount = (sets: number) => (Number.isInteger(sets) ? String(sets) : sets.toFixed(1));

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
 * muscleLoad does, primary and secondary muscles included). `entries` should cover TREND_HISTORY_DAYS up to `asOf`.
 *
 * The plain ratio swings with the day of the week: legs once a week, never changing, reads 1.64
 * on leg day and 0.45 six days later. So both sides are averaged over the last 7 days, which makes
 * any routine that repeats weekly read exactly 1 (Grant, 2026-12-10). For the same reason, today
 * only counts for a group once it's been trained today: the day isn't over.
 */
export function groupTrends(entries: SummaryEntry[], asOf: string, now = today()): GroupTrends {
  const counted = entries
    .map((e) => ({ day: dayKey(e.performed_at), groups: exerciseWeights(e.exercise).groups, sets: workingSets(setsOf(e)).length }))
    .filter((e) => e.sets && e.day <= asOf && e.groups.size);
  const first = counted.reduce((min, e) => (e.day < min ? e.day : min), asOf);
  const lastIndex = daysBetween(first, asOf);
  if (lastIndex < CHRONIC_DAYS) return { ready: false, ratios: {} };

  const ratios: GroupTrends["ratios"] = {};
  for (const group of MAIN_GROUPS) {
    const work = counted
      .filter((e) => e.groups.has(group))
      .map((e) => ({ at: daysBetween(first, e.day), sets: e.sets * e.groups.get(group)! }));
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
