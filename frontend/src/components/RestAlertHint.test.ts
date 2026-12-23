// @vitest-environment happy-dom
import { mount, RouterLinkStub } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearRest, setRestEffects, startRest } from "../lib/rest";
import RestAlertHint from "./RestAlertHint.vue";

const push = vi.hoisted(() => ({ support: "yes" as string | null, on: false }));
vi.mock("../lib/push", () => ({ currentSupport: () => push.support, restAlertOn: () => push.on }));

const open = () => mount(RestAlertHint, { global: { stubs: { RouterLink: RouterLinkStub } } });

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-22T18:00:00Z") });
  setRestEffects({ started() {}, resumed() {}, done() {}, stopped() {} });
  push.support = "yes";
  push.on = false;
});
afterEach(() => {
  clearRest();
  vi.useRealTimers();
});

describe("the rest alert hint", () => {
  it("shows only while a rest is running, and links to the switch", async () => {
    const w = open();
    expect(w.text()).toBe("");
    startRest(90);
    await w.vm.$nextTick();
    expect(w.text()).toContain("Turn on rest alerts in Settings");
    expect(w.getComponent(RouterLinkStub).props("to")).toBe("/settings#rest-alert");
    await vi.advanceTimersByTimeAsync(90_000);
    expect(w.text()).toBe("");
  });

  it("shows in an iPhone browser too, where Settings explains the Home Screen", () => {
    push.support = "install";
    startRest(90);
    expect(open().text()).toContain("Settings");
  });

  it.each([["on already", "yes", true], ["blocked", "blocked", false], ["not possible here", "no", false], ["not set up", null, false]])(
    "stays away when alerts are %s",
    (_, support, on) => {
      push.support = support;
      push.on = on;
      startRest(90);
      expect(open().text()).toBe("");
    },
  );
});
