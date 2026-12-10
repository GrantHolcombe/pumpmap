// The day summary's arrows jump to the nearest day with something logged, skipping empty days
// (Grant, 2026-12-10; Home's day view keeps plain one-day steps). The API finds the nearest entries; this turns
// them into local days. Offline, the arrows fall back to plain one-day steps.
import { ref, watch, type Ref } from "vue";
import { api } from "./api";
import { dayKey, dayRange, shiftDay, today } from "./lifting";

export interface DayNeighbors {
  /** The nearest earlier day with an entry, or null for none. */
  previous: string | null;
  /** The nearest later day with an entry (never after today), or null for none. */
  next: string | null;
}

/** Turns the API's nearest entry times into local days. */
export function neighborDays(found: { previous: string | null; next: string | null }, now = today()): DayNeighbors {
  const next = found.next ? dayKey(found.next) : null;
  return { previous: found.previous ? dayKey(found.previous) : null, next: next && next <= now ? next : null };
}

/** One step either way, for when the API can't be reached. */
export function plainSteps(day: string, now = today()): DayNeighbors {
  return { previous: shiftDay(day, -1), next: day < now ? shiftDay(day, 1) : null };
}

/** Where the arrows go from the day in `day` (null while it's unknown or there's no day). */
export function useDayNeighbors(day: Ref<string | null>) {
  const neighbors = ref<DayNeighbors | null>(null);
  watch(
    day,
    async (d) => {
      neighbors.value = null;
      if (!d) return;
      let found: DayNeighbors;
      try {
        found = neighborDays(await api.logNeighbors(...dayRange(d)));
      } catch {
        found = plainSteps(d);
      }
      if (day.value === d) neighbors.value = found; // ignore a slower, older answer
    },
    { immediate: true },
  );
  return neighbors;
}
