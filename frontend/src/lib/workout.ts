// Day summaries and routines: pure helpers (unit tested) for the day summary and following a
// routine.
import type { EntryWithExercise, Exercise, RoutineExercise, Workout } from "./api";
import { dayKey, type LogEntry, type Unit } from "./lifting";
import { totals, type Totals } from "./summary";
import { DEFAULT_ROUNDS, labels } from "./superset";

export interface WorkoutStats extends Totals {
  /** Minutes from the first entry to the last (0 for a single entry). */
  minutes: number;
  /** Sets per muscle group, most first. */
  groups: { group: string; sets: number }[];
}

export function workoutStats(entries: EntryWithExercise[], unit: Unit): WorkoutStats {
  const t = totals(entries, unit);
  const times = entries.map((e) => new Date(e.performed_at).getTime());
  const minutes = times.length ? Math.round((Math.max(...times) - Math.min(...times)) / 60_000) : 0;
  const bySets = new Map<string, number>();
  for (const e of entries) {
    const group = e.exercise.muscle_group;
    bySets.set(group, (bySets.get(group) ?? 0) + totals([e], unit).sets);
  }
  const groups = [...bySets].map(([group, sets]) => ({ group, sets })).sort((a, b) => b.sets - a.sets);
  return { ...t, minutes, groups };
}

/** "45 min", "1 h 5 min", or "" when there's only one entry. */
export function formatMinutes(minutes: number): string {
  if (minutes <= 0) return "";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h} h${m ? ` ${m} min` : ""}` : `${m} min`;
}

export interface RoutineStep {
  exercise: RoutineExercise;
  done: boolean;
  /** "2", or "A1" in a superset. */
  label: string;
  /** In a superset: which, how many rounds it has, and how many this exercise has a set for. */
  superset: number | null;
  rounds: number;
  logged: number;
}
type StepEntry = Pick<LogEntry, "exercise_id" | "superset" | "sets" | "set_details">;

/** Superset rounds an entry covers: its sets, without warm-ups, and a drop set belongs to the
 *  set before it. */
const roundsIn = (e: StepEntry) =>
  e.set_details?.length
    ? e.set_details.filter((s) => s.kind !== "warmup" && s.kind !== "drop").length
    : (e.sets ?? 0);

/**
 * The routine's exercises in order, each marked done when the workout has an entry for it. An
 * exercise listed twice needs two entries; extra entries of the same exercise don't count twice.
 * One in a superset is done when it has a set for every round.
 */
export function routineSteps(routine: RoutineExercise[], entries: StepEntry[]): RoutineStep[] {
  const names = labels(routine);
  const used = new Set<StepEntry>();
  // Supersets first: an entry says which one it's for. If the exercise is in the routine only
  // once, everything logged for it counts (sets logged before it was put in a superset, say).
  const rounds = routine.map((exercise) => {
    if (exercise.superset == null) return 0;
    const once = routine.filter((e) => e.id === exercise.id).length === 1;
    const mine = entries.filter(
      (e) => e.exercise_id === exercise.id && (once || e.superset === exercise.superset),
    );
    mine.forEach((e) => used.add(e));
    return mine.reduce((sum, e) => sum + roundsIn(e), 0);
  });
  const single = new Map<number, number>();
  for (const e of entries) if (!used.has(e)) single.set(e.exercise_id, (single.get(e.exercise_id) ?? 0) + 1);
  return routine.map((exercise, i) => {
    const label = names[i]!;
    if (exercise.superset != null) {
      const total = exercise.rounds ?? DEFAULT_ROUNDS;
      const logged = rounds[i]!;
      return { exercise, label, superset: exercise.superset, rounds: total, logged, done: logged >= total };
    }
    const left = single.get(exercise.id) ?? 0;
    if (left > 0) single.set(exercise.id, left - 1);
    return { exercise, label, superset: null, rounds: 1, logged: left > 0 ? 1 : 0, done: left > 0 };
  });
}

/** The first step not done yet, or undefined when the routine is finished. In a superset it's
 *  the exercise with the fewest rounds so far, so they take turns: A1, A2, A1, A2. */
export function nextStep(steps: RoutineStep[]): RoutineStep | undefined {
  const first = steps.find((s) => !s.done);
  if (!first || first.superset === null) return first;
  const open = steps.filter((s) => s.superset === first.superset && !s.done);
  return open.reduce((best, s) => (s.logged < best.logged ? s : best));
}

/** Everyone in the superset has done the same number of rounds: the moment to rest. */
export function roundOver(steps: RoutineStep[], superset: number): boolean {
  const counts = steps.filter((s) => s.superset === superset).map((s) => Math.min(s.logged, s.rounds));
  return new Set(counts).size <= 1;
}

/** Where a step is logged: the exercise, in this run (and superset), and the day to go back to. */
export function stepLink(runId: number, day: string | null, step: Pick<RoutineStep, "exercise" | "superset">): string {
  const superset = step.superset === null ? "" : `&superset=${step.superset}`;
  return `/exercise/${step.exercise.id}?workout=${runId}${superset}${day ? `&day=${day}` : ""}`;
}

/** The local day a routine run belongs to: its first entry's, or the day it was started. */
export function workoutDay(w: Pick<Workout, "entries" | "created_at">): string {
  return dayKey(w.entries[0]?.performed_at ?? w.created_at);
}

/** A day summary's title: the routines run that day ("Push", "Push + Pull"), or null for the
 *  date. The same routine run twice counts once. */
export function dayTitle(runs: Pick<Workout, "name">[]): string | null {
  const names = [...new Set(runs.map((w) => w.name))];
  return names.length ? names.join(" + ") : null;
}

/** One row per exercise with its entries, in the order each was first done. */
export function byExercise(entries: EntryWithExercise[]): { exercise: Exercise; entries: EntryWithExercise[] }[] {
  const rows = new Map<number, { exercise: Exercise; entries: EntryWithExercise[] }>();
  for (const e of entries) {
    const row = rows.get(e.exercise.id) ?? { exercise: e.exercise, entries: [] };
    row.entries.push(e);
    rows.set(e.exercise.id, row);
  }
  return [...rows.values()];
}
