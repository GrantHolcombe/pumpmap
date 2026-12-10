// Sharing a routine by link: /r/<token>. Sending is Pro, receiving is free (backend
// app/routers/shares.py).
import { MAIN_GROUPS } from "./summary";

export const shareUrl = (token: string, origin = location.origin) => `${origin}/r/${token}`;

/** Body map shading for a routine: exercises per muscle group against the most. As in
 *  muscleLoad, full body counts half toward every group and cardio and "Other" toward none. */
export function routineHeat(exercises: { muscle_group: string }[]): Record<string, number> {
  const count = (group: string) => exercises.filter((e) => e.muscle_group === group).length;
  const full = count("Full body") / 2;
  const counts = MAIN_GROUPS.map((g) => [g, count(g) + full] as const);
  const max = Math.max(...counts.map(([, n]) => n));
  return Object.fromEntries(counts.map(([g, n]) => [g, max ? n / max : 0]));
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
