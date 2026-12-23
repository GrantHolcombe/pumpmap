import { reactive } from "vue";
import type { Unit } from "./lifting";
import type { Bar } from "./plates";

export type LogMode = "quick" | "sets";
/** The figure the body map and the exercise demos are drawn on (broader shoulders or wider hips): a
 *  display preference, used for nothing else. */
export type BodyShape = "shoulders" | "hips";

export interface User {
  id: number;
  email: string;
  unit: Unit;
  /** How a new exercise opens. Missing on sessions saved before 2026-12; read as "quick". */
  log_mode?: LogMode;
  /** Rest timer interval in seconds (Settings). Missing on older sessions; read as 120. */
  rest_seconds?: number;
  /** Settings > Body map figure. Missing on older sessions; read as "shoulders". */
  body_shape?: BodyShape;
  /** Settings > Barbell, for the plate calculator (lib/plates.ts). Missing on older sessions; read as "standard". */
  bar?: Bar;
  /** Beta testers see Settings > Beta (lib/experiments.ts). */
  beta?: boolean;
  experiments?: Record<string, string>;
  /** Free or Pro (lib/pro.ts). Missing on sessions saved before billing. */
  plan?: "free" | "pro";
  plan_source?: "stripe" | "comp" | null;
  plan_status?: string | null;
  plan_interval?: "month" | "year" | null;
  plan_renews_at?: string | null;
  plan_cancel_at_period_end?: boolean;
  /** Pro features on: a Pro plan, or billing not switched on for this account yet. */
  pro?: boolean;
  /** Custom exercises this account can add and edit; null means no limit. */
  custom_exercise_limit?: number | null;
  /** This account can buy Pro (Stripe set up and the rollout switch on). */
  billing_enabled?: boolean;
  /** What a browser subscribes to rest alerts with (lib/push.ts); null while they're not set up. */
  push_key?: string | null;
  /** Body stats are opt-in health data (lib/body-stats.ts): when this person agreed, and to
   *  which version of the wording. Null (or missing on older sessions) means off. */
  body_stats_consent_at?: string | null;
  body_stats_consent_version?: number | null;
}

const KEY = "pumpmap.session";

function load(): { token: string | null; user: User | null } {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // Private mode or blocked storage: start signed out.
  }
  return { token: null, user: null };
}

export const session = reactive(load());

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify({ token: session.token, user: session.user }));
  } catch {
    // Not fatal; the user just signs in again next time.
  }
}

// The service worker caches API reads (so the app opens with no signal). Those responses belong
// to whoever was signed in, so they're dropped whenever that changes. The catalog itself is the
// same for everyone now, but older builds kept their per-user list in "catalog", so it goes too.
const USER_CACHES = ["api", "catalog"];
function clearUserCaches() {
  if (!("caches" in globalThis)) return;
  for (const name of USER_CACHES) caches.delete(name).catch(() => {});
}

export function signIn(token: string, user: User) {
  if (session.user?.id !== user.id) clearUserCaches();
  session.token = token;
  session.user = user;
  save();
}

export function setUser(user: User) {
  session.user = user;
  save();
}

export function signOut() {
  clearUserCaches();
  session.token = null;
  session.user = null;
  save();
}
