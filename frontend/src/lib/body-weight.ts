// Body weight for bodyweight and assisted exercises: volume counts a share of the lifter's body
// weight (exercise.body_weight_pct) as load, minus the assist on assisted machines. Each entry
// uses the weigh-in on or before its day, so a new weigh-in never rewrites old volumes; entries
// older than every weigh-in use the first one. Without body stats (off, or no weigh-ins yet),
// bodyweight sets count only added weight and assisted sets add no volume, as before.
import { computed, shallowRef, watch, type ComputedRef } from "vue";
import { api } from "./api";
import { bodyStatsOn, type BodyStat } from "./body-stats";
import {
  bodyLoad,
  convert,
  dayKey,
  type LiftValues,
  type LoadFields,
  type LogEntry,
  type Unit,
} from "./lifting";
import { session } from "./session";

export interface WeighIn {
  /** Local day, YYYY-MM-DD. */
  day: string;
  kg: number;
}

/** Weight measurements only, oldest first, in kg. */
export function weighIns(stats: BodyStat[]): WeighIn[] {
  return stats
    .filter((s) => s.kind === "weight")
    .sort((a, b) => a.measured_at.localeCompare(b.measured_at))
    .map((s) => ({
      day: dayKey(s.measured_at),
      kg: convert(s.value, s.unit as Unit, "kg"),
    }));
}

/** Body weight in kg for a moment: the last weigh-in on or before its day, else the first. */
export function bodyWeightOn(list: WeighIn[], iso: string): number | null {
  if (!list.length) return null;
  const day = dayKey(iso);
  let found = list[0]!.kg;
  for (const w of list) {
    if (w.day > day) break;
    found = w.kg;
  }
  return found;
}

/** Entries with their exercise's body weight rule attached (`load`); others are unchanged. */
export function withLoad<T extends LogEntry>(
  entries: T[],
  exerciseOf: (entry: T) => LoadFields | null | undefined,
  list: WeighIn[],
): T[] {
  return entries.map((entry) => {
    const exercise = exerciseOf(entry);
    if (!exercise?.body_weight_pct) return entry;
    return {
      ...entry,
      load: bodyLoad(exercise, bodyWeightOn(list, entry.performed_at)),
    };
  });
}

/** A lift on the form, with the body weight for the day it's being logged. */
export function liftWithLoad<T extends LiftValues>(
  lift: T,
  exercise: LoadFields | null | undefined,
  list: WeighIn[],
  iso: string,
): T {
  if (!exercise?.body_weight_pct) return lift;
  return { ...lift, load: bodyLoad(exercise, bodyWeightOn(list, iso)) };
}

// ---------------------------------------------------------------------------------------------
// The signed-in user's weigh-ins, loaded once and shared by every screen. The Body screen keeps
// it current with setBodyStats as measurements are added, edited or deleted.
// ---------------------------------------------------------------------------------------------

const stats = shallowRef<BodyStat[]>([]);
const loadedFor = shallowRef<number | null>(null);
let loading: Promise<void> | null = null;

export function setBodyStats(list: BodyStat[]) {
  stats.value = list;
  loadedFor.value = session.user?.id ?? null;
}

async function ensureLoaded() {
  const user = session.user;
  if (!user || !bodyStatsOn(user)) {
    stats.value = [];
    loadedFor.value = null;
    return;
  }
  if (loadedFor.value === user.id || loading) return;
  loading = api
    .bodyStats()
    .then((list) => setBodyStats(list))
    .catch(() => {
      // Offline or an error: volume falls back to logged weights until the next screen loads.
    })
    .finally(() => (loading = null));
  await loading;
}

/** The signed-in user's weigh-ins (empty when body stats are off), loading them if needed. */
export function useWeighIns(): ComputedRef<WeighIn[]> {
  watch(
    () => [session.user?.id, bodyStatsOn(session.user)],
    () => void ensureLoaded(),
    { immediate: true },
  );
  return computed(() =>
    bodyStatsOn(session.user) && loadedFor.value === session.user?.id
      ? weighIns(stats.value)
      : [],
  );
}
