// Pure lifting math, kept out of components so it can be unit tested.

export type Unit = "lb" | "kg";

/** A set's type; none (null or missing) is an ordinary working set. */
export type SetKind = "warmup" | "drop" | "failure";

export const SET_KINDS: { value: SetKind | null; label: string; short: string }[] = [
  { value: null, label: "Working", short: "" },
  { value: "warmup", label: "Warm-up", short: "W" },
  { value: "drop", label: "Drop set", short: "D" },
  { value: "failure", label: "To failure", short: "F" },
];

/**
 * What an exercise's sets count (exercise.measure): reps, time (a hold, Plank: seconds per set)
 * or distance (a carry, Farmer's Carry: meters with kg, yards with lb). Cardio is "time" too,
 * but logs one total time with no sets (duration_seconds); see CARDIO.
 */
export type Measure = "reps" | "time" | "distance";

/** The set field each measure fills. */
export const AMOUNT_FIELD = { reps: "reps", time: "seconds", distance: "distance" } as const;
export type AmountField = (typeof AMOUNT_FIELD)[Measure];

export interface SetValues {
  weight: number;
  /** Exactly one of reps, seconds (a hold) or distance (a carry), whichever the exercise measures. */
  reps?: number | null;
  seconds?: number | null;
  distance?: number | null;
  /** Warm-ups don't count toward records, est. 1RM, volume or set counts. */
  kind?: SetKind | null;
  /** Reps-in-reserve RPE, 1–10 in half steps: 10 = no reps left, 8 = two left. */
  rpe?: number | null;
  note?: string | null;
}

/** RPE choices offered in the editor, hardest first: RPE 10 (nothing left) to 6 (four or more left). */
export const RPE_CHOICES = [10, 9.5, 9, 8.5, 8, 7.5, 7, 6.5, 6];

/** "RPE 8 · 2 in reserve"; RPE 6 and below read "4+ in reserve". */
export function formatRpe(rpe: number): string {
  const left = 10 - rpe;
  const reserve = rpe <= 6 ? "4+" : num(left);
  return `RPE ${num(rpe)} · ${reserve} in reserve`;
}

/** Sets that count: everything but warm-ups. */
export function workingSets(sets: SetValues[]): SetValues[] {
  return sets.filter((s) => s.kind !== "warmup");
}

/** Only weight and amount, for a set copied from last time (its type, RPE and note were that day's). */
export function plainSet(s: SetValues): SetValues {
  const m = setMeasure(s);
  return { weight: s.weight, [AMOUNT_FIELD[m]]: amountOf(s) };
}

/** What a set (or a quick entry) counts, from the field it fills: reps unless seconds or distance. */
export function setMeasure(s: { seconds?: number | null; distance?: number | null }): Measure {
  if (s.seconds != null) return "time";
  if (s.distance != null) return "distance";
  return "reps";
}

/** A set's reps, seconds or distance, whichever it has. */
export function amountOf(s: { reps?: number | null; seconds?: number | null; distance?: number | null }): number {
  return s.reps ?? s.seconds ?? s.distance ?? 0;
}

/** A set of `measure` with this weight and amount. */
export function makeSet(weight: number, measure: Measure, amount: number): SetValues {
  return { weight, [AMOUNT_FIELD[measure]]: amount };
}

/** What an exercise's sets count; reps for an exercise from before measures existed. */
export function measureOf(exercise: { measure?: Measure | null } | null | undefined): Measure {
  return exercise?.measure ?? "reps";
}

/** Carries are logged in meters alongside kg and in yards alongside lb. */
export type DistanceUnit = "m" | "yd";
export const distanceUnit = (unit: Unit): DistanceUnit => (unit === "kg" ? "m" : "yd");
const M_PER_YD = 0.9144;

/** A distance logged with `from` weights, in the distance unit that goes with `to`. */
export function convertDistance(distance: number, from: Unit, to: Unit): number {
  if (from === to) return distance;
  return from === "kg" ? distance / M_PER_YD : distance * M_PER_YD;
}

/** "40 m", "45 yd". */
export function formatDistance(distance: number, unit: Unit): string {
  return `${num(distance)} ${distanceUnit(unit)}`;
}

/** How far cardio went: kilometers alongside kg and miles alongside lb. */
export type CardioDistanceUnit = "km" | "mi";
export const cardioDistanceUnit = (unit: Unit): CardioDistanceUnit => (unit === "kg" ? "km" : "mi");
const KM_PER_MI = 1.609344;
export const MAX_CARDIO_DISTANCE = 1000;

export function convertCardioDistance(distance: number, from: Unit, to: Unit): number {
  if (from === to) return distance;
  return from === "kg" ? distance / KM_PER_MI : distance * KM_PER_MI;
}

/** "5 km", "3.11 mi". */
export function formatCardioDistance(distance: number, unit: Unit): string {
  return `${num(distance)} ${cardioDistanceUnit(unit)}`;
}

/** Minutes and seconds the way paces are written: 300 is "5:00". */
export function formatClock(seconds: number): string {
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Seconds per km or mile as a pace: "5:00 /km". */
export function formatPace(secondsPer: number, unit: Unit): string {
  return `${formatClock(secondsPer)} /${cardioDistanceUnit(unit)}`;
}

/** A set's amount for display: "8" reps (bare), "45 s", "40 m". */
export function formatAmount(s: SetValues, unit: Unit): string {
  if (s.seconds != null) return formatDuration(s.seconds);
  if (s.distance != null) return formatDistance(s.distance, unit);
  return String(s.reps ?? 0);
}

/** The per-set amount's label: "Reps", "Seconds" or "Distance (m)". */
export function amountLabel(measure: Measure, unit: Unit): string {
  if (measure === "time") return "Seconds";
  if (measure === "distance") return `Distance (${distanceUnit(unit)})`;
  return "Reps";
}

/** The stepper/editor limits for an amount (what the API accepts). */
export const AMOUNT_LIMITS: Record<Measure, { min: number; max: number; step: number; whole: boolean }> = {
  reps: { min: 1, max: 1000, step: 1, whole: true },
  time: { min: 1, max: 86_400, step: 5, whole: true },
  distance: { min: 0.01, max: 10_000, step: 5, whole: false },
};

/** A new form's amount when there's nothing to copy: 8 reps, a 30 s hold, a 20 m/yd carry. */
export const DEFAULT_AMOUNT: Record<Measure, number> = { reps: 8, time: 30, distance: 20 };

export interface LogEntry {
  id: number;
  exercise_id: number;
  /** For a per-set entry: the heaviest set's weight and reps, and the number of sets. */
  weight: number | null;
  unit: Unit;
  reps: number | null;
  /** Instead of reps: a hold's seconds or a carry's distance (per set; the top set's for per set). */
  seconds?: number | null;
  distance?: number | null;
  sets: number | null;
  /** Cardio only: how long, in seconds (1 s to 24 h). Weight, reps and sets are then null. */
  duration_seconds?: number | null;
  /** Cardio only, optional: how far in total, in km (unit kg) or miles (unit lb). */
  cardio_distance?: number | null;
  /** Empty for a quick entry (every set the same weight and reps). */
  set_details: SetValues[];
  performed_at: string;
  /** The workout it's grouped into, if any. */
  workout_id?: number | null;
  /** The superset of that workout it's for: each round adds a set to it (lib/superset.ts). */
  superset?: number | null;
  /** Not from the API: attached by withLoad (lib/body-weight.ts) for bodyweight and assisted exercises. */
  load?: BodyLoad | null;
}

export type Metric = "top" | "e1rm" | "volume" | "minutes" | "hold" | "distance" | "cardioDistance" | "pace";

export const METRICS: { value: Metric; label: string; hint: string }[] = [
  { value: "top", label: "Top weight", hint: "Heaviest weight logged that day" },
  { value: "e1rm", label: "Est. 1RM", hint: "Estimated one-rep max (Epley formula)" },
  { value: "volume", label: "Volume", hint: "Weight × reps of every set, summed for the day" },
];

/** Cardio exercises chart time; distance and pace too once an entry has a distance. */
export const CARDIO_METRICS: { value: Metric; label: string; hint: string }[] = [
  { value: "minutes", label: "Time", hint: "Minutes logged that day" },
  { value: "cardioDistance", label: "Distance", hint: "Distance covered that day" },
  { value: "pace", label: "Pace", hint: "Fastest pace that day" },
];

/** Holds chart their longest hold, then the weight; carries the weight, then the distance. */
export const HOLD_METRICS: { value: Metric; label: string; hint: string }[] = [
  { value: "hold", label: "Longest hold", hint: "Longest set that day, in seconds" },
  { value: "top", label: "Top weight", hint: "Heaviest weight held that day" },
];
export const CARRY_METRICS: { value: Metric; label: string; hint: string }[] = [
  { value: "top", label: "Top weight", hint: "Heaviest weight carried that day" },
  { value: "distance", label: "Longest carry", hint: "Longest set that day" },
];

/** The muscle group whose exercises log a time instead of weight × reps × sets. */
export const CARDIO = "Cardio";

/** A cardio entry: a time, no weight, reps or sets. */
export function isCardio(entry: { duration_seconds?: number | null }): boolean {
  return entry.duration_seconds != null;
}

/** "45 s", "30 min", "12 min 30 s", "1 h 5 min", "1 h 5 min 30 s". */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} s`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = s % 60;
  return [h && `${h} h`, m && `${m} min`, rest && `${rest} s`].filter(Boolean).join(" ");
}

const LB_PER_KG = 2.2046226218;

export function convert(weight: number, from: Unit, to: Unit): number {
  if (from === to) return weight;
  return from === "kg" ? weight * LB_PER_KG : weight / LB_PER_KG;
}

/** Epley: weight × (1 + reps / 30). A single rep is the weight itself. */
export function estimatedOneRepMax(weight: number, reps: number): number {
  return reps <= 1 ? weight : weight * (1 + reps / 30);
}

/**
 * A quick entry or a lift on the form; set_details, when present, wins over weight/reps/sets.
 * A cardio entry (null weight, reps and sets; a duration) has no sets at all.
 */
export interface LiftValues {
  weight: number | null;
  unit: Unit;
  reps: number | null;
  sets: number | null;
  /** Instead of reps, for a hold or a carry. */
  seconds?: number | null;
  distance?: number | null;
  set_details?: SetValues[];
  duration_seconds?: number | null;
  cardio_distance?: number | null;
  /** A bodyweight or assisted exercise: how body weight adds to the load (see lib/body-weight.ts). */
  load?: BodyLoad | null;
}

/**
 * How body weight counts for a bodyweight or assisted exercise (exercise.body_weight_pct and
 * exercise.assisted, from the catalog). A set's load is the body weight share plus the logged
 * weight (a dip belt), or for an assisted machine the share minus the logged weight (the assist).
 */
export interface BodyLoad {
  /** Share of body weight one rep moves, 1–100 (Pull-Up 100, Push-Up 64). */
  pct: number;
  assisted: boolean;
  /** The lifter's body weight, in kg, when the lift was done; null when there's no weigh-in. */
  bodyKg: number | null;
}

/** The fields of an exercise that say how body weight counts. */
export interface LoadFields {
  body_weight_pct?: number | null;
  assisted?: boolean;
}

/** The load rule for an exercise and body weight, or null for an ordinary weighted exercise. */
export function bodyLoad(exercise: LoadFields | null | undefined, bodyKg: number | null): BodyLoad | null {
  if (!exercise?.body_weight_pct) return null;
  return { pct: exercise.body_weight_pct, assisted: Boolean(exercise.assisted), bodyKg };
}

/**
 * A set's load in kg. Without a weigh-in, a bodyweight exercise counts only the added weight (as
 * before body stats), and an assisted one counts nothing: its sets add no volume.
 */
function loadKg(weightKg: number, load: BodyLoad): number {
  if (load.bodyKg === null) return load.assisted ? 0 : weightKg;
  const body = (load.bodyKg * load.pct) / 100;
  return Math.max(0, load.assisted ? body - weightKg : body + weightKg);
}

/** The weight field's label: the assist on assisted machines, added weight on bodyweight ones
 * (a bodyweight hold, like a weighted plank, too). */
export function weightLabel(
  unit: Unit,
  exercise?: (LoadFields & { measure?: Measure | null; equipment?: string }) | null,
): string {
  if (!exercise?.body_weight_pct) {
    return exercise?.equipment === "Bodyweight" && measureOf(exercise) !== "reps"
      ? `Added weight (${unit})`
      : `Weight (${unit})`;
  }
  return exercise.assisted ? `Assist (${unit})` : `Added weight (${unit})`;
}

/** Every set of a lift, in its own unit (a quick entry's sets are all the same). None for cardio. */
export function setsOf(lift: LiftValues): SetValues[] {
  if (lift.set_details?.length) return lift.set_details;
  const { weight, sets } = lift;
  const measure = setMeasure(lift);
  const amount = lift[AMOUNT_FIELD[measure]];
  if (weight === null || sets === null || amount == null) return [];
  return Array.from({ length: sets }, () => makeSet(weight, measure, amount));
}

/** The quick fields of a lift: weight, sets and the one amount its sets count. */
export type QuickValues = { weight: number; sets: number } & Partial<Record<AmountField, number>>;

/** A quick summary of per-set detail, as the API stores it: the heaviest working set (a warm-up
 * only if every set is one) and how many sets, warm-ups included. Of equally heavy sets, the
 * first for reps, the longest hold or carry otherwise. Used when switching the form from per set
 * to quick. */
export function summarizeSets(sets: SetValues[]): QuickValues {
  const working = workingSets(sets).length ? workingSets(sets) : sets;
  const measure = setMeasure(working[0]!);
  const better = (s: SetValues, best: SetValues) =>
    s.weight > best.weight || (measure !== "reps" && s.weight === best.weight && amountOf(s) > amountOf(best));
  const top = working.reduce((best, s) => (better(s, best) ? s : best), working[0]!);
  return { weight: top.weight, [AMOUNT_FIELD[measure]]: amountOf(top), sets: sets.length };
}

/** True when an amount is one the API accepts for this measure. */
export function validAmount(measure: Measure, value: number | null | undefined): boolean {
  const { min, max, whole } = AMOUNT_LIMITS[measure];
  return (
    value != null &&
    Number.isFinite(value) &&
    value >= min &&
    value <= max &&
    (whole ? Number.isInteger(value) : Math.abs(value * 100 - Math.round(value * 100)) < 1e-6)
  );
}

/** True when every set has a weight of 0–5000 and a valid amount of `measure` (1–1000 whole reps,
 * 1 s to 24 h, or a distance up to 10,000), and nothing else (what the API accepts). */
export function validSets(sets: SetValues[], measure: Measure = "reps"): boolean {
  const others = (Object.keys(AMOUNT_FIELD) as Measure[]).filter((m) => m !== measure);
  return (
    sets.length >= 1 &&
    sets.length <= 100 &&
    sets.every(
      (s) =>
        Number.isFinite(s.weight) &&
        s.weight >= 0 &&
        s.weight <= 5000 &&
        validAmount(measure, s[AMOUNT_FIELD[measure]]) &&
        others.every((m) => s[AMOUNT_FIELD[m]] == null) &&
        (s.rpe == null || (s.rpe >= 1 && s.rpe <= 10 && Number.isInteger(s.rpe * 2))) &&
        (s.note == null || s.note.length <= 200),
    )
  );
}

/**
 * Top weight, best est. 1RM and total volume of a lift's working sets (warm-ups left out),
 * converted to `unit`; and minutes, for a cardio entry (whose weight metrics are all 0). For a bodyweight or assisted exercise (`load`),
 * the weight is the load moved: body weight share plus added weight, or minus the assist.
 * Holds and carries have no reps, so no est. 1RM or volume: their longest set (hold, in seconds;
 * distance, in the distance unit that goes with `unit`) and top weight. Cardio with a distance has
 * that (in km or miles) and its pace, in seconds per km or mile; both are 0 without one.
 */
export function liftMetrics(lift: LiftValues, unit: Unit): Record<Metric, number> {
  let top = 0;
  let e1rm = 0;
  let volume = 0;
  let hold = 0;
  let distance = 0;
  const load = lift.load;
  for (const set of workingSets(setsOf(lift))) {
    const w = load
      ? convert(loadKg(convert(set.weight, lift.unit, "kg"), load), "kg", unit)
      : convert(set.weight, lift.unit, unit);
    top = Math.max(top, w);
    if (set.reps != null) {
      e1rm = Math.max(e1rm, estimatedOneRepMax(w, set.reps));
      volume += w * set.reps;
    }
    if (set.seconds != null) hold = Math.max(hold, set.seconds);
    if (set.distance != null) distance = Math.max(distance, convertDistance(set.distance, lift.unit, unit));
  }
  const seconds = lift.duration_seconds ?? 0;
  const cardioDistance = lift.cardio_distance ? convertCardioDistance(lift.cardio_distance, lift.unit, unit) : 0;
  const pace = cardioDistance ? seconds / cardioDistance : 0;
  return { top, e1rm, volume, minutes: seconds / 60, hold, distance, cardioDistance, pace };
}

export function entryValue(entry: LogEntry, metric: Metric, unit: Unit): number {
  return liftMetrics(entry, unit)[metric];
}

/** Local calendar day, YYYY-MM-DD, so a late-night session doesn't land on "tomorrow" in UTC. */
export function dayKey(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Today as YYYY-MM-DD in local time, for a date input's value and max. */
export function today(now = new Date()): string {
  return dayKey(now.toISOString());
}

/**
 * The moment to store for a date picked in a date input: that local day, at the time of day
 * taken from `timeFrom` (now for a new entry, the entry's own time when moving one).
 */
export function atDay(day: string, timeFrom: Date = new Date()): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const moment = new Date(timeFrom);
  moment.setFullYear(y, m - 1, d);
  return moment.toISOString();
}

/** Local midnight at the start of a day and of the next one, as ISO timestamps. */
export function dayRange(day: string): [string, string] {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return [new Date(y, m - 1, d).toISOString(), new Date(y, m - 1, d + 1).toISOString()];
}

/** The day `n` days after (or before, if negative) a YYYY-MM-DD day. */
export function shiftDay(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return dayKey(new Date(y, m - 1, d + n, 12).toISOString());
}

/** Logged in the last 7 local days, today included: what Recent shows (Grant, 2026-12-28). Rolling, so a
 * Monday still has last week's sessions. */
export const inLastWeek = (iso: string, day = today()): boolean => dayKey(iso) >= shiftDay(day, -6);

export function formatDay(day: string): string {
  return new Date(`${day}T12:00:00`).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

export interface DayPoint {
  day: string;
  value: number;
}

const DAY_TOTALS: Metric[] = ["volume", "minutes", "cardioDistance"];

/** One point per day, oldest first: the best entry (top, e1rm, hold, distance; the lowest pace)
 * or the total (volume, minutes, cardioDistance). Cardio entries without a distance have no
 * point for distance or pace. */
export function dailySeries(entries: LogEntry[], metric: Metric, unit: Unit): DayPoint[] {
  const byDay = new Map<string, number>();
  for (const e of entries) {
    const key = dayKey(e.performed_at);
    const v = entryValue(e, metric, unit);
    if ((metric === "cardioDistance" || metric === "pace") && !v) continue;
    const prev = byDay.get(key);
    if (prev === undefined) byDay.set(key, v);
    else if (DAY_TOTALS.includes(metric)) byDay.set(key, prev + v);
    else byDay.set(key, metric === "pace" ? Math.min(prev, v) : Math.max(prev, v));
  }
  // 3.11 mi, not 3.1; and minutes fine enough to show their seconds.
  const places = metric === "cardioDistance" ? 100 : metric === "minutes" ? 1000 : 10;
  return [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, value]) => ({ day, value: Math.round(value * places) / places }));
}

/** Plate-friendly step for the weight stepper. */
export function weightStep(unit: Unit): number {
  return unit === "kg" ? 2.5 : 5;
}

export function formatWeight(weight: number, unit: Unit): string {
  const rounded = Math.round(weight * 100) / 100;
  return `${rounded.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${unit}`;
}

/** A hold or carry set: "45 s", "25 lb × 45 s", "70 kg × 40 m" (no weight, no "0 lb"). */
function formatTimedSet(s: SetValues, unit: Unit): string {
  const amount = formatAmount(s, unit);
  return s.weight ? `${formatWeight(s.weight, unit)} × ${amount}` : amount;
}

/** "30 min", or with a distance "5 km in 25 min". */
function formatCardio(e: LiftValues): string {
  const time = formatDuration(e.duration_seconds ?? 0);
  return e.cardio_distance ? `${formatCardioDistance(e.cardio_distance, e.unit)} in ${time}` : time;
}

/** Compact form for lists that show several entries on one line: "105 lb × 8 × 3", "60 s × 3",
 * "5 km in 25 min". */
export function formatShort(e: LogEntry): string {
  if (isCardio(e)) return formatCardio(e);
  if (e.set_details.length) return formatSets(e);
  if (setMeasure(e) !== "reps") return `${formatTimedSet(setsOf(e)[0]!, e.unit)} × ${e.sets}`;
  return `${formatWeight(e.weight ?? 0, e.unit)} × ${e.reps} × ${e.sets}`;
}

const num = (n: number) => (Math.round(n * 100) / 100).toLocaleString(undefined, { maximumFractionDigits: 2 });

/** The letter marking a set's type (W, D or F), or "" for a working set. */
export function kindMark(kind: SetKind | null | undefined): string {
  return SET_KINDS.find((k) => k.value === (kind ?? null))?.short ?? "";
}

/** Per-set entries list each set, a warm-up, drop set or set to failure marked with its letter:
 * "W 95×10, 155×6, F 155×5, D 115×8 lb". Holds and carries: "60 s, 25 lb × 45 s". */
function formatSets(e: LiftValues): string {
  const mark = (s: SetValues) => (kindMark(s.kind) ? `${kindMark(s.kind)} ` : "");
  if (setMeasure(setsOf(e)[0] ?? {}) !== "reps") {
    return setsOf(e).map((s) => `${mark(s)}${formatTimedSet(s, e.unit)}`).join(", ");
  }
  const one = (s: SetValues) => `${mark(s)}${num(s.weight)}×${s.reps}`;
  return `${setsOf(e).map(one).join(", ")} ${e.unit}`;
}

/** Each set's RPE and note, for the sets that have one: ["Set 2: RPE 8, felt fast", "Set 3: RPE 9.5"]. */
export function setExtras(e: LiftValues): string[] {
  return (e.set_details ?? []).flatMap((s, i) => {
    const parts = [s.rpe != null ? `RPE ${num(s.rpe)}` : "", s.note?.trim() ?? ""].filter(Boolean);
    return parts.length ? [`Set ${i + 1}: ${parts.join(", ")}`] : [];
  });
}

export function formatEntry(e: LogEntry): string {
  if (isCardio(e)) {
    const { pace } = liftMetrics(e, e.unit);
    return pace ? `${formatCardio(e)} · ${formatPace(pace, e.unit)}` : formatCardio(e);
  }
  const setWord = e.sets === 1 ? "set" : "sets";
  if (e.set_details.length) return `${e.sets} ${setWord}: ${formatSets(e)}`;
  if (setMeasure(e) !== "reps") return `${formatTimedSet(setsOf(e)[0]!, e.unit)} × ${e.sets} ${setWord}`;
  return `${formatWeight(e.weight ?? 0, e.unit)} × ${e.reps} reps × ${e.sets} ${e.sets === 1 ? "set" : "sets"}`;
}

export function relativeDay(iso: string, now = new Date()): string {
  const days = Math.round(
    (new Date(dayKey(now.toISOString())).getTime() - new Date(dayKey(iso)).getTime()) / 86_400_000,
  );
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

// Other names gyms and people use for the same thing, so a search for "outer thigh" finds the
// Hip Abductor. Matched against the exercise name; the words join what search looks through.
// Shorthand typed in place of a name (RDL, OHP) is ABBREVIATIONS in exercise-list.ts instead.
// Every pattern must match a catalog name (exercise-list.test.ts checks), and \b keeps a
// short one from landing inside a longer word (fly is not Swimming (Butterfly)).
export const ALIASES: [RegExp, string][] = [
  // Machines and the words people use for them
  [/abductor/i, "outer thigh outward abduction"],
  [/adductor/i, "inner thigh inward adduction"],
  [/\bfly\b|pec deck/i, "pec deck chest fly"],
  [/^pec deck$/i, "butterfly machine"],
  [/reverse pec deck|rear delt fly|reverse fly/i, "rear delt reverse fly"],
  [/crossover/i, "cable fly"],
  [/leg curl/i, "hamstring curl"],
  [/leg extension/i, "quad extension"],
  [/calf raise/i, "calves"],
  [/pulldown/i, "pull down lat"],
  [/straight-arm pulldown/i, "straight arm pushdown lat prayer"],
  [/seated (cable )?row|seated one-arm cable row/i, "cable row low row"],
  [/t-bar row/i, "landmine row"],
  [/back extension|hyperextension/i, "hyperextension hyper back raise roman chair"],
  [/reverse hyperextension/i, "reverse hyper"],
  [/captain's chair/i, "captains chair vertical knee raise"],
  // Free weights
  [/overhead press|seated barbell military press/i, "military press shoulder press"],
  [/lateral raise/i, "side raise lat raise"],
  [/skull crusher/i, "lying triceps extension"],
  [/lying (barbell |dumbbell |cable )?triceps extension|triceps press to chin/i, "skull crusher"],
  [/overhead (cable )?triceps extension|overhead barbell triceps extension/i, "french press"],
  [/triceps pushdown/i, "pressdown push down"],
  [/hammer curl/i, "neutral grip curl"],
  [/preacher curl/i, "scott curl"],
  [/trap bar/i, "hex bar"],
  [/stiff-legged (barbell |dumbbell )?deadlift/i, "straight leg deadlift"],
  [/kettlebell one-legged deadlift/i, "single leg rdl single leg romanian deadlift"],
  [/hip thrust/i, "glute thrust"],
  [/glute kickback/i, "donkey kick"],
  [/bulgarian split squat/i, "rear foot elevated split squat"],
  [/pistol squat/i, "single leg squat one leg squat"],
  [/natural glute-ham raise|floor glute-ham raise/i, "nordic curl nordic hamstring curl"],
  [/wall sit/i, "wall squat"],
  [/rack pull/i, "block pull"],
  [/cable pull-through/i, "pullthrough"],
  [/svend press/i, "plate press"],
  [/external rotation|internal rotation/i, "rotator cuff"],
  [/farmer's/i, "farmers farmer walk"],
  [/turkish get-up/i, "getup"],
  [/wall ball/i, "wallball"],
  // One side at a time: names say both
  [/one-arm/i, "single arm"],
  [/single-arm/i, "one arm"],
  [/one-leg/i, "single leg"],
  [/single-leg/i, "one leg"],
  // Bodyweight, also spelled as one word
  [/pull-up/i, "pullup"],
  [/chin-up/i, "chinup"],
  [/push-up/i, "pushup press up pressup"],
  [/muscle-up/i, "muscleup"],
  [/sit-up/i, "situp"],
  [/step-up/i, "stepup"],
  [/^dip$/i, "parallel bar chest dip"],
  [/inverted row/i, "australian pull up body row"],
  [/dead bug/i, "deadbug"],
  [/ab roller|rollout/i, "ab wheel roll out"],
  [/woodchopper/i, "wood chop woodchop"],
  [/pallof press/i, "anti rotation press"],
  [/band pull apart/i, "pullapart"],
  // Cardio
  [/ski erg/i, "skierg ski ergometer"],
  [/rowing machine/i, "rower erg ergometer"],
  [/air bike/i, "assault bike echo bike fan bike"],
  [/stationary bike/i, "exercise bike spin bike indoor cycling"],
  [/stair climber/i, "stairmaster stair stepper stairs"],
  [/elliptical/i, "cross trainer"],
  [/treadmill/i, "run walk"],
  [/jump rope/i, "jumprope skipping rope"],
  [/prowler/i, "sled push"],
  [/swimming \(freestyle\)/i, "front crawl"],
];

/** Every search word must appear in the exercise's name, equipment or muscle group. */
export function matches(
  query: string,
  ex: { name: string; equipment: string; muscle_group: string },
): boolean {
  const aliases = ALIASES.filter(([re]) => re.test(ex.name)).map(([, words]) => words);
  const hay = `${ex.name} ${ex.equipment} ${ex.muscle_group} ${aliases.join(" ")}`
    .toLowerCase()
    .replace(/-/g, " ");
  return query
    .toLowerCase()
    .replace(/-/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => hay.includes(word));
}

// ---------------------------------------------------------------------------------------------
// Personal records and "beat last time"
// ---------------------------------------------------------------------------------------------

export type PRKind = "weight" | "e1rm" | "volume" | "time" | "hold" | "distance" | "farthest" | "pace";

export const PR_LABELS: Record<PRKind, string> = {
  weight: "Heaviest weight",
  e1rm: "Best est. 1RM",
  volume: "Most volume",
  time: "Longest time",
  hold: "Longest hold",
  distance: "Longest carry",
  farthest: "Longest distance",
  pace: "Fastest pace",
};

/** A record's name; for bodyweight and assisted exercises "weight" is what's logged. */
export function prLabel(kind: PRKind, exercise?: LoadFields | null): string {
  if (kind === "weight" && exercise?.body_weight_pct) {
    return exercise.assisted ? "Least assist" : "Heaviest added weight";
  }
  return PR_LABELS[kind];
}

// Entries can be in different units, so records are compared in kg. Anything closer than this
// counts as a tie, and a tie isn't a new record.
const EPSILON_KG = 0.01;
// Cardio distances have two decimals, so 5 km copied into miles (3.11) comes back up to 8 m off.
// Less than that is the same distance, and under half a second per km the same pace; the
// smallest step that can be typed (0.01 km) still counts.
const EPSILON_M = 9;
const EPSILON_PACE = 0.5;
const epsilon = (kind: PRKind) =>
  kind === "farthest" ? EPSILON_M : kind === "pace" ? EPSILON_PACE : EPSILON_KG;

/**
 * A lift's record values in kg. For bodyweight and assisted exercises, records compare what the
 * lifter controls: "weight" is the added weight, or the assist negated (less assist is more), and
 * est. 1RM and volume are worked out at one body weight, `refKg`, for every entry compared, so a
 * weigh-in never makes an old set look better or worse.
 */
function inKg(lift: LiftValues, refKg: number | null): Record<PRKind, number> {
  const load = lift.load;
  const m = liftMetrics(load ? { ...lift, load: { ...load, bodyKg: refKg } } : lift, "kg");
  let weight = m.top;
  if (load) {
    const logged = workingSets(setsOf(lift)).map((s) => convert(s.weight, lift.unit, "kg"));
    if (logged.length) weight = load.assisted ? -Math.min(...logged) : Math.max(...logged);
  }
  // Distances compare in meters (the kg unit's distance). Pace is negated seconds per km, so
  // faster is more. No distance is -Infinity: nothing to beat, and never a record.
  return {
    weight,
    e1rm: m.e1rm,
    volume: m.volume,
    time: lift.duration_seconds ?? 0,
    hold: m.hold,
    distance: m.distance,
    farthest: m.cardioDistance ? m.cardioDistance * 1000 : -Infinity,
    pace: m.pace ? -m.pace : -Infinity,
  };
}

/** The body weight records are compared at: the first weigh-in found (pass newest first). */
function referenceKg(lifts: LiftValues[]): number | null {
  for (const lift of lifts) if (lift.load?.bodyKg != null) return lift.load.bodyKg;
  return null;
}

const LIFT_KINDS: PRKind[] = ["weight", "e1rm", "volume"];
const CARDIO_KINDS: PRKind[] = ["time", "farthest", "pace"];
const ALL_KINDS: PRKind[] = [...LIFT_KINDS, ...CARDIO_KINDS, "hold", "distance"];
/** The records an entry can set: weights for a lift, a longer time or distance or a faster pace
 * for cardio, a longer hold or a heavier one, and a heavier or longer carry. */
function kindsOf(lift: LiftValues): PRKind[] {
  if (isCardio(lift)) return CARDIO_KINDS;
  const measure = setMeasure(setsOf(lift)[0] ?? lift);
  if (measure === "time") return ["hold", "weight"];
  if (measure === "distance") return ["weight", "distance"];
  return LIFT_KINDS;
}

/** Whether a value is a record over the best so far (-Infinity: there's been none to beat). */
const beats = (kind: PRKind, value: number, best: number) =>
  best !== -Infinity && value > best + epsilon(kind);

function chronological(entries: LogEntry[]): LogEntry[] {
  return [...entries].sort((a, b) => a.performed_at.localeCompare(b.performed_at) || a.id - b.id);
}

/**
 * Which entries set a record when they were logged: each one is compared with every entry
 * before it in time. The very first entry is the baseline, not a record; so is the first cardio
 * entry with a distance, for distance and pace.
 */
export function personalRecords(entries: LogEntry[]): Map<number, PRKind[]> {
  const records = new Map<number, PRKind[]>();
  let best: Record<PRKind, number> | null = null;
  const sorted = chronological(entries);
  const ref = referenceKg([...sorted].reverse());
  for (const entry of sorted) {
    const m = inKg(entry, ref);
    if (best === null) {
      best = m;
      continue;
    }
    const current = best;
    const beaten = kindsOf(entry).filter((k) => beats(k, m[k], current[k]));
    if (beaten.length) records.set(entry.id, beaten);
    for (const k of ALL_KINDS) current[k] = Math.max(current[k], m[k]);
  }
  return records;
}

/** The records a lift would set if it were logged now (none when there's no history yet). */
export function wouldSetRecords(lift: LiftValues, entries: LogEntry[]): PRKind[] {
  if (!entries.length) return [];
  const ref = referenceKg([lift, ...chronological(entries).reverse()]);
  const m = inKg(lift, ref);
  const history = entries.map((e) => inKg(e, ref));
  return kindsOf(lift).filter((k) => beats(k, m[k], Math.max(...history.map((h) => h[k]))));
}

/** The latest entry before a moment ("last time" when backfilling a past day). */
export function entryBefore(entries: LogEntry[], iso: string): LogEntry | undefined {
  const before = chronological(entries).filter((e) => e.performed_at < iso);
  return before.at(-1);
}

export interface Comparison {
  status: "beat" | "match" | "below";
  /**
   * "quick" when both are quick entries: weight and reps per set. "sets" when either is per
   * set: the top set's weight and the total reps. "amount" for a hold or carry: the top weight
   * and the longest set (amountDiff).
   */
  basis: "quick" | "sets" | "amount";
  /** A hold or carry: what amountDiff is in. */
  measure?: Measure;
  /** A hold or carry: the longest set's change, in seconds or the lift's distance unit. */
  amountDiff?: number;
  /** An assisted exercise: weightDiff is the change in (the least) assist, and less is better. */
  assisted?: boolean;
  /** In the lift's own unit. */
  weightDiff: number;
  repsDiff: number;
  setsDiff: number;
}

/**
 * How a lift compares with last time. Est. 1RM decides, so fewer reps at a heavier weight can
 * still count as progress; if that's a tie, more total volume (an extra set) wins. Bodyweight and
 * assisted lifts are compared at one body weight (the newer weigh-in), so only what the lifter
 * changed counts; then, as with no weigh-in at all, less assist (or more added weight) and reps.
 */
export function compareToLast(lift: LiftValues, last: LogEntry): Comparison {
  const measure = setMeasure(setsOf(lift)[0] ?? lift);
  if (measure !== "reps") return compareTimed(lift, last, measure);
  const ref = referenceKg([lift, last]);
  const now = inKg(lift, ref);
  const then = inKg(last, ref);
  const mine = workingSets(setsOf(lift));
  const theirs = workingSets(setsOf(last));
  const totalReps = (sets: SetValues[]) => sets.reduce((sum, x) => sum + (x.reps ?? 0), 0);
  const order: [number, number][] = [
    [now.e1rm, then.e1rm],
    [now.volume, then.volume],
  ];
  if (lift.load) order.push([now.weight, then.weight], [totalReps(mine), totalReps(theirs)]);
  let status: Comparison["status"] = "match";
  for (const [a, b] of order) {
    if (a > b + EPSILON_KG) status = "beat";
    else if (a < b - EPSILON_KG) status = "below";
    else continue;
    break;
  }
  const assisted = Boolean(lift.load?.assisted);
  const perSet = Boolean(lift.set_details?.length || last.set_details.length);
  // The heaviest set, or on an assisted machine the set with the least help.
  const top = (sets: SetValues[], unit: Unit) =>
    sets.length ? (assisted ? Math.min : Math.max)(...sets.map((x) => convert(x.weight, unit, lift.unit))) : 0;
  return {
    status,
    basis: perSet ? "sets" : "quick",
    ...(assisted ? { assisted } : {}),
    weightDiff: Math.round((top(mine, lift.unit) - top(theirs, last.unit)) * 100) / 100,
    repsDiff: perSet ? totalReps(mine) - totalReps(theirs) : (lift.reps ?? 0) - (last.reps ?? 0),
    setsDiff: mine.length - theirs.length,
  };
}

/**
 * A hold or carry against last time: a heavier top weight wins, then a longer longest set, then
 * more in total (seconds held, distance carried), so adding a set counts too.
 */
function compareTimed(lift: LiftValues, last: LogEntry, measure: Measure): Comparison {
  const field = AMOUNT_FIELD[measure];
  const mine = workingSets(setsOf(lift));
  const theirs = workingSets(setsOf(last));
  // In the lift's own units.
  const weightOf = (s: SetValues, unit: Unit) => convert(s.weight, unit, lift.unit);
  const amountIn = (s: SetValues, unit: Unit) =>
    measure === "distance" ? convertDistance(s[field] ?? 0, unit, lift.unit) : (s[field] ?? 0);
  const topWeight = (sets: SetValues[], unit: Unit) => Math.max(0, ...sets.map((s) => weightOf(s, unit)));
  const longest = (sets: SetValues[], unit: Unit) => Math.max(0, ...sets.map((s) => amountIn(s, unit)));
  const total = (sets: SetValues[], unit: Unit) => sets.reduce((sum, s) => sum + amountIn(s, unit), 0);
  const order: [number, number][] = [
    [topWeight(mine, lift.unit), topWeight(theirs, last.unit)],
    [longest(mine, lift.unit), longest(theirs, last.unit)],
    [total(mine, lift.unit), total(theirs, last.unit)],
  ];
  let status: Comparison["status"] = "match";
  for (const [a, b] of order) {
    if (a > b + 0.005) status = "beat";
    else if (a < b - 0.005) status = "below";
    else continue;
    break;
  }
  const round = (n: number) => Math.round(n * 100) / 100;
  return {
    status,
    basis: "amount",
    measure,
    weightDiff: round(order[0]![0] - order[0]![1]),
    amountDiff: round(order[1]![0] - order[1]![1]),
    repsDiff: 0,
    setsDiff: mine.length - theirs.length,
  };
}

/** For example "+5 lb · −1 rep · same sets", or "top set +5 lb · +6 total reps · same sets".
 * A hold or carry: "+15 s · same sets", "+5 kg · −2 m · +1 set" (weight only when it changed). */
export function describeDiff(c: Comparison, unit: Unit): string {
  const signed = (n: number, text: string) => `${n > 0 ? "+" : "−"}${text}`;
  const count = (n: number, one: string, many: string) =>
    n === 0 ? `same ${many}` : signed(n, `${Math.abs(n)} ${Math.abs(n) === 1 ? one : many}`);
  if (c.basis === "amount") {
    const diff = c.amountDiff ?? 0;
    const amount =
      diff === 0
        ? c.measure === "time"
          ? "same hold"
          : "same distance"
        : signed(diff, c.measure === "time" ? formatDuration(Math.abs(diff)) : formatDistance(Math.abs(diff), unit));
    const weight = c.weightDiff ? [signed(c.weightDiff, formatWeight(Math.abs(c.weightDiff), unit))] : [];
    return [...weight, amount, count(c.setsDiff, "set", "sets")].join(" · ");
  }
  const amount = formatWeight(Math.abs(c.weightDiff), unit);
  const weightText = c.assisted
    ? c.weightDiff === 0
      ? "same assist"
      : signed(c.weightDiff, `${amount} assist`)
    : c.weightDiff === 0
      ? "same weight"
      : signed(c.weightDiff, amount);
  const weight = c.basis === "sets" ? `${c.assisted ? "least-assist set" : "top set"} ${weightText}` : weightText;
  const reps =
    c.basis === "sets" ? count(c.repsDiff, "total rep", "total reps") : count(c.repsDiff, "rep", "reps");
  return [weight, reps, count(c.setsDiff, "set", "sets")].join(" · ");
}

export interface CardioComparison {
  status: "beat" | "match" | "below";
  /** "+5 min", "same time", "−2 min 30 s"; or "+0.5 km · 0:12 /km faster". */
  text: string;
}

/**
 * Cardio against last time. When both have a distance, farther is better, then a faster pace over
 * the same distance (so 5 km in less time beats last time). Otherwise a longer time is better.
 */
export function compareCardio(lift: LiftValues, last: LogEntry): CardioComparison {
  if (lift.cardio_distance && last.cardio_distance) return compareDistance(lift, last);
  const diff = Math.round((lift.duration_seconds ?? 0) - (last.duration_seconds ?? 0));
  if (diff === 0) return { status: "match", text: "same time" };
  return {
    status: diff > 0 ? "beat" : "below",
    text: `${diff > 0 ? "+" : "−"}${formatDuration(Math.abs(diff))}`,
  };
}

function compareDistance(lift: LiftValues, last: LogEntry): CardioComparison {
  const { unit } = lift;
  const now = inKg(lift, null);
  const then = inKg(last, null);
  // 1 more (farther, or faster), -1 less, 0 the same.
  const order = (["farthest", "pace"] as const).map((k) =>
    Math.abs(now[k] - then[k]) <= epsilon(k) ? 0 : Math.sign(now[k] - then[k]),
  );
  const [farther, faster] = order as [number, number];
  const [a, b] = [liftMetrics(lift, unit), liftMetrics(last, unit)];
  const distance = farther
    ? `${farther > 0 ? "+" : "−"}${formatCardioDistance(Math.abs(a.cardioDistance - b.cardioDistance), unit)}`
    : "same distance";
  const pace = faster
    ? `${formatPace(Math.abs(a.pace - b.pace), unit)} ${faster > 0 ? "faster" : "slower"}`
    : "same pace";
  const decides = farther || faster;
  return {
    status: decides > 0 ? "beat" : decides < 0 ? "below" : "match",
    text: `${distance} · ${pace}`,
  };
}

/** The time on a cardio form in seconds; an empty seconds field is 0. */
export const cardioSeconds = (minutes: number, seconds: number): number => minutes * 60 + (seconds || 0);

/** True when the minutes and seconds fields are whole numbers that make a time the API accepts. */
export function validCardioTime(minutes: number, seconds: number): boolean {
  const s = seconds || 0;
  const total = cardioSeconds(minutes, s);
  return (
    Number.isInteger(minutes) && Number.isInteger(s) && minutes >= 0 && s >= 0 && s <= 59 && total >= 1 && total <= 86_400
  );
}

/** The distance field's value to save: null when it's empty or 0. */
export const cardioDistanceOf = (field: number): number | null => field || null;

/** True for an empty distance field, or a distance the API accepts (two decimals, up to 1000). */
export function validCardioDistance(field: number): boolean {
  const d = cardioDistanceOf(field);
  return d === null || (d > 0 && d <= MAX_CARDIO_DISTANCE && Math.abs(d * 100 - Math.round(d * 100)) < 1e-6);
}

/**
 * Entries from `current` and `incoming` with each id once; for an id in both, `incoming` wins.
 * Used when a history response and a newly logged entry can arrive in either order (a slow first
 * load, then a quick "Log it"), so the new entry never shows twice or goes missing.
 */
export function mergeById<T extends { id: number }>(current: T[], incoming: T[]): T[] {
  const byId = new Map(current.map((e) => [e.id, e]));
  for (const e of incoming) byId.set(e.id, e);
  return [...byId.values()];
}
