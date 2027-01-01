import type { DemoOutcome } from "./demo-support";
import type { Device } from "./device";
import type { LogEntry, Measure, QuickValues, SetValues, Unit } from "./lifting";
import type { Bar } from "./plates";
import type { View } from "./pose3d";
import type { QueuedLog, SendResult } from "./outbox";
import type { Grouped } from "./superset";
import type { AccountExport } from "./export";
import type { ImportEntry, ImportSource } from "./import-file";
import type { ImportExercise } from "./import-run";
import type { BodyStat, BodyStatKind, BodyStatUnit } from "./body-stats";
import type { JsonOptions } from "./passkeys";
import type { Recap, RecapRange } from "./recap";
import { session, signOut, type BodyShape, type LogMode, type User } from "./session";
import { mergeCatalog, type MyExercises } from "./catalog";

export interface DemoReport extends Device {
  outcome: DemoOutcome;
  webgl2: boolean;
  build: string;
}

/** A beta tester's "This animation needs review" on an exercise's demo. */
export interface DemoFlag {
  flagged: boolean;
  note: string | null;
}

// Empty in dev (Vite proxies /api to FastAPI). Set VITE_API_BASE when the API lives elsewhere.
const BASE = import.meta.env.VITE_API_BASE ?? "";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(
  path: string,
  init: { method?: string; body?: unknown; timeoutMs?: number; signedOut?: boolean; keepalive?: boolean } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  // signedOut: a public, shared response (the catalog), so no token rides along with it.
  if (session.token && !init.signedOut) headers.Authorization = `Bearer ${session.token}`;

  // A weak signal can leave a request hanging for a minute; give up sooner when asked to.
  const controller = new AbortController();
  const timer = init.timeoutMs ? setTimeout(() => controller.abort(), init.timeoutMs) : undefined;
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method: init.method ?? "GET",
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: controller.signal,
      // keepalive: finish even if the phone locks or the page closes right after.
      keepalive: init.keepalive,
    });
  } catch {
    throw new ApiError(0, "Can't reach the server. Check your connection.");
  } finally {
    clearTimeout(timer);
  }

  if (res.status === 401 && session.token) {
    signOut();
    location.assign("/signin");
  }
  if (!res.ok) {
    // A 429 without a detail is Cloudflare's rate limiting rule or a busy Lambda; both pass quickly.
    let message =
      res.status === 429
        ? "Too many requests. Wait a few seconds and try again."
        : `Something went wrong (${res.status})`;
    try {
      const data = await res.json();
      if (typeof data.detail === "string") message = data.detail;
      else if (res.status === 422) message = "Check the values and try again.";
    } catch {
      // Non-JSON error body; keep the generic message.
    }
    throw new ApiError(res.status, message);
  }
  return res.status === 204 ? (undefined as T) : res.json();
}

export interface Exercise {
  id: number;
  name: string;
  equipment: string;
  muscle_group: string;
  /** Created by this user; only they see it. */
  custom: boolean;
  /** Taken out of the catalog; still opens for anyone with history. */
  retired: boolean;
  /** Entries this user logged against it; only api.exercises() fills it in. */
  logged?: number;
  /** On how many of the last 90 days this user logged it: what ranks Favorites. As `logged`. */
  days?: number;
  /** Share of body weight one rep moves (Pull-Up 100, Push-Up 64); null for weighted exercises. */
  body_weight_pct?: number | null;
  /** The logged weight is help (Assisted Pull-Up): load = body weight share − assist. */
  assisted?: boolean;
  /** What a set counts: reps, time (a hold) or distance (a carry). Cardio is time, as one total. */
  measure?: Measure;
  /** Muscles it works most and also works (catalog exercises; custom ones have none yet). */
  primary_muscles?: Muscle[];
  /** How to do it, step by step; only api.exercise() sends it ([] for custom exercises). */
  steps?: string[];
  /** This beta tester's flag on its demo; only api.exercise() sends it, null for everyone else. */
  demo_flag?: DemoFlag | null;
  /** Whether you asked for a demo of it; only api.exercise() sends it, null for custom exercises. */
  demo_requested?: boolean | null;
  secondary_muscles?: Muscle[];
  /** Added by the free-exercise-db import; search ranks our own first on the same match. */
  imported?: boolean;
}

// Must match EQUIPMENT, MUSCLE_GROUPS and MUSCLES in backend/app/schemas.py.
// MUSCLES is free-exercise-db's 17, spelled as it spells them; one "shoulders".
export const MUSCLES = [
  "abdominals",
  "abductors",
  "adductors",
  "biceps",
  "calves",
  "chest",
  "forearms",
  "glutes",
  "hamstrings",
  "lats",
  "lower back",
  "middle back",
  "neck",
  "quadriceps",
  "shoulders",
  "traps",
  "triceps",
] as const;
export type Muscle = (typeof MUSCLES)[number];
export const EQUIPMENT = [
  "Barbell",
  "Dumbbell",
  "Machine",
  "Cable",
  "Bodyweight",
  "Kettlebell",
  "Band",
  "Medicine Ball",
  "Other",
] as const;
export const MUSCLE_GROUPS = ["Chest", "Back", "Legs", "Shoulders", "Arms", "Core", "Full body", "Cardio", "Other"] as const;

export interface ExerciseFields {
  name: string;
  equipment: (typeof EQUIPMENT)[number];
  muscle_group: (typeof MUSCLE_GROUPS)[number];
  /** null: weights. Otherwise the share of body weight one rep moves (1-100). */
  body_weight_pct?: number | null;
  /** The logged weight is the assist; needs body_weight_pct. */
  assisted?: boolean;
  /** Omitted: reps (time for Cardio). Only rep exercises can count body weight. */
  measure?: Measure;
}

/** A lift, quick (weight, sets and reps, or a hold's seconds, or a carry's distance) or per set;
 * or, for a Cardio exercise, a time and maybe a distance (null: none). */
export type LogBody =
  | QuickValues
  | { set_details: SetValues[] }
  | { duration_seconds: number; cardio_distance?: number | null };

export type EntryWithExercise = LogEntry & { exercise: Exercise };

/** An exercise in a routine, and the superset it's in, if any (lib/superset.ts). */
export type RoutineExercise = Exercise & Grouped;

export interface RoutineBody {
  name: string;
  exercise_ids: number[];
  supersets: { first: number; size: number; rounds: number }[];
}

/** One run of a routine (named after it), with what's been logged into it and what's next. */
export interface Workout {
  id: number;
  name: string;
  routine_id: number | null;
  /** When the routine was started. */
  created_at: string;
  /** Oldest first. */
  entries: EntryWithExercise[];
  routine_exercises: RoutineExercise[];
}

/** A saved workout: exercises in order. */
export interface Routine {
  id: number;
  name: string;
  /** Came from a shared link, so a free account can start it too. */
  received: boolean;
  exercises: RoutineExercise[];
}

/** A link to one of your routines (lib/share.ts shareUrl). */
export interface RoutineShare {
  id: number;
  token: string;
  created_at: string;
  /** How many times it's been added. */
  copies: number;
}

/** What anyone with a link sees. */
export interface SharedRoutine {
  name: string;
  exercises: (Pick<Exercise, "name" | "equipment" | "muscle_group" | "primary_muscles" | "secondary_muscles"> &
    Grouped)[];
}

export interface RecentExercise {
  exercise: Exercise;
  last: LogEntry;
}

export interface Passkey {
  id: number;
  name: string;
  /** Synced to the person's other devices (iCloud Keychain, Google Password Manager…). */
  backed_up: boolean;
  created_at: string;
  last_used_at: string | null;
}

/** A log being imported from another app, or one that was (backend/app/routers/imports.py). */
export interface ImportStatus {
  id: number;
  source: ImportSource;
  status: "uploading" | "saving" | "done";
  /** Entries sent, gone through so far, and new to the log (the rest were there already). */
  total: number;
  saved: number;
  added: number;
  created_at: string;
  finished_at: string | null;
  /** Its entries still in the log, and how many of them were edited since. */
  entries: number;
  edited: number;
}

export const api = {
  requestCode: (email: string) =>
    request<{ sent: boolean }>("/api/auth/request-code", { method: "POST", body: { email } }),
  verify: (email: string, code: string) =>
    request<{ token: string; user: User }>("/api/auth/verify", {
      method: "POST",
      body: { email, code },
    }),
  passkeySignInOptions: () => request<JsonOptions>("/api/auth/passkey/options", { method: "POST" }),
  passkeySignIn: (credential: Record<string, unknown>) =>
    request<{ token: string; user: User }>("/api/auth/passkey/verify", {
      method: "POST",
      body: { credential },
    }),
  passkeys: () => request<Passkey[]>("/api/passkeys"),
  passkeyOptions: () => request<JsonOptions>("/api/passkeys/register/options", { method: "POST" }),
  addPasskey: (credential: Record<string, unknown>, name: string) =>
    request<Passkey>("/api/passkeys/register/verify", { method: "POST", body: { credential, name } }),
  renamePasskey: (id: number, name: string) =>
    request<Passkey>(`/api/passkeys/${id}`, { method: "PATCH", body: { name } }),
  removePasskey: (id: number) => request<void>(`/api/passkeys/${id}`, { method: "DELETE" }),
  setUnit: (unit: Unit) => request<User>("/api/me", { method: "PATCH", body: { unit } }),
  setLogMode: (log_mode: LogMode) =>
    request<User>("/api/me", { method: "PATCH", body: { log_mode } }),
  setBodyShape: (body_shape: BodyShape) =>
    request<User>("/api/me", { method: "PATCH", body: { body_shape } }),
  setBar: (bar: Bar) => request<User>("/api/me", { method: "PATCH", body: { bar } }),
  setRestSeconds: (rest_seconds: number) =>
    request<User>("/api/me", { method: "PATCH", body: { rest_seconds } }),
  /** Beta testers only: replaces all experiment choices. */
  setExperiments: (experiments: Record<string, string>) =>
    request<User>("/api/me", { method: "PATCH", body: { experiments } }),
  /** The signed-in user, fresh (e.g. to pick up beta access granted since signing in). */
  me: () => request<User>("/api/me"),
  /** A copy of everything: the account, custom exercises, routines and the whole log. */
  exportData: () => request<AccountExport>("/api/me/export"),
  /** Imports saved or being saved, newest first. */
  imports: () => request<ImportStatus[]>("/api/imports"),
  createImport: (body: { source: ImportSource; total: number; exercises: ImportExercise[] }) =>
    request<ImportStatus>("/api/imports", { method: "POST", body }),
  sendImportRows: (id: number, start: number, entries: ImportEntry[]) =>
    request<void>(`/api/imports/${id}/rows`, { method: "POST", body: { start, entries } }),
  /** Starts saving; while it's saving, gives it another push. */
  saveImport: (id: number) => request<ImportStatus>(`/api/imports/${id}/save`, { method: "POST" }),
  importStatus: (id: number) => request<ImportStatus>(`/api/imports/${id}`),
  /** Deletes every entry the import added, edited ones too. */
  undoImport: (id: number) => request<void>(`/api/imports/${id}`, { method: "DELETE" }),
  /** Deletes the account and everything in it, cancelling any subscription. `email` is the
   *  account's address typed again to confirm. */
  deleteAccount: (email: string) => request<void>("/api/me", { method: "DELETE", body: { email } }),
  /** Turns body stats on: agrees to version `version` of the consent wording. */
  bodyStatsConsent: (version: number) =>
    request<User>("/api/body-stats/consent", { method: "POST", body: { version } }),
  /** Turns body stats off, deleting every measurement. */
  turnOffBodyStats: () => request<User>("/api/body-stats", { method: "DELETE" }),
  bodyStats: () => request<BodyStat[]>("/api/body-stats"),
  addBodyStat: (body: { kind: BodyStatKind; value: number; unit: BodyStatUnit; measured_at?: string }) =>
    request<BodyStat>("/api/body-stats", { method: "POST", body }),
  updateBodyStat: (id: number, body: { value?: number; unit?: BodyStatUnit; measured_at?: string }) =>
    request<BodyStat>(`/api/body-stats/${id}`, { method: "PATCH", body }),
  deleteBodyStat: (id: number) => request<void>(`/api/body-stats/${id}`, { method: "DELETE" }),
  /** Rest alerts (lib/push.ts): this device's push address, and the rest it's counting down. */
  addPushDevice: (endpoint: string) =>
    request<void>("/api/push/subscription", { method: "POST", body: { endpoint } }),
  removePushDevice: (endpoint: string) =>
    request<void>("/api/push/subscription", { method: "DELETE", body: { endpoint } }),
  setPushRest: (endpoint: string, seconds: number | null) =>
    request<void>("/api/push/rest", {
      method: "POST",
      body: { endpoint, seconds },
      keepalive: true,
      timeoutMs: 8000,
    }),
  /** Whether a demo could be shown (lib/demo-support.ts). */
  reportDemo: (body: DemoReport) =>
    request<void>("/api/demos/report", { method: "POST", body, keepalive: true, timeoutMs: 8000 }),
  /** A beta tester's flag on a demo (DemoFlag.vue). Leaving `note` out keeps the one that's there. */
  flagDemo: (id: number, body: { view: View; build: string; note?: string | null }) =>
    request<DemoFlag>(`/api/exercises/${id}/demo-flag`, { method: "PUT", body, keepalive: true, timeoutMs: 8000 }),
  unflagDemo: (id: number) =>
    request<void>(`/api/exercises/${id}/demo-flag`, { method: "DELETE", keepalive: true, timeoutMs: 8000 }),
  /** Ask for a demo on an exercise without one (DemoRequest.vue); asking again changes nothing. */
  requestDemo: (id: number) =>
    request<void>(`/api/exercises/${id}/demo-request`, { method: "PUT", keepalive: true, timeoutMs: 8000 }),
  /** The catalog plus your custom exercises, with your counts (lib/catalog.ts). */
  exercises: async () => {
    const mine = await request<MyExercises>(`/api/exercises/mine?utc_offset=${-new Date().getTimezoneOffset()}`);
    const catalog = await request<Exercise[]>(`/api/catalog/${mine.catalog}`, { signedOut: true });
    return mergeCatalog(catalog, mine);
  },
  exercise: (id: number) => request<Exercise>(`/api/exercises/${id}`),
  createExercise: (body: ExerciseFields) =>
    request<Exercise>("/api/exercises", { method: "POST", body }),
  updateExercise: (id: number, body: Partial<ExerciseFields>) =>
    request<Exercise>(`/api/exercises/${id}`, { method: "PATCH", body }),
  deleteExercise: (id: number) => request<void>(`/api/exercises/${id}`, { method: "DELETE" }),
  /** The exercises logged most recently, newest first, each with its latest entry. */
  recent: (limit: number) => request<RecentExercise[]>(`/api/exercises/recent?limit=${limit}`),
  /** Entries with start <= performed_at < end, oldest first (a local day: see dayRange). */
  logsBetween: (start: string, end: string) =>
    request<(LogEntry & { exercise: Exercise })[]>(
      `/api/logs?${new URLSearchParams({ start, end })}`,
    ),
  /** A month or year against the one before (lib/recap.ts). Days are this phone's. */
  recap: (ask: RecapRange) =>
    request<Recap>(
      `/api/recap?${new URLSearchParams({
        start: ask.start,
        end: ask.end,
        before_start: ask.beforeStart,
        before_end: ask.beforeEnd,
        tz: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      })}`,
    ),
  logs: (exerciseId: number) => request<LogEntry[]>(`/api/exercises/${exerciseId}/logs`),
  /**
   * Quick (weight, reps, sets) or per set (set_details), not both. A client_id makes retries
   * safe: sending it again returns the saved entry. Gives up after 8 s so the entry can be
   * queued on the phone instead (see outbox.ts).
   */
  addLog: (
    exerciseId: number,
    body: LogBody & { performed_at?: string; client_id?: string; workout_id?: number; superset?: number },
  ) =>
    request<LogEntry>(`/api/exercises/${exerciseId}/logs`, { method: "POST", body, timeoutMs: 8000 }),
  updateLog: (id: number, body: Partial<LogBody> & { unit?: Unit; performed_at?: string }) =>
    request<LogEntry>(`/api/logs/${id}`, { method: "PATCH", body }),
  deleteLog: (id: number) => request<void>(`/api/logs/${id}`, { method: "DELETE" }),

  /** When the nearest entries around a day were logged (the last before `start`, the first at
   *  or after `end`), so the day arrows can skip empty days. */
  logNeighbors: (start: string, end: string) =>
    request<{ previous: string | null; next: string | null }>(
      `/api/logs/neighbors?${new URLSearchParams({ start, end })}`,
    ),
  workout: (id: number) => request<Workout>(`/api/workouts/${id}`),
  /** Routine runs started in the range or with an entry logged in it (one local day). */
  workoutsBetween: (start: string, end: string) =>
    request<Workout[]>(`/api/workouts?${new URLSearchParams({ start, end })}`),
  /** Deletes a routine run from its day. Its entries stay as ordinary logs unless
   *  `deleteEntries`. */
  deleteWorkout: (id: number, deleteEntries: boolean) =>
    request<void>(`/api/workouts/${id}${deleteEntries ? "?delete_entries=true" : ""}`, { method: "DELETE" }),
  /** Starts a run of a routine: an empty workout that fills up as you log. */
  startRoutine: (routineId: number) =>
    request<Workout>("/api/workouts", { method: "POST", body: { routine_id: routineId } }),

  routines: () => request<Routine[]>("/api/routines"),
  routine: (id: number) => request<Routine>(`/api/routines/${id}`),
  createRoutine: (body: RoutineBody) =>
    request<Routine>("/api/routines", { method: "POST", body }),
  updateRoutine: (id: number, body: RoutineBody) =>
    request<Routine>(`/api/routines/${id}`, { method: "PATCH", body }),
  deleteRoutine: (id: number) => request<void>(`/api/routines/${id}`, { method: "DELETE" }),

  routineShares: (routineId: number) => request<RoutineShare[]>(`/api/routines/${routineId}/shares`),
  createRoutineShare: (routineId: number) =>
    request<RoutineShare>(`/api/routines/${routineId}/shares`, { method: "POST" }),
  revokeRoutineShare: (id: number) => request<void>(`/api/routine-shares/${id}`, { method: "DELETE" }),
  /** A shared link's routine; works signed out. 404 when the link isn't active. */
  sharedRoutine: (token: string) =>
    request<SharedRoutine>(`/api/shared-routines/${encodeURIComponent(token)}`),
  /** Copies it into this account; `already` when it was there before. */
  addSharedRoutine: (token: string) =>
    request<{ routine: Routine; already: boolean }>(
      `/api/shared-routines/${encodeURIComponent(token)}/add`,
      { method: "POST" },
    ),

  /** A Stripe Checkout page for Pro; the app sends the browser there. */
  checkout: (interval: "month" | "year") =>
    request<{ url: string }>("/api/billing/checkout", { method: "POST", body: { interval } }),
  /** Stripe's billing portal: change plan, card, cancel, invoices. */
  portal: () => request<{ url: string }>("/api/billing/portal", { method: "POST" }),
};

/** Sends one queued entry for the outbox, reporting failures instead of throwing. */
export async function sendQueued(item: QueuedLog): Promise<SendResult> {
  try {
    return { ok: true, entry: await api.addLog(item.exercise_id, item.body) };
  } catch (e) {
    const status = e instanceof ApiError ? e.status : 0;
    return { ok: false, status, message: (e as Error).message };
  }
}
