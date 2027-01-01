// The week, month or year a chart and its history cover (Body stats). Days are local
// YYYY-MM-DD strings throughout, so daylight saving never moves a measurement to another day.
import { dayKey, shiftDay, today } from "./lifting";
import { formatWeek, weekStart } from "./summary";

export type PeriodView = "week" | "month" | "year";

export const PERIOD_VIEWS: { value: PeriodView; label: string }[] = [
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
  { value: "year", label: "Year" },
];

export interface Period {
  view: PeriodView;
  /** First and last day, both included. */
  start: string;
  end: string;
}

const parts = (day: string) => day.split("-").map(Number) as [number, number, number];
const key = (y: number, m: number, d: number) => dayKey(new Date(y, m, d, 12).toISOString());

/** A month's (YYYY-MM) last day. */
export function lastDayOf(month: string): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return key(y, m, 0);
}

/** The week (Monday to Sunday), month or year a day falls in. */
export function periodOf(view: PeriodView, day: string): Period {
  const [y, m] = parts(day);
  if (view === "week") {
    const start = weekStart(day);
    return { view, start, end: shiftDay(start, 6) };
  }
  if (view === "month") return { view, start: key(y, m - 1, 1), end: key(y, m, 0) };
  return { view, start: key(y, 0, 1), end: key(y, 11, 31) };
}

export function inPeriod(period: Period, day: string): boolean {
  return day >= period.start && day <= period.end;
}

/** The day to show after stepping one period back or forward: the new period's last day, or
 *  today in the current one. The last day (not the first) keeps a change of view close by:
 *  from November, Week opens the end of November. Never past today. */
export function stepPeriod(period: Period, by: -1 | 1, now = today()): string {
  const next = periodOf(period.view, shiftDay(by < 0 ? period.start : period.end, by));
  return next.end < now ? next.end : now;
}

/** "Dec 21 – 27", "December 2026" or "2026". A week in another year than `now` says which. */
export function formatPeriod({ view, start, end }: Period, now = today()): string {
  if (view === "year") return start.slice(0, 4);
  if (view === "month") {
    return new Date(`${start}T12:00:00`).toLocaleDateString(undefined, { month: "long", year: "numeric" });
  }
  const year = end.slice(0, 4);
  return year === now.slice(0, 4) ? formatWeek(start) : `${formatWeek(start)}, ${year}`;
}

/** Whole days from one day to another; UTC, so a 23-hour day still counts as one. */
function daysBetween(from: string, to: string): number {
  const utc = (day: string) => {
    const [y, m, d] = parts(day);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((utc(to) - utc(from)) / 86_400_000);
}

export interface DayValue {
  day: string;
  value: number;
}

export interface PlotPoint extends DayValue {
  /** Days from the period's start, or in a year, months. */
  x: number;
}

/** A period's points, placed by date so gaps look like gaps. A week or month has a point per
 *  day; a year has each month's average (its `day` is the 1st). */
export function plotPoints(series: DayValue[], period: Period): PlotPoint[] {
  const inside = series.filter((p) => inPeriod(period, p.day));
  if (period.view !== "year") return inside.map((p) => ({ ...p, x: daysBetween(period.start, p.day) }));
  return groupByMonth(inside, (p) => p.day).map(({ month, items }) => ({
    day: `${month}-01`,
    value: items.reduce((sum, p) => sum + p.value, 0) / items.length,
    x: Number(month.slice(5)) - 1,
  }));
}

/** The axis: its last position, and the labelled ones (every day of a week, each 7th of a
 *  month, every month of a year). */
export function periodAxis(period: Period): { last: number; ticks: { x: number; label: string }[] } {
  const name = (day: string, options: Intl.DateTimeFormatOptions) =>
    new Date(`${day}T12:00:00`).toLocaleDateString(undefined, options);
  if (period.view === "year") {
    const year = period.start.slice(0, 4);
    const ticks = Array.from({ length: 12 }, (_, x) => ({
      x,
      label: name(`${year}-${String(x + 1).padStart(2, "0")}-01`, { month: "narrow" }),
    }));
    return { last: 11, ticks };
  }
  const last = daysBetween(period.start, period.end);
  const ticks = [];
  for (let x = 0; x <= last; x += period.view === "week" ? 1 : 7) {
    const day = shiftDay(period.start, x);
    ticks.push({
      x,
      label: name(day, period.view === "week" ? { weekday: "short" } : { month: "short", day: "numeric" }),
    });
  }
  return { last, ticks };
}

/** Items under their month (YYYY-MM), keeping the order they came in. */
export function groupByMonth<T>(items: T[], dayOf: (item: T) => string): { month: string; items: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const month = dayOf(item).slice(0, 7);
    groups.set(month, [...(groups.get(month) ?? []), item]);
  }
  return [...groups].map(([month, list]) => ({ month, items: list }));
}
