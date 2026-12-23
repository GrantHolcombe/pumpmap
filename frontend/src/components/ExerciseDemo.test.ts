// @vitest-environment happy-dom
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEMOS } from "../lib/demos";
import { session } from "../lib/session";
import ExerciseDemo from "./ExerciseDemo.vue";

// The real renderer needs WebGL; these tests check the component around it.
const stage = {
  render: vi.fn(),
  snapshot: vi.fn((t: number) => `data:image/png;base64,${t}`),
  setView: vi.fn(),
  setColors: vi.fn(),
  resize: vi.fn(),
  dispose: vi.fn(),
};
const createStage = vi.fn(async () => stage);
const warm = vi.fn(async () => {});
vi.mock("../lib/mannequin", () => ({ createStage: (...a: unknown[]) => createStage(...(a as [])), warm: () => warm() }));
const support = vi.hoisted(() => ({ webgl2: true, report: vi.fn() }));
vi.mock("../lib/demo-support", async (original) => ({
  ...(await original<typeof import("../lib/demo-support")>()),
  hasWebGL2: () => support.webgl2,
  reportDemo: support.report,
}));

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
    warm.mockImplementation(async () => {});
    support.webgl2 = true;
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frames.push(cb));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  const run = (now: number) => frames.splice(0).forEach((cb) => cb(now));
  const lastT = () => stage.render.mock.calls.at(-1)![0] as number;

  it("holds its space with a loader until the mannequin is ready", async () => {
    motion(false);
    let ready!: (s: typeof stage) => void;
    createStage.mockImplementationOnce(() => new Promise((r) => (ready = r)));
    const w = mount(ExerciseDemo, { props: { demo, exerciseId: 1 } });
    await flushPromises();
    expect(w.get("[role=status]").text()).toContain("Loading the demo");
    expect(w.get("button[aria-label='Pause the demo']").attributes("disabled")).toBeDefined();
    ready(stage);
    await flushPromises();
    expect(w.find("[role=status]").exists()).toBe(false);
    expect(support.report.mock.calls).toEqual([["shown"]]);
    expect(w.get("button[aria-label='Pause the demo']").attributes("disabled")).toBeUndefined();
  });

  it("offers the review checkbox to beta testers only, and only while the demo shows", async () => {
    motion(false);
    const global = { stubs: { DemoFlag: true } };
    const show = async (beta: boolean) => {
      const flag = beta ? { flagged: false, note: null } : null; // the API sends none to others
      const w = mount(ExerciseDemo, { props: { demo, exerciseId: 7, flag }, global });
      const before = w.findComponent({ name: "DemoFlag" }).exists();
      await flushPromises();
      return { before, flag: w.findComponent({ name: "DemoFlag" }), w };
    };
    expect((await show(false)).flag.exists()).toBe(false);
    const { before, flag, w } = await show(true);
    expect(before).toBe(false); // still loading
    expect(flag.props()).toMatchObject({ exerciseId: 7, view: "threeQuarter" });
    await w.get("button[aria-label='Side view']").trigger("click");
    expect(flag.props("view")).toBe("side");
    support.webgl2 = false;
    expect((await show(true)).flag.exists()).toBe(false);
  });

  it("switches between front, side, back and three-quarter views, three-quarter first", async () => {
    motion(false);
    const w = mount(ExerciseDemo, { props: { demo, exerciseId: 1 } });
    await flushPromises();
    const group = w.get("[role=group][aria-label='Demo view']");
    const buttons = group.findAll("button");
    expect(buttons.map((b) => b.text())).toEqual(["Front", "Side", "Back", "¾"]);
    expect(buttons[2]!.attributes("aria-label")).toBe("Back view");
    expect(buttons[3]!.attributes("aria-label")).toBe("Three-quarter view");
    expect(buttons[3]!.attributes("aria-pressed")).toBe("true");
    expect(stage.setView).toHaveBeenLastCalledWith("threeQuarter");

    await buttons[1]!.trigger("click");
    expect(stage.setView).toHaveBeenLastCalledWith("side");
    expect(buttons[1]!.attributes("aria-pressed")).toBe("true");
    expect(buttons[3]!.attributes("aria-pressed")).toBe("false");
    expect(stage.render).toHaveBeenCalled(); // redrawn, even while paused
    await buttons[2]!.trigger("click");
    expect(stage.setView).toHaveBeenLastCalledWith("back");
  });

  it("loops the rep, and a tap pauses and plays it", async () => {
    motion(false);
    const muscles = { primary: ["chest" as const], secondary: ["triceps" as const] };
    const w = mount(ExerciseDemo, { props: { demo, muscles, exerciseId: 1 } });
    await flushPromises();
    // The exercise's muscles go to the renderer, to glow in the accent colour.
    expect(createStage).toHaveBeenCalledWith(
      expect.any(HTMLCanvasElement),
      demo,
      expect.objectContaining({ muscle: expect.any(String) }),
      muscles,
      "shoulders",
    );
    const button = w.get("button.play");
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

  it("draws the build picked in Settings > Body map figure", async () => {
    motion(false);
    session.user = { id: 1, email: "a@example.com", unit: "lb", body_shape: "hips" };
    try {
      mount(ExerciseDemo, { props: { demo, exerciseId: 1 } });
      await flushPromises();
      expect((createStage.mock.calls.at(-1) as unknown[])[4]).toBe("hips");
    } finally {
      session.user = null;
    }
  });

  it("shows start and end side by side, still, with reduced motion", async () => {
    motion(true);
    const w = mount(ExerciseDemo, { props: { demo, exerciseId: 1 } });
    await flushPromises();
    expect(w.find("button.play").exists()).toBe(false);
    const imgs = w.findAll("img");
    expect(imgs.map((i) => i.attributes("src"))).toEqual(["data:image/png;base64,0", "data:image/png;base64,1"]);
    expect(imgs.every((i) => i.attributes("alt") === "")).toBe(true);
    expect(frames).toHaveLength(0); // no loop
    // Another view: new stills.
    stage.snapshot.mockClear();
    await w.get("button[aria-label='Front view']").trigger("click");
    expect(stage.snapshot).toHaveBeenCalledTimes(2);
  });

  describe("when it can't be shown", () => {
    const muscles = { primary: ["quadriceps" as const], secondary: ["glutes" as const, "calves" as const] };
    const failed = async () => {
      motion(false);
      const w = mount(ExerciseDemo, { props: { demo, muscles, exerciseId: 1 } });
      await vi.dynamicImportSettled();
      await flushPromises();
      return w;
    };
    const retry = (w: Awaited<ReturnType<typeof failed>>) => w.findAll("button").find((b) => b.text() === "Try again");

    it("without 3D: says why, shows the muscles instead, and downloads nothing", async () => {
      support.webgl2 = false;
      const w = await failed();
      expect(w.get("[role=status]").text()).toBe("Your device or its settings can't show the 3D demo.");
      expect(w.find(".body-map").exists()).toBe(true);
      expect(w.get("figcaption").text()).toBe("Works: Quads. Also: Glutes, Calves");
      expect(retry(w)).toBeUndefined();
      expect(warm).not.toHaveBeenCalled();
      expect(support.report.mock.calls).toEqual([["no-3d"]]);
    });

    it("a failed download can be tried again", async () => {
      warm.mockRejectedValueOnce(new TypeError("Failed to fetch"));
      const w = await failed();
      expect(w.get("[role=status]").text()).toContain("didn't download");
      expect(w.find(".body-map").exists()).toBe(false);
      await retry(w)!.trigger("click");
      await flushPromises();
      expect(w.get("button.play").attributes("disabled")).toBeUndefined();
      expect(support.report.mock.calls).toEqual([["download"], ["shown"]]);
    });

    it("offline before the first time: says so, and reports nothing", async () => {
      vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
      warm.mockRejectedValueOnce(new TypeError("Failed to fetch"));
      const w = await failed();
      expect(w.get("[role=status]").text()).toContain("needs a connection the first time");
      expect(retry(w)).toBeDefined();
      expect(support.report).not.toHaveBeenCalled();
    });

    it("tells a browser that's too old from one that broke while drawing", async () => {
      warm.mockRejectedValueOnce(new SyntaxError("Unexpected token '{'"));
      const old = await failed();
      expect(old.get("[role=status]").text()).toContain("too old");
      expect(retry(old)).toBeUndefined();
      createStage.mockRejectedValueOnce(new Error("context lost"));
      const broke = await failed();
      expect(broke.get("[role=status]").text()).toContain("stopped working");
      expect(broke.find("canvas").exists()).toBe(false);
      expect(retry(broke)).toBeDefined();
      expect(support.report.mock.calls).toEqual([["unreadable"], ["other"]]);
    });
  });

  it("stops and lets go of the GPU when it goes away", async () => {
    motion(false);
    const w = mount(ExerciseDemo, { props: { demo, exerciseId: 1 } });
    await flushPromises();
    w.unmount();
    expect(cancelAnimationFrame).toHaveBeenCalled();
    expect(stage.dispose).toHaveBeenCalled();
  });
});
