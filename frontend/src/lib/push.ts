// The rest alert on a locked phone. A locked phone stops the app's countdown, so while a rest is
// running the API holds a copy of when it ends and sends a push then (backend/app/push.py); the
// service worker shows it (public/push-sw.js).
//
// It's a switch per device (Settings), because the browser asks for permission per device. The
// timer never depends on it: with no signal the countdown and the beep work as before, and only
// the locked-phone alert is lost.
//
// `follow` keeps the API in step with the timer: it compares the rest we want an alert for with
// the one the API was last told about, and sends the difference, one request at a time so a
// quick start / +30 s / clear can't arrive out of order. With the app on screen the beep is
// enough, so the alert is called off just before the end, and put back if the phone locks.
import { reactive, watch } from "vue";
import { api, ApiError } from "./api";
import { isIOS, isStandalone } from "./install";
import { fromBase64url, toBase64url } from "./passkeys";
import { rest } from "./rest";
import { session } from "./session";

const KEY = "pumpmap.rest-alert";
/** On screen, the alert is called off this long before the rest ends. */
export const CALL_OFF_MS = 3000;
/** After a failed request (no signal), wait this long before the next try. */
export const RETRY_MS = 5000;

/** The device's subscription, and whose account it was turned on for. */
interface Saved {
  user: number;
  endpoint: string;
}

function load(): Saved | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Saved | null;
    if (saved && typeof saved.endpoint === "string" && typeof saved.user === "number") return saved;
  } catch {
    // No storage, or something else in it: off.
  }
  return null;
}

export const restAlert = reactive({ saved: load() });

function save(saved: Saved | null) {
  restAlert.saved = saved;
  try {
    if (saved) localStorage.setItem(KEY, JSON.stringify(saved));
    else localStorage.removeItem(KEY);
  } catch {
    // Not fatal: the switch is off after a reload.
  }
}

/** The endpoint to use, if the alert is on here for the person signed in. */
const endpoint = () =>
  restAlert.saved && session.token && restAlert.saved.user === session.user?.id ? restAlert.saved.endpoint : null;

export const restAlertOn = () => endpoint() !== null;

// ---- Turning it on and off ----

/** What Settings can offer here: the switch, or why not. Null hides it (not set up on the API). */
export type AlertSupport = "yes" | "install" | "blocked" | "no" | null;

/** Pure, for tests. iPhones have push only in an app added to the Home Screen. */
export function alertSupport(env: {
  key: string | null | undefined;
  ios: boolean;
  standalone: boolean;
  push: boolean;
  permission: NotificationPermission;
}): AlertSupport {
  if (!env.key) return null;
  if (env.ios && !env.standalone) return "install";
  if (!env.push) return "no";
  return env.permission === "denied" ? "blocked" : "yes";
}

export const currentSupport = () =>
  alertSupport({
    key: session.user?.push_key,
    ios: isIOS(),
    standalone: isStandalone(),
    push: "serviceWorker" in navigator && "PushManager" in window && "Notification" in window,
    permission: "Notification" in window ? Notification.permission : "default",
  });

/** This browser's subscription for the API's current key, made if there isn't one. */
async function subscription(key: string): Promise<PushSubscription> {
  const worker = await navigator.serviceWorker.getRegistration();
  if (!worker?.active) throw new Error("PumpMap is still installing. Try again in a moment.");
  const existing = await worker.pushManager.getSubscription();
  if (existing) {
    const used = existing.options.applicationServerKey;
    if (used && toBase64url(used) === key) return existing;
    await existing.unsubscribe(); // made with a key we've since replaced
  }
  return worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromBase64url(key) });
}

/** Turns the alert on for this device. Call it from a tap: the browser asks for permission.
 *  False if they said no. */
export async function turnOnAlert(): Promise<boolean> {
  const { user } = session;
  if (!user?.push_key) return false;
  if ((await Notification.requestPermission()) !== "granted") return false;
  const made = await subscription(user.push_key);
  await api.addPushDevice(made.endpoint);
  save({ user: user.id, endpoint: made.endpoint });
  return true;
}

/** Turns it off for this device, here first so it's off even if the API can't be reached (its
 *  copy is dropped the next time it tries to send). A refresh that's out can still make a new
 *  subscription, so let it finish before dropping what this browser and the API have. */
export async function turnOffAlert(): Promise<void> {
  const old = endpoint();
  save(null);
  told = null;
  await refreshing;
  const worker = await navigator.serviceWorker?.getRegistration();
  const made = await worker?.pushManager?.getSubscription();
  const known = new Set([old, made?.endpoint].filter((e) => e != null));
  await Promise.allSettled([made?.unsubscribe(), ...[...known].map((e) => api.removePushDevice(e))]);
}

/** Browsers replace a subscription now and then, and permission can be taken back in the phone's
 *  settings, so check once at app start (and when the API doesn't know this device). */
export function refreshAlert(force = false): Promise<void> {
  // One at a time, so turnOffAlert has only the last one to wait for.
  const run = refreshing.then(() => refresh(force));
  refreshing = run.catch(() => {});
  return run;
}

/** Settles, never rejects, once no refresh is out. */
let refreshing: Promise<void> = Promise.resolve();

async function refresh(force: boolean): Promise<void> {
  const was = restAlert.saved;
  const old = endpoint();
  const { user } = session;
  if (!old || !user?.push_key) return;
  if (!("Notification" in window) || Notification.permission !== "granted") {
    save(null);
    return;
  }
  const made = await subscription(user.push_key);
  // Turned off, or someone else signed in, while we waited: leave it that way.
  if (restAlert.saved !== was || endpoint() !== old) return;
  if (made.endpoint === old && !force) return;
  await api.addPushDevice(made.endpoint);
  if (restAlert.saved === was) save({ user: user.id, endpoint: made.endpoint });
}

// ---- Following the timer ----

/** The rest end the API was last told about; null = none. */
let told: number | null = null;
let sending = false;
let retryAt = 0;

/** The rest end we want an alert for now, or null. Pure, for tests. */
export function wantedEnd(endsAt: number | null, now: number, onScreen: boolean): number | null {
  if (endsAt === null || endsAt <= now) return null;
  return onScreen && endsAt - now <= CALL_OFF_MS ? null : endsAt;
}

const wanted = () =>
  endpoint() ? wantedEnd(rest.endsAt, Date.now(), document.visibilityState === "visible") : null;

export async function follow(retryNow = false): Promise<void> {
  if (sending || (!retryNow && Date.now() < retryAt)) return;
  sending = true;
  try {
    // An alert whose time has passed is sent or gone: nothing to call off.
    if (told !== null && told <= Date.now()) told = null;
    // Again until they match: the timer can change while a request is out.
    for (let end = wanted(); end !== told; end = wanted()) {
      const device = endpoint();
      if (!device) break;
      await tell(device, end);
      told = end;
    }
    retryAt = 0;
  } catch {
    retryAt = Date.now() + RETRY_MS;
  } finally {
    sending = false;
  }
}

async function tell(device: string, end: number | null) {
  const seconds = end === null ? null : Math.max(0.1, (end - Date.now()) / 1000);
  try {
    await api.setPushRest(device, seconds);
  } catch (e) {
    if (!(e instanceof ApiError) || e.status !== 404) throw e;
    // The API dropped this device: sign it up again, then once more.
    if (seconds === null) return;
    await refreshAlert(true);
    const again = endpoint();
    if (again) await api.setPushRest(again, seconds);
  }
}

async function clearShown() {
  const worker = await navigator.serviceWorker?.getRegistration();
  for (const shown of (await worker?.getNotifications?.({ tag: "rest" })) ?? []) shown.close();
}

/** Called once at app start. */
export function startRestAlerts() {
  watch([() => rest.endsAt, () => rest.now, () => restAlert.saved], () => void follow(), {
    flush: "sync",
    immediate: true,
  });
  document.addEventListener("visibilitychange", () => {
    void follow(true);
    // Back in the app: the notification has done its job.
    if (document.visibilityState === "visible" && restAlertOn()) clearShown().catch(() => {});
  });
  window.addEventListener("online", () => void follow(true));
  refreshAlert().catch(() => {});
}

/** Tests: forget what the API was told. */
export function resetFollow() {
  told = null;
  sending = false;
  retryAt = 0;
}
