// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetWarmup, scheduleWarmup, shouldWarm } from "./demo-warmup";

const sw = { controller: {} };

describe("shouldWarm", () => {
  it("warms only when a service worker will keep the files", () => {
    expect(shouldWarm({ serviceWorker: sw })).toBe(true);
    expect(shouldWarm({ serviceWorker: {} })).toBe(false);
    expect(shouldWarm({})).toBe(false);
  });

  it("leaves data saver and very slow connections alone", () => {
    expect(shouldWarm({ serviceWorker: sw, connection: { saveData: true, effectiveType: "4g" } })).toBe(false);
    expect(shouldWarm({ serviceWorker: sw, connection: { effectiveType: "2g" } })).toBe(false);
    expect(shouldWarm({ serviceWorker: sw, connection: { effectiveType: "slow-2g" } })).toBe(false);
    expect(shouldWarm({ serviceWorker: sw, connection: { effectiveType: "3g" } })).toBe(true);
    expect(shouldWarm({ serviceWorker: sw, connection: { effectiveType: "4g" } })).toBe(true);
  });
});

describe("scheduleWarmup", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetWarmup();
  });
  afterEach(() => vi.useRealTimers());

  it("waits for the app's own start, then loads once per start", async () => {
    const load = vi.fn(async () => {});
    scheduleWarmup(load, { serviceWorker: sw });
    scheduleWarmup(load, { serviceWorker: sw });
    expect(load).not.toHaveBeenCalled();
    await vi.runAllTimersAsync();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("does nothing when it shouldn't warm", async () => {
    const load = vi.fn(async () => {});
    scheduleWarmup(load, { serviceWorker: sw, connection: { saveData: true } });
    await vi.runAllTimersAsync();
    expect(load).not.toHaveBeenCalled();
  });

  it("tries again on a later start if the fetch failed", async () => {
    const load = vi.fn(async () => Promise.reject(new Error("offline")));
    scheduleWarmup(load, { serviceWorker: sw });
    await vi.runAllTimersAsync();
    scheduleWarmup(load, { serviceWorker: sw });
    await vi.runAllTimersAsync();
    expect(load).toHaveBeenCalledTimes(2);
  });
});
