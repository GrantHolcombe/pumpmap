// @vitest-environment happy-dom
import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Experiment } from "../lib/experiments";
import { session, type User } from "../lib/session";
import BetaSettings from "./BetaSettings.vue";

const setExperiments = vi.fn();
vi.mock("../lib/api", () => ({ api: { setExperiments: (c: Record<string, string>) => setExperiments(c) } }));

// The tests bring their own (made-up) experiments, so they don't depend on which are running.
const running = vi.hoisted(() => ({ list: [] as Experiment[] }));
vi.mock("../lib/experiments", async (original) => {
  const real = await original<typeof import("../lib/experiments")>();
  return {
    ...real,
    get EXPERIMENTS() {
      return running.list;
    },
    currentChoices: (c: Record<string, string> | undefined) => real.currentChoices(c, running.list),
  };
});
const TWO: Experiment[] = [
  {
    id: "home-layout",
    label: "Home layout",
    description: "How Home lists exercises.",
    variants: [
      { id: "list", label: "List" },
      { id: "grid", label: "Grid" },
    ],
    default: "list",
  },
  {
    id: "rest-sound",
    label: "Rest timer sound",
    description: "What plays when rest is up.",
    variants: [
      { id: "beep", label: "Beep" },
      { id: "buzz", label: "Vibrate only" },
    ],
    default: "beep",
  },
];

const user = (more: Partial<User> = {}): User => ({ id: 1, email: "a@b.c", unit: "lb", ...more });

beforeEach(() => {
  running.list = TWO;
  setExperiments.mockReset();
  setExperiments.mockImplementation(async (experiments: Record<string, string>) => user({ beta: true, experiments }));
});

describe("BetaSettings", () => {
  it("is hidden from everyone who isn't in beta", () => {
    session.user = user();
    expect(mount(BetaSettings).find("section").exists()).toBe(false);
  });

  it("is hidden from beta testers when no experiment is running", () => {
    running.list = [];
    session.user = user({ beta: true, experiments: { "after-log": "keep-flash" } });
    expect(mount(BetaSettings).find("section").exists()).toBe(false);
  });

  it("shows each experiment with its current variant ticked (the default to start)", () => {
    session.user = user({ beta: true, experiments: { "rest-sound": "buzz" } });
    const w = mount(BetaSettings);
    const checked = w.findAll<HTMLInputElement>("input:checked").map((i) => i.element.value);
    expect(checked).toEqual(["list", "buzz"]);
    expect(w.text()).toContain("Home layout");
    expect(w.text()).toContain("(default)");
  });

  it("saves a choice on the account, keeping the others and dropping ended ones", async () => {
    session.user = user({ beta: true, experiments: { "rest-sound": "buzz", "after-log": "keep-flash" } });
    const w = mount(BetaSettings);
    await w.get('input[value="grid"]').setValue(true);
    await flushPromises();
    expect(setExperiments).toHaveBeenCalledWith({ "rest-sound": "buzz", "home-layout": "grid" });
    expect(session.user?.experiments).toEqual({ "rest-sound": "buzz", "home-layout": "grid" });
  });

  it("resets everything to the defaults", async () => {
    session.user = user({ beta: true, experiments: { "home-layout": "grid" } });
    const w = mount(BetaSettings);
    await w.get("button.reset").trigger("click");
    await flushPromises();
    expect(setExperiments).toHaveBeenCalledWith({});
  });
});
