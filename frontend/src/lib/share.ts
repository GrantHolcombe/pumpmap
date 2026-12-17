// Sharing a routine by link: /r/<token>. Sending is Pro, receiving is free (backend
// app/routers/shares.py).
import { exerciseWeights, REGIONS, type MuscleFields, type Region } from "./muscles";

export const shareUrl = (token: string, origin = location.origin) => `${origin}/r/${token}`;

/** Body map shading for a routine: exercises per region against the most, each counted as one
 *  set would be in muscleLoad (primary fully, secondary half; lib/muscles.ts). */
export function routineHeat(exercises: MuscleFields[]): Record<Region, number> {
  const totals = new Map<Region, number>();
  for (const e of exercises) {
    for (const [region, weight] of exerciseWeights(e).regions) totals.set(region, (totals.get(region) ?? 0) + weight);
  }
  const max = Math.max(0, ...totals.values());
  return Object.fromEntries(REGIONS.map((r) => [r, max ? (totals.get(r) ?? 0) / max : 0])) as Record<Region, number>;
}

// Tapped "Add to my routines" while signed out: the link waits here through sign-in, then
// SharedRoutineView adds it. Only for an hour, so signing in days later adds nothing unexpected.
const KEY = "pumpmap.pendingShare";
const KEEP_MS = 60 * 60 * 1000;

export function setPendingShare(token: string, now = Date.now()) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ token, at: now }));
  } catch {
    // Storage blocked: they can open the link again once signed in.
  }
}

export function pendingShare(now = Date.now()): string | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
    const fresh = saved && now - saved.at < KEEP_MS;
    return fresh && typeof saved.token === "string" ? saved.token : null;
  } catch {
    return null;
  }
}

export function clearPendingShare() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing was saved.
  }
}
