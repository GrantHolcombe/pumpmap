// @vitest-environment happy-dom
import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AlertSupport } from "../lib/push";
import RestAlertSettings from "./RestAlertSettings.vue";

const push = vi.hoisted(() => ({ key: null as unknown as { value: string | null }, support: "yes" as string | null, on: null as unknown as { value: boolean }, turnOn: vi.fn(), turnOff: vi.fn() }));
vi.mock("../lib/push", async () => {
  const { ref } = await import("vue");
  push.on = ref(false);
  push.key = ref("key");
  return {
    currentSupport: () => (push.key.value ? push.support : null) as AlertSupport,
    restAlertOn: () => push.on.value,
    turnOnAlert: push.turnOn,
    turnOffAlert: push.turnOff,
  };
});

beforeEach(() => {
  push.support = "yes";
  push.on.value = false;
  push.key.value = "key";
  push.turnOn.mockReset().mockImplementation(async () => (push.on.value = true));
  push.turnOff.mockReset().mockImplementation(async () => (push.on.value = false));
});

describe("the locked-phone alert in Settings", () => {
  it("switches on and off", async () => {
    const w = mount(RestAlertSettings);
    const toggle = w.get('[role="switch"]');
    expect(toggle.attributes("aria-checked")).toBe("false");
    await toggle.trigger("click");
    await flushPromises();
    expect(toggle.attributes("aria-checked")).toBe("true");
    await toggle.trigger("click");
    await flushPromises();
    expect(toggle.attributes("aria-checked")).toBe("false");
    expect(push.turnOff).toHaveBeenCalledOnce();
  });

  it("explains what to do after a no", async () => {
    push.turnOn.mockImplementation(async () => {
      push.support = "blocked";
      return false;
    });
    const w = mount(RestAlertSettings);
    await w.get('[role="switch"]').trigger("click");
    await flushPromises();
    expect(w.find('[role="switch"]').exists()).toBe(false);
    expect(w.text()).toContain("Notifications are blocked");
  });

  it("says what went wrong and stays off", async () => {
    push.turnOn.mockRejectedValue(new Error("Can't reach the server."));
    const w = mount(RestAlertSettings);
    await w.get('[role="switch"]').trigger("click");
    await flushPromises();
    expect(w.get('[role="alert"]').text()).toBe("Can't reach the server.");
    expect(w.get('[role="switch"]').attributes("aria-checked")).toBe("false");
  });

  it("tells iPhone browsers to add the app first", () => {
    push.support = "install";
    const w = mount(RestAlertSettings);
    expect(w.find('[role="switch"]').exists()).toBe(false);
    expect(w.text()).toContain("Home Screen");
    expect(w.get("a").attributes("href")).toBe("/help/install/#iphone");
  });

  it("appears when the account's details arrive after Settings opened", async () => {
    push.key.value = null; // a session saved before the update has no push_key
    const w = mount(RestAlertSettings);
    expect(w.find('[role="switch"]').exists()).toBe(false);
    push.key.value = "key";
    await w.vm.$nextTick();
    expect(w.find('[role="switch"]').exists()).toBe(true);
  });

  it("isn't there until the API is set up", () => {
    push.support = null;
    expect(mount(RestAlertSettings).text()).toBe("");
  });
});
