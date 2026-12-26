// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { scrollUpBeforeLeaving } from "./leave-screen";

const at = (path: string) => ({ path });
let frames: FrameRequestCallback[];
const scrollTo = vi.fn();
const setScroll = (y: number) => vi.stubGlobal("scrollY", y);

beforeEach(() => {
  frames = [];
  scrollTo.mockClear();
  vi.useFakeTimers();
  vi.stubGlobal("scrollTo", scrollTo);
  vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => frames.push(f));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test("a scrolled screen goes to the top and waits two frames before it's swapped", async () => {
  setScroll(548);
  const done = vi.fn();
  void scrollUpBeforeLeaving(at("/"), at("/exercise/34")).then(done);
  expect(scrollTo).toHaveBeenCalledWith(0, 0);
  for (let i = 0; i < 2; i++) {
    await Promise.resolve();
    expect(done).not.toHaveBeenCalled();
    frames.shift()!(0);
  }
  await vi.advanceTimersByTimeAsync(0);
  expect(done).toHaveBeenCalled();
});

test("no frames (the app is hidden): it moves on anyway", async () => {
  setScroll(548);
  const done = vi.fn();
  void scrollUpBeforeLeaving(at("/"), at("/exercise/34")).then(done);
  await vi.advanceTimersByTimeAsync(100);
  expect(done).toHaveBeenCalled();
});

test("nothing to do at the top, or when only the query changes", async () => {
  setScroll(0);
  await scrollUpBeforeLeaving(at("/"), at("/exercise/34"));
  setScroll(548);
  await scrollUpBeforeLeaving(at("/"), at("/"));
  expect(scrollTo).not.toHaveBeenCalled();
});
