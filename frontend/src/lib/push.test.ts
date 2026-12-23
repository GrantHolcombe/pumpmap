// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./api";
import { toBase64url } from "./passkeys";
import {
  alertSupport,
  follow,
  refreshAlert,
  resetFollow,
  restAlert,
  restAlertOn,
  RETRY_MS,
  startRestAlerts,
  turnOffAlert,
  turnOnAlert,
  wantedEnd,
} from "./push";
import { addRest, clearRest, setRestEffects, startRest } from "./rest";
import { session } from "./session";

const calls = vi.hoisted(() => ({
  addPushDevice: vi.fn(),
  removePushDevice: vi.fn(),
  setPushRest: vi.fn(),
}));
vi.mock("./api", async (original) => ({ ...(await original<typeof import("./api")>()), api: calls }));

const KEY = toBase64url(new Uint8Array([4, 1, 2, 3]));
const OLD_KEY = toBase64url(new Uint8Array([4, 9, 9, 9]));

/** A browser's push subscription, made with `key`. */
const made = (endpoint: string, key = KEY) => ({
  endpoint,
  options: { applicationServerKey: Uint8Array.from(atob(key), (c) => c.charCodeAt(0)).buffer },
  unsubscribe: vi.fn(async () => true),
});

const push = { getSubscription: vi.fn(), subscribe: vi.fn() };
const shown = { close: vi.fn() };
const worker = { active: {}, pushManager: push, getNotifications: vi.fn(async () => [shown]) };
const permission = { value: "granted" as NotificationPermission };

let visible: DocumentVisibilityState = "visible";
const screen = (state: DocumentVisibilityState) => {
  visible = state;
  document.dispatchEvent(new Event("visibilitychange"));
};

/** Lets the requests that are out finish. */
const settle = () => vi.advanceTimersByTimeAsync(0);
const told = () => calls.setPushRest.mock.calls.map(([, seconds]) => (seconds === null ? null : Math.round(seconds)));

Object.defineProperty(document, "visibilityState", { get: () => visible });
Object.defineProperty(navigator, "serviceWorker", { value: { getRegistration: async () => worker } });
vi.stubGlobal("Notification", {
  get permission() {
    return permission.value;
  },
  requestPermission: async () => permission.value,
});

const turnedOn = () => (restAlert.saved = { user: 1, endpoint: "https://push/a" });

let started = false;
beforeEach(async () => {
  vi.useFakeTimers({ now: new Date("2026-12-22T18:00:00Z") });
  setRestEffects({ started() {}, resumed() {}, done() {}, stopped() {} });
  visible = "visible";
  permission.value = "granted";
  restAlert.saved = null;
  session.token = "t";
  session.user = { id: 1, email: "a@b.c", unit: "lb", push_key: KEY };
  push.getSubscription.mockResolvedValue(null);
  push.subscribe.mockResolvedValue(made("https://push/a"));
  if (!started) startRestAlerts();
  started = true;
  await settle();
  resetFollow();
  Object.values(calls).forEach((f) => f.mockReset().mockResolvedValue(undefined));
});
afterEach(async () => {
  clearRest();
  await settle();
  vi.useRealTimers();
});

describe("what Settings offers", () => {
  const env = { key: KEY, ios: false, standalone: false, push: true, permission: "default" as const };
  it("hides it until the API is set up", () => {
    expect(alertSupport({ ...env, key: null })).toBeNull();
    expect(alertSupport({ ...env, key: undefined })).toBeNull(); // sessions saved before it
  });
  it("sends iPhone browsers to the Home Screen first", () => {
    expect(alertSupport({ ...env, ios: true, push: false })).toBe("install");
    expect(alertSupport({ ...env, ios: true, standalone: true })).toBe("yes");
  });
  it("says when it's blocked or can't work", () => {
    expect(alertSupport({ ...env, permission: "denied" })).toBe("blocked");
    expect(alertSupport({ ...env, push: false })).toBe("no");
    expect(alertSupport(env)).toBe("yes");
  });
});

describe("turning it on and off", () => {
  it("subscribes this browser and tells the API", async () => {
    expect(await turnOnAlert()).toBe(true);
    expect(push.subscribe).toHaveBeenCalledWith(expect.objectContaining({ userVisibleOnly: true }));
    expect(calls.addPushDevice).toHaveBeenCalledWith("https://push/a");
    expect(restAlertOn()).toBe(true);
  });

  it("stays off when they say no", async () => {
    permission.value = "denied";
    expect(await turnOnAlert()).toBe(false);
    expect(calls.addPushDevice).not.toHaveBeenCalled();
    expect(restAlertOn()).toBe(false);
  });

  it("stays off when the API can't be told", async () => {
    calls.addPushDevice.mockRejectedValue(new ApiError(0, "offline"));
    await expect(turnOnAlert()).rejects.toThrow("offline");
    expect(restAlertOn()).toBe(false);
  });

  it("turns off even with no signal", async () => {
    turnedOn();
    const sub = made("https://push/a");
    push.getSubscription.mockResolvedValue(sub);
    calls.removePushDevice.mockRejectedValue(new ApiError(0, "offline"));
    await turnOffAlert();
    expect(sub.unsubscribe).toHaveBeenCalled();
    expect(calls.removePushDevice).toHaveBeenCalledWith("https://push/a");
    expect(restAlertOn()).toBe(false);
  });

  it("is off for the next person who signs in here", () => {
    turnedOn();
    session.user = { ...session.user!, id: 2 };
    expect(restAlertOn()).toBe(false);
  });

  it("subscribes again when our key was replaced", async () => {
    turnedOn();
    const old = made("https://push/a", OLD_KEY);
    push.getSubscription.mockResolvedValue(old);
    push.subscribe.mockResolvedValue(made("https://push/b"));
    await refreshAlert();
    expect(old.unsubscribe).toHaveBeenCalled();
    expect(calls.addPushDevice).toHaveBeenCalledWith("https://push/b");
    expect(restAlert.saved?.endpoint).toBe("https://push/b");
  });

  it("at app start: leaves a good subscription alone, turns off if permission is gone", async () => {
    turnedOn();
    push.getSubscription.mockResolvedValue(made("https://push/a"));
    await refreshAlert();
    expect(calls.addPushDevice).not.toHaveBeenCalled();
    permission.value = "denied";
    await refreshAlert();
    expect(restAlertOn()).toBe(false);
  });
});

// The app-start check can still be out when Settings' switch is tapped, and must not undo the tap.
describe("turned off while a refresh is out", () => {
  /** A browser that has lost its subscription: subscribing makes a new one at /b. */
  function browser() {
    let current: ReturnType<typeof made> | null = null;
    push.getSubscription.mockImplementation(async () => current);
    push.subscribe.mockImplementation(async () => {
      current = made("https://push/b");
      current.unsubscribe.mockImplementation(async () => ((current = null), true));
      return current;
    });
    return { subscribed: () => current !== null };
  }
  /** Devices the API has, told in the order requests arrive. */
  function devices() {
    const known = new Set(["https://push/a"]);
    calls.addPushDevice.mockImplementation(async (e: string) => void known.add(e));
    calls.removePushDevice.mockImplementation(async (e: string) => void known.delete(e));
    return known;
  }
  /** Holds the next call to `fn` until released, then does what it would have done. */
  function hold(fn: ReturnType<typeof vi.fn>) {
    const real = fn.getMockImplementation() as (...args: unknown[]) => unknown;
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    fn.mockImplementationOnce(async (...args: unknown[]) => {
      await held;
      return real(...args);
    });
    return () => release();
  }

  it.each([
    ["looking for the subscription", push.getSubscription],
    ["subscribing", push.subscribe],
    ["telling the API", calls.addPushDevice],
  ])("while it's %s: stays off, with nothing left behind", async (_, step) => {
    turnedOn();
    const phone = browser();
    const known = devices();
    const release = hold(step);
    const refresh = refreshAlert();
    await settle();
    const off = turnOffAlert();
    expect(restAlertOn()).toBe(false); // at once, not when the refresh is done
    await settle();
    release();
    await Promise.all([refresh, off]);
    expect(restAlertOn()).toBe(false);
    expect(phone.subscribed()).toBe(false);
    expect([...known]).toEqual([]);
  });

  it("turns off when the refresh fails too", async () => {
    turnedOn();
    const phone = browser();
    calls.addPushDevice.mockRejectedValue(new ApiError(0, "offline"));
    const refresh = refreshAlert().catch(() => {});
    await Promise.all([refresh, turnOffAlert()]);
    expect(restAlertOn()).toBe(false);
    expect(phone.subscribed()).toBe(false);
  });

  it("doesn't sign the device up for someone else who signed in meanwhile", async () => {
    turnedOn();
    browser();
    const release = hold(push.subscribe);
    const refresh = refreshAlert();
    await settle();
    session.user = { ...session.user!, id: 2 };
    release();
    await refresh;
    expect(calls.addPushDevice).not.toHaveBeenCalled();
    expect(restAlertOn()).toBe(false);
  });
});

describe("following the timer", () => {
  it("knows which rest needs an alert", () => {
    expect(wantedEnd(null, 0, false)).toBeNull();
    expect(wantedEnd(60_000, 0, true)).toBe(60_000);
    expect(wantedEnd(60_000, 57_000, true)).toBeNull(); // on screen, about to beep
    expect(wantedEnd(60_000, 57_000, false)).toBe(60_000);
    expect(wantedEnd(60_000, 60_000, false)).toBeNull();
  });

  it("says nothing while the alert is off", async () => {
    startRest(90);
    await settle();
    expect(calls.setPushRest).not.toHaveBeenCalled();
  });

  it("start, +30 s, clear", async () => {
    turnedOn();
    startRest(90);
    await settle();
    addRest();
    await settle();
    clearRest();
    await settle();
    expect(told()).toEqual([90, 120, null]);
  });

  it("phone locked through the end: the alert is left to go", async () => {
    turnedOn();
    startRest(90);
    await settle();
    screen("hidden");
    await vi.advanceTimersByTimeAsync(95_000);
    screen("visible");
    await settle();
    expect(told()).toEqual([90]);
    expect(shown.close).toHaveBeenCalled(); // back in the app: the notification goes away
  });

  it("app on screen: called off just before the end, put back if the phone locks", async () => {
    turnedOn();
    startRest(30);
    await vi.advanceTimersByTimeAsync(27_500);
    expect(told()).toEqual([30, null]);
    screen("hidden");
    await settle();
    expect(told()).toEqual([30, null, 3]);
  });

  it("one request at a time, ending on the latest", async () => {
    turnedOn();
    let finish = () => {};
    calls.setPushRest.mockImplementationOnce(() => new Promise<void>((resolve) => (finish = resolve)));
    startRest(90);
    addRest();
    addRest();
    await settle();
    expect(told()).toEqual([90]);
    finish();
    await settle();
    expect(told()).toEqual([90, 150]);
  });

  it("no signal: tries again after a pause, or as soon as it's back", async () => {
    turnedOn();
    calls.setPushRest.mockRejectedValueOnce(new ApiError(0, "offline")).mockRejectedValueOnce(new ApiError(0, "offline"));
    startRest(90);
    await vi.advanceTimersByTimeAsync(RETRY_MS - 1000);
    expect(calls.setPushRest).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1500);
    expect(calls.setPushRest).toHaveBeenCalledTimes(2);
    window.dispatchEvent(new Event("online"));
    await settle();
    expect(calls.setPushRest).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(calls.setPushRest).toHaveBeenCalledTimes(3); // got through: done
  });

  it("signs the device up again when the API forgot it", async () => {
    turnedOn();
    calls.setPushRest.mockRejectedValueOnce(new ApiError(404, "off"));
    startRest(90);
    await settle();
    expect(calls.addPushDevice).toHaveBeenCalledWith("https://push/a");
    expect(told()).toEqual([90, 90]);
  });

  it("nothing to say when they already match", async () => {
    turnedOn();
    await follow(true);
    expect(calls.setPushRest).not.toHaveBeenCalled();
  });
});

describe("the service worker's part (public/push-sw.js)", () => {
  const load = (clients: object) => {
    const handlers: Record<string, (event: object) => void> = {};
    const showNotification = vi.fn(async () => {});
    const self = {
      addEventListener: (type: string, handler: (event: object) => void) => (handlers[type] = handler),
      registration: { showNotification },
      clients,
    };
    new Function("self", readFileSync("public/push-sw.js", "utf8"))(self);
    const fire = async (type: string, event: object = {}) => {
      let done: Promise<unknown> | undefined;
      handlers[type]!({ ...event, waitUntil: (p: Promise<unknown>) => (done = p) });
      await done;
    };
    return { fire, showNotification };
  };

  it("always shows a notification, even for an empty push", async () => {
    const sw = load({});
    await sw.fire("push", { data: null });
    expect(sw.showNotification).toHaveBeenCalledWith("Rest done", expect.objectContaining({ tag: "rest" }));
  });

  it("a tap goes back to the open app, or opens it", async () => {
    const focus = vi.fn();
    const openWindow = vi.fn();
    const notification = { close: vi.fn() };
    await load({ matchAll: async () => [{ focus }], openWindow }).fire("notificationclick", { notification });
    expect(focus).toHaveBeenCalled();
    expect(openWindow).not.toHaveBeenCalled();
    await load({ matchAll: async () => [], openWindow }).fire("notificationclick", { notification });
    expect(openWindow).toHaveBeenCalledWith("/");
    expect(notification.close).toHaveBeenCalledTimes(2);
  });
});
