// @vitest-environment happy-dom
import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { session, type User } from "../lib/session";
import BetaSettings from "./BetaSettings.vue";

const setExperiments = vi.fn();
vi.mock("../lib/api", () => ({ api: { setExperiments: (c: Record<string, string>) => setExperiments(c) } }));

const user = (more: Partial<User> = {}): User => ({ id: 1, email: "a@b.c", unit: "lb", ...more });

beforeEach(() => {
  setExperiments.mockReset();
  setExperiments.mockImplementation(async (experiments: Record<string, string>) => user({ beta: true, experiments }));
});

describe("BetaSettings", () => {
  it("is hidden from everyone who isn't in beta", () => {
    session.user = user();
    expect(mount(BetaSettings).find("section").exists()).toBe(false);
  });

  it("shows each experiment with its current variant ticked (the default to start)", () => {
    session.user = user({ beta: true, experiments: { "weight-pills": "off" } });
    const w = mount(BetaSettings);
    const checked = w.findAll<HTMLInputElement>("input:checked").map((i) => i.element.value);
    expect(checked).toEqual(["clear-fill", "off", "auto", "week"]); // after-log, weight-pills, pr-celebration, acute-window
    expect(w.text()).toContain("After logging");
    expect(w.text()).toContain("(default)");
  });

  it("saves a choice on the account, keeping the others", async () => {
    session.user = user({ beta: true, experiments: { "weight-pills": "off" } });
    const w = mount(BetaSettings);
    await w.get('input[value="confirm-card"]').setValue(true);
    await flushPromises();
    expect(setExperiments).toHaveBeenCalledWith({ "weight-pills": "off", "after-log": "confirm-card" });
    expect(session.user?.experiments).toEqual({ "weight-pills": "off", "after-log": "confirm-card" });
  });

  it("resets everything to the defaults", async () => {
    session.user = user({ beta: true, experiments: { "after-log": "clear" } });
    const w = mount(BetaSettings);
    await w.get("button.reset").trigger("click");
    await flushPromises();
    expect(setExperiments).toHaveBeenCalledWith({});
  });
});
