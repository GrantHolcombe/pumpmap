// The day summary's arrows jump to the nearest day with something logged, skipping empty days
// (Grant, 2026-12-10; Home's day view keeps plain one-day steps), and the week summary's to the
// nearest week with something logged (Grant, 2026-12-10). The API finds the nearest entries;
// this turns them into local days or weeks. Offline, the arrows fall back to plain steps.
import { ref, watch, type Ref } from "vue";
import { api } from "./api";
import { dayKey, dayRange, shiftDay, today } from "./lifting";
import { weekStart } from "./summary";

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

/** Turns the API's nearest entry times into weeks (Mondays). Next is never past this week, and
 *  from a past week with nothing logged after it, next is this week, so the summary's home
 *  ("This week") is always one tap away. */
export function neighborWeeks(
  found: { previous: string | null; next: string | null },
  week: string,
  now = today(),
): DayNeighbors {
  const thisWeek = weekStart(now);
  const next = found.next ? weekStart(dayKey(found.next)) : null;
  return {
    previous: found.previous ? weekStart(dayKey(found.previous)) : null,
    next: next && next <= thisWeek ? next : week < thisWeek ? thisWeek : null,
  };
}

/** One week either way, for when the API can't be reached. */
export function plainWeekSteps(week: string, now = today()): DayNeighbors {
  return { previous: shiftDay(week, -7), next: week < weekStart(now) ? shiftDay(week, 7) : null };
}

/** Asks the API for the nearest entries around `key`'s time range and keeps the latest answer
 *  (null while it's unknown or there's no key). */
function useNeighbors(
  key: Ref<string | null>,
  range: (k: string) => [string, string],
  convert: (found: { previous: string | null; next: string | null }, k: string) => DayNeighbors,
  offline: (k: string) => DayNeighbors,
) {
  const neighbors = ref<DayNeighbors | null>(null);
  watch(
    key,
    async (k) => {
      neighbors.value = null;
      if (!k) return;
      let found: DayNeighbors;
      try {
        found = convert(await api.logNeighbors(...range(k)), k);
      } catch {
        found = offline(k);
      }
      if (key.value === k) neighbors.value = found; // ignore a slower, older answer
    },
    { immediate: true },
  );
  return neighbors;
}

/** Where the arrows go from the day in `day`. */
export function useDayNeighbors(day: Ref<string | null>) {
  return useNeighbors(day, dayRange, (found) => neighborDays(found), (d) => plainSteps(d));
}

/** Where the week summary's arrows go from the week starting `week` (a Monday). */
export function useWeekNeighbors(week: Ref<string | null>) {
  return useNeighbors(
    week,
    (w) => [dayRange(w)[0], dayRange(shiftDay(w, 6))[1]],
    (found, w) => neighborWeeks(found, w),
    (w) => plainWeekSteps(w),
  );
}
