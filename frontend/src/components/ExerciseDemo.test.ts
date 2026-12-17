// @vitest-environment happy-dom
import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEMOS } from "../lib/demos";
import ExerciseDemo from "./ExerciseDemo.vue";

const demo = DEMOS["Back Squat"]!;

function motion(reduce: boolean) {
  window.matchMedia = vi.fn().mockReturnValue({
    matches: reduce,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }) as unknown as typeof window.matchMedia;
}

describe("ExerciseDemo", () => {
  let frames: FrameRequestCallback[] = [];
  beforeEach(() => {
    frames = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frames.push(cb));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
  });
  afterEach(() => vi.unstubAllGlobals());
  const run = (now: number) => frames.splice(0).forEach((cb) => cb(now));
  const bodyPaths = (w: ReturnType<typeof mount>) => w.findAll("path.body").map((p) => p.attributes("d")).join();

  it("loops the figure, and a tap pauses and plays it", async () => {
    motion(false);
    const w = mount(ExerciseDemo, { props: { demo, shape: "shoulders" } });
    const button = w.get("button");
    expect(button.attributes("aria-label")).toBe("Pause the demo");
    expect(w.get("svg").attributes("aria-hidden")).toBe("true");

    run(0);
    const first = bodyPaths(w);
    run(1200); // well into the move down
    await w.vm.$nextTick();
    const moved = bodyPaths(w);
    expect(moved).not.toBe(first);

    await button.trigger("click");
    expect(button.attributes("aria-label")).toBe("Play the demo");
    expect(button.attributes("aria-pressed")).toBe("true");
    run(1800);
    await w.vm.$nextTick();
    expect(bodyPaths(w)).toBe(moved); // paused: no change

    await button.trigger("click");
    run(2400);
    await w.vm.$nextTick();
    expect(bodyPaths(w)).not.toBe(moved);
  });

  it("shows start and end side by side, still, with reduced motion", () => {
    motion(true);
    const w = mount(ExerciseDemo, { props: { demo, shape: "hips" } });
    expect(w.find("button").exists()).toBe(false);
    const svgs = w.findAll("svg");
    expect(svgs).toHaveLength(2);
    expect(svgs.every((s) => s.attributes("aria-hidden") === "true")).toBe(true);
    expect(svgs[0]!.html()).not.toBe(svgs[1]!.html());
  });

  it("stops the loop when it goes away", () => {
    motion(false);
    const w = mount(ExerciseDemo, { props: { demo, shape: "shoulders" } });
    w.unmount();
    expect(cancelAnimationFrame).toHaveBeenCalled();
  });
});
