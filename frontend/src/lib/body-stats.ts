// Body stats: weight, body fat % and height over time (the Body screen, /body).
//
// Health data, so opt-in: nothing is stored until the person agrees to the consent wording
// (BodyStatsConsent.vue), and turning body stats off in Settings deletes every measurement.
// Measurements keep the unit they were entered in, like log entries; the screen shows them in
// the person's unit: their weight unit, and for height inches (shown as feet and inches) with
// lb or centimetres with kg.
import { convert, dayKey, type Unit } from "./lifting";
import type { User } from "./session";

/** The consent wording's version. Must match BODY_STATS_CONSENT_VERSION in
 *  backend/app/schemas.py; bump both when the wording changes in a way people should agree to
 *  again (anyone who agreed to an older one sees the consent screen once more). */
export const CONSENT_VERSION = 1;

export type BodyStatKind = "weight" | "body_fat" | "height";
export type BodyStatUnit = Unit | "%" | "in" | "cm";

export interface BodyStat {
  id: number;
  kind: BodyStatKind;
  value: number;
  unit: BodyStatUnit;
  measured_at: string;
}

export const KINDS: { value: BodyStatKind; label: string }[] = [
  { value: "weight", label: "Weight" },
  { value: "body_fat", label: "Body fat" },
  { value: "height", label: "Height" },
];

export function kindLabel(kind: BodyStatKind): string {
  return KINDS.find((k) => k.value === kind)!.label;
}

/** Body stats are on, with consent to the current wording. */
export function bodyStatsOn(user: User | null | undefined): boolean {
  return Boolean(user?.body_stats_consent_at) && (user?.body_stats_consent_version ?? 0) >= CONSENT_VERSION;
}

/** Turned on once, but the wording has changed since: ask again before showing anything. */
export function needsNewConsent(user: User | null | undefined): boolean {
  return Boolean(user?.body_stats_consent_at) && !bodyStatsOn(user);
}

/** The unit a kind is entered and shown in, for someone whose weight unit is `unit`. */
export function unitFor(kind: BodyStatKind, unit: Unit): BodyStatUnit {
  if (kind === "weight") return unit;
  if (kind === "body_fat") return "%";
  return unit === "kg" ? "cm" : "in";
}

// A plausible adult range per kind and unit; the same as BODY_STAT_RANGES in the API.
export const RANGES: Record<string, [number, number]> = {
  "weight lb": [40, 1000],
  "weight kg": [18, 455],
  "body_fat %": [2, 70],
  "height in": [36, 96],
  "height cm": [90, 245],
};

/** An error to show for a value, or "" if it's fine. */
export function checkValue(kind: BodyStatKind, value: number, unit: BodyStatUnit): string {
  const range = RANGES[`${kind} ${unit}`];
  if (!range) return `${kindLabel(kind)} can't be in ${unit}.`;
  if (!Number.isFinite(value)) return `Enter your ${kindLabel(kind).toLowerCase()}.`;
  const [low, high] = range;
  if (value < low || value > high) return `${kindLabel(kind)} should be between ${low} and ${high} ${unit}.`;
  return "";
}

const CM_PER_IN = 2.54;

/** A value in another unit of the same kind (lb/kg or in/cm; % stays %). */
export function convertStat(value: number, from: BodyStatUnit, to: BodyStatUnit): number {
  if (from === to) return value;
  if ((from === "lb" || from === "kg") && (to === "lb" || to === "kg")) return convert(value, from, to);
  if (from === "in" && to === "cm") return value * CM_PER_IN;
  if (from === "cm" && to === "in") return value / CM_PER_IN;
  throw new Error(`can't convert ${from} to ${to}`);
}

/** Inches as feet and inches, to the nearest half inch: 70.5 → [5, 10.5]. */
export function feetAndInches(inches: number): [number, number] {
  const halves = Math.round(inches * 2);
  return [Math.floor(halves / 24), (halves % 24) / 2];
}

function plain(value: number): string {
  return (Math.round(value * 10) / 10).toLocaleString(undefined, { maximumFractionDigits: 1 });
}

/** How a value reads on screen: "181.4 lb", "18.5%", "5 ft 10 in", "178 cm". */
export function formatStat(value: number, unit: BodyStatUnit): string {
  if (unit === "in") {
    const [ft, inches] = feetAndInches(value);
    return `${ft} ft ${inches} in`;
  }
  return unit === "%" ? `${plain(value)}%` : `${plain(value)} ${unit}`;
}

/** A measurement of one kind in the display unit. */
export function inUnit(stat: BodyStat, to: BodyStatUnit): number {
  return convertStat(stat.value, stat.unit, to);
}

/** One kind's measurements, oldest first. */
export function ofKind(stats: BodyStat[], kind: BodyStatKind): BodyStat[] {
  return stats
    .filter((s) => s.kind === kind)
    .sort((a, b) => a.measured_at.localeCompare(b.measured_at) || a.id - b.id);
}

export interface StatPoint {
  day: string;
  value: number;
}

/** One point per local day, oldest first: the day's last measurement, in `to`. Not rounded, so
 *  averages and BMI are worked out from what was entered. */
export function statSeries(stats: BodyStat[], kind: BodyStatKind, to: BodyStatUnit): StatPoint[] {
  const byDay = new Map<string, number>();
  for (const s of ofKind(stats, kind)) byDay.set(dayKey(s.measured_at), inUnit(s, to));
  return [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, value]) => ({ day, value }));
}

/** Body mass index (kg / m²) for every day with a weigh-in, using the latest height on or before
 *  that day (the first height for earlier ones). Worked out here on the phone, never stored or
 *  sent. Empty until there's a height and a weight. The number only: no "overweight" or other
 *  labels, since muscle pushes it up (Grant, 2026-12-28). */
export function bmiSeries(stats: BodyStat[]): StatPoint[] {
  const heights = statSeries(stats, "height", "cm");
  if (!heights.length) return [];
  return statSeries(stats, "weight", "kg").map(({ day, value }) => {
    const height = heights.findLast((h) => h.day <= day) ?? heights[0]!;
    return { day, value: value / (height.value / 100) ** 2 };
  });
}

/** "25.8": BMI has no unit people would know. */
export function formatBmi(value: number): string {
  return value.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

/** The change from the first to the last of a list in date order; null with fewer than two. */
export function changeOver(values: number[]): number | null {
  return values.length > 1 ? values.at(-1)! - values[0]! : null;
}

/** "+1.2 lb", "−0.5%", "No change"; BMI has no unit ("+0.3"). */
export function formatChange(change: number, unit: BodyStatUnit | ""): string {
  const rounded = Math.round(change * 10) / 10;
  if (rounded === 0) return "No change";
  const sign = rounded > 0 ? "+" : "−";
  return `${sign}${plain(Math.abs(rounded))}${unit === "%" || !unit ? unit : ` ${unit}`}`;
}
