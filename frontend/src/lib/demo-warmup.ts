// Warm the exercise demo's cache (Grant, 2026-12-17): the demo's renderer, three.js and model
// aren't installed with the app (vite.config.ts) but cached the first time a demo opens. That
// leaves a demo never opened online blank offline (steps only). So once the app is up and the
// phone is idle, fetch them quietly into the same cache, unless the person asked to save data
// or is on a very slow connection. Nothing is drawn; the files only land in the cache.

interface Connection {
  saveData?: boolean;
  effectiveType?: string;
}

/** Worth it: a service worker will keep the files, and the connection can spare them. */
export function shouldWarm(nav: {
  serviceWorker?: { controller?: unknown };
  connection?: Connection;
}): boolean {
  if (!nav.serviceWorker?.controller) return false; // nothing would keep them for offline
  const c = nav.connection;
  if (c?.saveData) return false;
  return !c?.effectiveType || !/(^|-)2g$/.test(c.effectiveType);
}

/** Seconds after start before warming: the app's own first requests go first. */
const DELAY_MS = 5000;
let started = false;

/** Once per start, when idle. `load` fetches the files (the default: the renderer and the model). */
export function scheduleWarmup(
  load: () => Promise<unknown> = () => import("./mannequin").then((m) => m.warm()),
  nav = navigator as unknown as Parameters<typeof shouldWarm>[0],
): void {
  if (started || !shouldWarm(nav)) return;
  started = true;
  const idle = (cb: () => void) =>
    "requestIdleCallback" in window ? window.requestIdleCallback(cb, { timeout: 10_000 }) : setTimeout(cb, 0);
  setTimeout(() => idle(() => void load().catch(() => (started = false))), DELAY_MS);
}

/** For tests. */
export function resetWarmup(): void {
  started = false;
}
