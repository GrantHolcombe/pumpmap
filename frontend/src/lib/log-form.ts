// The logging form on an exercise's screen (views/ExerciseView.vue), as pure functions: what it
// opens with, the lift on it, what that's compared with, which records are new, and what's sent
// to the API. The screen keeps the fields; everything here takes them as a LogForm.
import type { LogBody } from "./api";
import {
  AMOUNT_FIELD,
  amountOf,
  cardioDistanceOf,
  cardioSeconds,
  compareCardio,
  compareToLast,
  convert,
  convertCardioDistance,
  convertDistance,
  DEFAULT_AMOUNT,
  describeDiff,
  entryBefore,
  makeSet,
  setsOf,
  summarizeSets,
  workingSets,
  type LiftValues,
  type LogEntry,
  type Measure,
  type PRKind,
  type QuickValues,
  type SetValues,
  type Unit,
} from "./lifting";

/** The form's own fields: what someone can change, and what prefilling sets. */
export interface FormFields {
  /** Quick: one weight and amount, done for every set. Sets: each set has its own (setRows). */
  mode: "quick" | "sets";
  weight: number;
  /** Reps, or a hold's seconds or a carry's distance: whichever the exercise measures. */
  amount: number;
  sets: number;
  setRows: SetValues[];
  /** Cardio: the time, and optionally how far (NaN when empty). */
  minutes: number;
  seconds: number;
  distance: number;
}

export interface LogForm extends FormFields {
  unit: Unit;
  measure: Measure;
  cardio: boolean;
  /** The superset of the routine run being logged for; the form is then one round, a single set. */
  superset: number | null;
}

const round = (n: number) => Math.round(n * 100) / 100;

// ---- The lift on the form ----

/** The quick form as an entry's fields: weight, sets and the amount. */
export const quickOf = (form: Pick<LogForm, "weight" | "sets" | "amount" | "measure">): QuickValues => ({
  weight: form.weight,
  sets: form.sets,
  [AMOUNT_FIELD[form.measure]]: form.amount,
});

/** The quick form as that many identical sets. */
export const quickSets = (form: Pick<LogForm, "weight" | "sets" | "amount" | "measure" | "unit">): SetValues[] =>
  setsOf({ unit: form.unit, reps: null, ...quickOf(form) });

/** The sets on the form, whichever mode it's in. */
export const formSets = (form: LogForm): SetValues[] => (form.mode === "sets" ? form.setRows : quickSets(form));

const cardioFields = (form: LogForm) => ({
  duration_seconds: cardioSeconds(form.minutes, form.seconds),
  cardio_distance: cardioDistanceOf(form.distance),
});

const wholeLift = (list: SetValues[]) =>
  list.length ? { ...summarizeSets(list), set_details: list } : { set_details: [] };

/** The lift (or cardio) on the form. In a superset it's the whole exercise so far: the rounds
 *  already logged (`soFar`) and the one on the form. */
export function formLift(form: LogForm, soFar: SetValues[] = []): LiftValues {
  if (form.cardio) return { weight: null, unit: form.unit, reps: null, sets: null, ...cardioFields(form) };
  return {
    unit: form.unit,
    reps: null,
    ...quickOf(form),
    ...(form.mode === "sets" ? { set_details: form.setRows } : {}),
    ...(form.superset === null ? {} : wholeLift([...soFar, ...formSets(form)])),
  };
}

// ---- A superset's entry, which grows by a set each round ----

/** The entries holding this superset's rounds so far: the saved one, and any waiting to sync. */
export const growingEntries = (
  entries: LogEntry[],
  form: Pick<LogForm, "superset" | "unit">,
  workoutId: number | null,
): LogEntry[] =>
  form.superset === null
    ? []
    : entries.filter((e) => e.workout_id === workoutId && e.superset === form.superset && e.unit === form.unit);

/** The rounds in those entries (newest entry first, as the history is), in the order done. */
export const roundsSoFar = (growing: LogEntry[]): SetValues[] => [...growing].reverse().flatMap((e) => setsOf(e));

// ---- What the form opens with ----

/** The fields to set when the form opens or starts over; the ones left out stay as they are.
 *  `last` is the latest entry (not the superset's own), so matching it is one tap and beating it
 *  is two. */
export function prefill(form: LogForm, last: LogEntry | undefined, soFar: SetValues[] = []): Partial<FormFields> {
  if (form.superset !== null) return prefillRound(form, last, soFar);
  if (form.cardio) return prefillCardio(form, last);
  const { measure, unit } = form;
  const field = AMOUNT_FIELD[measure];
  // With no history, the form's own mode applies: it starts as the choice in Settings.
  if (!last || last.weight === null || last[field] == null || last.sets === null) {
    const amount = DEFAULT_AMOUNT[measure];
    return { amount, ...(form.mode === "sets" ? { setRows: quickSets({ ...form, amount }) } : {}) };
  }
  // A distance stays in the unit it was logged in, like the weight's, converted.
  const amountFrom = (x: SetValues | LogEntry) =>
    measure === "distance" ? round(convertDistance(x.distance ?? 0, last.unit, unit)) : (x[field] ?? 0);
  const same = {
    weight: round(convert(last.weight, last.unit, unit)),
    amount: amountFrom(last),
    sets: last.sets,
  };
  // Last time's mode wins: a per-set last time opens per set with the same sets, a quick one quick.
  if (!last.set_details.length) return { ...same, mode: "quick" };
  return {
    ...same,
    mode: "sets",
    // Warm-ups repeat from one session to the next, so their type comes along; RPE and notes
    // were that day's and don't.
    setRows: last.set_details.map((x) => ({
      ...makeSet(round(convert(x.weight, last.unit, unit)), measure, amountFrom(x)),
      ...(x.kind ? { kind: x.kind } : {}),
    })),
  };
}

function prefillCardio(form: LogForm, last: LogEntry | undefined): Partial<FormFields> {
  return {
    ...(last?.duration_seconds
      ? { minutes: Math.floor(last.duration_seconds / 60), seconds: last.duration_seconds % 60 }
      : {}),
    distance: last?.cardio_distance ? round(convertCardioDistance(last.cardio_distance, last.unit, form.unit)) : NaN,
  };
}

/** A superset's form is the round coming up: one set. It follows last time set by set while this
 *  time matches it; after a change (more weight, say), it repeats the set just done. */
function prefillRound(form: LogForm, last: LogEntry | undefined, soFar: SetValues[]): Partial<FormFields> {
  const { measure, unit } = form;
  const before = last
    ? workingSets(setsOf(last)).map((s) =>
        makeSet(
          round(convert(s.weight, last.unit, unit)),
          measure,
          measure === "distance" ? round(convertDistance(s.distance ?? 0, last.unit, unit)) : amountOf(s),
        ),
      )
    : [];
  const done = workingSets(soFar);
  const same = done.every((s, i) => s.weight === before[i]?.weight && amountOf(s) === amountOf(before[i]!));
  const next = (same ? before[done.length] : undefined) ?? done.at(-1);
  return {
    weight: next?.weight ?? 0,
    amount: next ? amountOf(next) : DEFAULT_AMOUNT[measure],
    sets: 1,
    mode: "quick",
  };
}

// ---- What it's compared with ----
// `moment` is when the lift is being logged for if that's a past day, and null for today.

/** The entries a lift is measured against: not the superset's own, and only those before it. */
export function priorEntries(entries: LogEntry[], growing: LogEntry[], moment: string | null): LogEntry[] {
  const own = new Set(growing.map((e) => e.id));
  return entries.filter((e) => !own.has(e.id) && (moment === null || e.performed_at < moment));
}

/** "Last time" for the lift on the form, from priorEntries (newest first). Partway through a
 *  superset it's cut to the same number of sets, so round 1 isn't compared with a whole session. */
export function previousEntry(
  prior: LogEntry[],
  lift: LiftValues,
  superset: number | null,
  moment: string | null,
): LogEntry | undefined {
  const prev = moment === null ? prior[0] : entryBefore(prior, moment);
  if (!prev || superset === null) return prev;
  const sets = workingSets(setsOf(prev)).slice(0, workingSets(setsOf(lift)).length);
  return sets.length ? { ...prev, reps: null, ...wholeLift(sets) } : prev;
}

/** The lift against last time. Lifts: est. 1RM and volume. Cardio: farther, then faster, or just
 *  longer. Null when there's nothing to compare. */
export function compareForm(
  lift: LiftValues,
  prev: LogEntry | undefined,
  cardio: boolean,
): { status: "beat" | "match" | "below"; text: string } | null {
  if (!prev) return null;
  if (cardio) {
    if (prev.duration_seconds == null) return null; // an old lift entry, before a type change
    return compareCardio(lift, prev);
  }
  const c = compareToLast(lift, prev);
  return { status: c.status, text: describeDiff(c, lift.unit) };
}

// ---- Records and saving ----

/** The records these entries hold already: a superset's earlier rounds were celebrated then. */
export const recordsHeld = (records: Map<number, PRKind[]>, entries: LogEntry[]): Set<PRKind> =>
  new Set(entries.flatMap((e) => records.get(e.id) ?? []));

/** The records an entry just set, to celebrate: none of the ones held before it was logged. */
export const newRecords = (records: Map<number, PRKind[]>, id: number, held: Set<PRKind>): PRKind[] =>
  (records.get(id) ?? []).filter((k) => !held.has(k));

/** What's sent to the API. A superset round always goes as a set, to join its entry. */
export function logBody(
  form: LogForm,
  at: { performed_at: string; client_id: string; workoutId: number | null },
): LogBody & { performed_at: string; client_id: string; workout_id?: number; superset?: number } {
  return {
    ...(form.cardio
      ? cardioFields(form)
      : form.mode === "sets" || form.superset !== null
        ? { set_details: formSets(form).map((x) => ({ ...x })) }
        : quickOf(form)),
    // When it was lifted, not when it reaches the server (it may wait in the queue).
    performed_at: at.performed_at,
    client_id: at.client_id,
    ...(at.workoutId ? { workout_id: at.workoutId } : {}),
    ...(form.superset !== null ? { superset: form.superset } : {}),
  };
}
