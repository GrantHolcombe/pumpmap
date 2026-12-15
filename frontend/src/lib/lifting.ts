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

export interface SetValues {
  weight: number;
  reps: number;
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

/** Only weight and reps, for a set copied from last time (its type, RPE and note were that day's). */
export function plainSet(s: SetValues): SetValues {
  return { weight: s.weight, reps: s.reps };
}

export interface LogEntry {
  id: number;
  exercise_id: number;
  /** For a per-set entry: the heaviest set's weight and reps, and the number of sets. */
  weight: number | null;
  unit: Unit;
  reps: number | null;
  sets: number | null;
  /** Cardio only: how long, in seconds (1 s to 24 h). Weight, reps and sets are then null. */
  duration_seconds?: number | null;
  /** Empty for a quick entry (every set the same weight and reps). */
  set_details: SetValues[];
  performed_at: string;
  /** The workout it's grouped into, if any. */
  workout_id?: number | null;
  /** Not from the API: attached by withLoad (lib/body-weight.ts) for bodyweight and assisted exercises. */
  load?: BodyLoad | null;
}

export type Metric = "top" | "e1rm" | "volume" | "minutes";

export const METRICS: { value: Metric; label: string; hint: string }[] = [
  { value: "top", label: "Top weight", hint: "Heaviest weight logged that day" },
  { value: "e1rm", label: "Est. 1RM", hint: "Estimated one-rep max (Epley formula)" },
  { value: "volume", label: "Volume", hint: "Weight × reps of every set, summed for the day" },
];

/** Cardio exercises chart time only. */
export const CARDIO_METRICS: { value: Metric; label: string; hint: string }[] = [
  { value: "minutes", label: "Time", hint: "Minutes logged that day" },
];

/** The muscle group whose exercises log a time instead of weight × reps × sets. */
export const CARDIO = "Cardio";

/** A cardio entry: a time, no weight, reps or sets. */
export function isCardio(entry: { duration_seconds?: number | null }): boolean {
  return entry.duration_seconds != null;
}

/** "45 s", "30 min", "12 min 30 s", "1 h 5 min". */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} s`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = s % 60;
  if (h) return `${h} h${m ? ` ${m} min` : ""}`;
  return rest ? `${m} min ${rest} s` : `${m} min`;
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
  set_details?: SetValues[];
  duration_seconds?: number | null;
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

/** The weight field's label: the assist on assisted machines, added weight on bodyweight ones. */
export function weightLabel(unit: Unit, exercise?: LoadFields | null): string {
  if (!exercise?.body_weight_pct) return `Weight (${unit})`;
  return exercise.assisted ? `Assist (${unit})` : `Added weight (${unit})`;
}

/** Every set of a lift, in its own unit (a quick entry's sets are all the same). None for cardio. */
export function setsOf(lift: LiftValues): SetValues[] {
  if (lift.set_details?.length) return lift.set_details;
  const { weight, reps, sets } = lift;
  if (weight === null || reps === null || sets === null) return [];
  return Array.from({ length: sets }, () => ({ weight, reps }));
}

/** A quick summary of per-set detail, as the API stores it: the heaviest working set (the first
 * one if several tie; a warm-up only if every set is one) and how many sets, warm-ups included.
 * Used when switching the form from per set to quick. */
export function summarizeSets(sets: SetValues[]): { weight: number; reps: number; sets: number } {
  const working = workingSets(sets).length ? workingSets(sets) : sets;
  const top = working.reduce((best, s) => (s.weight > best.weight ? s : best), working[0]!);
  return { weight: top.weight, reps: top.reps, sets: sets.length };
}

/** True when every set has a weight of 0–5000 and 1–1000 whole reps (what the API accepts). */
export function validSets(sets: SetValues[]): boolean {
  return (
    sets.length >= 1 &&
    sets.length <= 100 &&
    sets.every(
      (s) =>
        Number.isFinite(s.weight) &&
        s.weight >= 0 &&
        s.weight <= 5000 &&
        Number.isInteger(s.reps) &&
        s.reps >= 1 &&
        s.reps <= 1000 &&
        (s.rpe == null || (s.rpe >= 1 && s.rpe <= 10 && Number.isInteger(s.rpe * 2))) &&
        (s.note == null || s.note.length <= 200),
    )
  );
}

/**
 * Top weight, best est. 1RM and total volume of a lift's working sets (warm-ups left out),
 * converted to `unit`; and minutes, for a cardio entry (whose weight metrics are all 0). For a bodyweight or assisted exercise (`load`),
 * the weight is the load moved: body weight share plus added weight, or minus the assist.
 */
export function liftMetrics(lift: LiftValues, unit: Unit): Record<Metric, number> {
  let top = 0;
  let e1rm = 0;
  let volume = 0;
  const load = lift.load;
  for (const set of workingSets(setsOf(lift))) {
    const w = load
      ? convert(loadKg(convert(set.weight, lift.unit, "kg"), load), "kg", unit)
      : convert(set.weight, lift.unit, unit);
    top = Math.max(top, w);
    e1rm = Math.max(e1rm, estimatedOneRepMax(w, set.reps));
    volume += w * set.reps;
  }
  return { top, e1rm, volume, minutes: (lift.duration_seconds ?? 0) / 60 };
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

/** One point per day, oldest first: the best entry (top, e1rm) or the total (volume, minutes). */
export function dailySeries(entries: LogEntry[], metric: Metric, unit: Unit): DayPoint[] {
  const byDay = new Map<string, number>();
  for (const e of entries) {
    const key = dayKey(e.performed_at);
    const v = entryValue(e, metric, unit);
    const prev = byDay.get(key);
    if (prev === undefined) byDay.set(key, v);
    else byDay.set(key, metric === "volume" || metric === "minutes" ? prev + v : Math.max(prev, v));
  }
  return [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, value]) => ({ day, value: Math.round(value * 10) / 10 }));
}

/** Plate-friendly step for the weight stepper. */
export function weightStep(unit: Unit): number {
  return unit === "kg" ? 2.5 : 5;
}

export function formatWeight(weight: number, unit: Unit): string {
  const rounded = Math.round(weight * 100) / 100;
  return `${rounded.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${unit}`;
}

/** Compact form for lists that show several entries on one line: "105 lb × 8 × 3". */
export function formatShort(e: LogEntry): string {
  if (isCardio(e)) return formatDuration(e.duration_seconds!);
  if (e.set_details.length) return formatSets(e);
  return `${formatWeight(e.weight ?? 0, e.unit)} × ${e.reps} × ${e.sets}`;
}

const num = (n: number) => (Math.round(n * 100) / 100).toLocaleString(undefined, { maximumFractionDigits: 2 });

/** The letter marking a set's type (W, D or F), or "" for a working set. */
export function kindMark(kind: SetKind | null | undefined): string {
  return SET_KINDS.find((k) => k.value === (kind ?? null))?.short ?? "";
}

/** Per-set entries list each set, a warm-up, drop set or set to failure marked with its letter:
 * "W 95×10, 155×6, F 155×5, D 115×8 lb". */
function formatSets(e: LiftValues): string {
  const one = (s: SetValues) => `${kindMark(s.kind) ? `${kindMark(s.kind)} ` : ""}${num(s.weight)}×${s.reps}`;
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
  if (isCardio(e)) return formatDuration(e.duration_seconds!);
  if (e.set_details.length) return `${e.sets} ${e.sets === 1 ? "set" : "sets"}: ${formatSets(e)}`;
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

/** Every search word must appear in the exercise's name, equipment or muscle group. */
// Other words gyms and people use for the same thing, so a search for "outer thigh" finds the
// Hip Abductor. Matched against the exercise name; add more as they come up.
const ALIASES: [RegExp, string][] = [
  [/abductor/i, "outer thigh outward abduction"],
  [/adductor/i, "inner thigh inward adduction"],
  [/fly|pec deck/i, "pec deck chest fly"],
  [/leg curl/i, "hamstring curl"],
  [/leg extension/i, "quad extension"],
  [/calf raise/i, "calves"],
  [/pulldown/i, "pull down lat"],
  [/ski erg/i, "skierg ski ergometer"],
  [/rowing machine/i, "rower erg ergometer"],
];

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

export type PRKind = "weight" | "e1rm" | "volume" | "time";

export const PR_LABELS: Record<PRKind, string> = {
  weight: "Heaviest weight",
  e1rm: "Best est. 1RM",
  volume: "Most volume",
  time: "Longest time",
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
  return { weight, e1rm: m.e1rm, volume: m.volume, time: lift.duration_seconds ?? 0 };
}

/** The body weight records are compared at: the first weigh-in found (pass newest first). */
function referenceKg(lifts: LiftValues[]): number | null {
  for (const lift of lifts) if (lift.load?.bodyKg != null) return lift.load.bodyKg;
  return null;
}

const LIFT_KINDS: PRKind[] = ["weight", "e1rm", "volume"];
const ALL_KINDS: PRKind[] = [...LIFT_KINDS, "time"];
/** The records an entry can set: weights for a lift, a longer time (in seconds) for cardio. */
const kindsOf = (lift: LiftValues): PRKind[] => (isCardio(lift) ? ["time"] : LIFT_KINDS);

function chronological(entries: LogEntry[]): LogEntry[] {
  return [...entries].sort((a, b) => a.performed_at.localeCompare(b.performed_at) || a.id - b.id);
}

/**
 * Which entries set a record when they were logged: each one is compared with every entry
 * before it in time. The very first entry is the baseline, not a record.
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
    const beaten = kindsOf(entry).filter((k) => m[k] > current[k] + EPSILON_KG);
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
  return kindsOf(lift).filter((k) => history.every((h) => m[k] > h[k] + EPSILON_KG));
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
   * set: the top set's weight and the total reps.
   */
  basis: "quick" | "sets";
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
  const ref = referenceKg([lift, last]);
  const now = inKg(lift, ref);
  const then = inKg(last, ref);
  const mine = workingSets(setsOf(lift));
  const theirs = workingSets(setsOf(last));
  const totalReps = (sets: SetValues[]) => sets.reduce((sum, x) => sum + x.reps, 0);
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

/** For example "+5 lb · −1 rep · same sets", or "top set +5 lb · +6 total reps · same sets". */
export function describeDiff(c: Comparison, unit: Unit): string {
  const signed = (n: number, text: string) => `${n > 0 ? "+" : "−"}${text}`;
  const count = (n: number, one: string, many: string) =>
    n === 0 ? `same ${many}` : signed(n, `${Math.abs(n)} ${Math.abs(n) === 1 ? one : many}`);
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

export interface TimeComparison {
  status: "beat" | "match" | "below";
  /** "+5 min", "same time", "−2 min 30 s". */
  text: string;
}

/** A cardio time compared with last time's: longer is better. */
export function compareTime(seconds: number, last: LogEntry): TimeComparison {
  const diff = Math.round(seconds - (last.duration_seconds ?? 0));
  if (diff === 0) return { status: "match", text: "same time" };
  return {
    status: diff > 0 ? "beat" : "below",
    text: `${diff > 0 ? "+" : "−"}${formatDuration(Math.abs(diff))}`,
  };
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
