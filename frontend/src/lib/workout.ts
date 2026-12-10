// Day summaries and routines: pure helpers (unit tested) for the day summary and following a
// routine.
import type { EntryWithExercise, Exercise, Workout } from "./api";
import { dayKey, type Unit } from "./lifting";
import { totals, type Totals } from "./summary";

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
  exercise: Exercise;
  done: boolean;
}

/**
 * The routine's exercises in order, each marked done when the workout has an entry for it. An
 * exercise listed twice needs two entries; extra entries of the same exercise don't count twice.
 */
export function routineSteps(routine: Exercise[], entries: EntryWithExercise[]): RoutineStep[] {
  const logged = new Map<number, number>();
  for (const e of entries) logged.set(e.exercise.id, (logged.get(e.exercise.id) ?? 0) + 1);
  return routine.map((exercise) => {
    const left = logged.get(exercise.id) ?? 0;
    if (left > 0) logged.set(exercise.id, left - 1);
    return { exercise, done: left > 0 };
  });
}

/** The first step not done yet, or undefined when the routine is finished. */
export const nextStep = (steps: RoutineStep[]) => steps.find((s) => !s.done);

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
