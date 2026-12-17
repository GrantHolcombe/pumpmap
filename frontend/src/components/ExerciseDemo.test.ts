// @vitest-environment happy-dom
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEMOS } from "../lib/demos";
import ExerciseDemo from "./ExerciseDemo.vue";

// The real renderer needs WebGL; these tests check the component around it.
const stage = {
  render: vi.fn(),
  snapshot: vi.fn((t: number) => `data:image/png;base64,${t}`),
  setColors: vi.fn(),
  resize: vi.fn(),
  dispose: vi.fn(),
};
const createStage = vi.fn(async () => stage);
vi.mock("../lib/mannequin", () => ({ createStage: (...a: unknown[]) => createStage(...(a as [])) }));

const demo = DEMOS["Back Squat"]!;

function motion(reduce: boolean) {
  window.matchMedia = vi.fn((q: string) => ({
    matches: q.includes("reduced-motion") ? reduce : false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia;
}

describe("ExerciseDemo", () => {
  let frames: FrameRequestCallback[] = [];
  beforeEach(() => {
    frames = [];
    vi.clearAllMocks();
    createStage.mockImplementation(async () => stage);
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frames.push(cb));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  });
  afterEach(() => vi.unstubAllGlobals());
  const run = (now: number) => frames.splice(0).forEach((cb) => cb(now));
  const lastT = () => stage.render.mock.calls.at(-1)![0] as number;

  it("loops the rep, and a tap pauses and plays it", async () => {
    motion(false);
    const w = mount(ExerciseDemo, { props: { demo } });
    await flushPromises();
    expect(createStage).toHaveBeenCalledWith(expect.any(HTMLCanvasElement), demo, expect.any(Object));
    const button = w.get("button");
    expect(button.attributes("aria-label")).toBe("Pause the demo");
    expect(w.get("canvas").attributes("aria-hidden")).toBe("true");

    run(0);
    run(1200); // well into the move down
    const moved = lastT();
    expect(moved).toBeGreaterThan(0);
    expect(moved).toBeLessThan(1);

    await button.trigger("click");
    expect(button.attributes("aria-label")).toBe("Play the demo");
    expect(button.attributes("aria-pressed")).toBe("true");
    run(1500);
    expect(lastT()).toBe(moved); // paused: the same frame
    expect(w.text()).toContain("Paused");

    await button.trigger("click");
    run(1800);
    expect(lastT()).not.toBe(moved);
  });

  it("shows start and end side by side, still, with reduced motion", async () => {
    motion(true);
    const w = mount(ExerciseDemo, { props: { demo } });
    await flushPromises();
    expect(w.find("button").exists()).toBe(false);
    const imgs = w.findAll("img");
    expect(imgs.map((i) => i.attributes("src"))).toEqual(["data:image/png;base64,0", "data:image/png;base64,1"]);
    expect(imgs.every((i) => i.attributes("alt") === "")).toBe(true);
    expect(frames).toHaveLength(0); // no loop
  });

  it("hides itself when the device can't draw it (the steps still show)", async () => {
    motion(false);
    createStage.mockRejectedValueOnce(new Error("no WebGL"));
    const w = mount(ExerciseDemo, { props: { demo } });
    await flushPromises();
    expect(w.html()).toBe("<!--v-if-->");
  });

  it("stops and lets go of the GPU when it goes away", async () => {
    motion(false);
    const w = mount(ExerciseDemo, { props: { demo } });
    await flushPromises();
    w.unmount();
    expect(cancelAnimationFrame).toHaveBeenCalled();
    expect(stage.dispose).toHaveBeenCalled();
  });
});
