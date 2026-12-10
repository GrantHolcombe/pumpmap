// @vitest-environment happy-dom
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";
import { askPro, closeUpgrade, upgrade } from "../lib/pro";
import UpgradeDialog from "./UpgradeDialog.vue";

const Stub = { template: "<div />" };

async function setup() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: "/", component: Stub },
      { path: "/pro", component: Stub },
    ],
  });
  await router.push("/");
  const w = mount(UpgradeDialog, { global: { plugins: [router] }, attachTo: document.body });
  return { w, router };
}

afterEach(closeUpgrade);

describe("UpgradeDialog", () => {
  it("stays closed until a Pro feature is tapped, then names it and the price", async () => {
    const { w } = await setup();
    expect(w.get("dialog").element.open).toBe(false);
    askPro("Routines");
    await flushPromises();
    expect(w.get("dialog").element.open).toBe(true);
    expect(w.text()).toContain("Routines are part of PumpMap Pro, from $2.99/month or $24/year.");
    expect(w.text()).toContain("Logging and your whole history stay free");
  });

  it("Not now just closes", async () => {
    const { w, router } = await setup();
    askPro("Est. 1RM and volume charts");
    await flushPromises();
    expect(w.text()).toContain("Est. 1RM and volume charts are part of");
    await w.get("button.btn:not(.btn-primary)").trigger("click");
    expect(upgrade.feature).toBeNull();
    expect(router.currentRoute.value.path).toBe("/");
  });

  it("See Pro closes and opens the Go Pro screen", async () => {
    const { w, router } = await setup();
    askPro("Routines");
    await flushPromises();
    await w.get("button.btn-primary").trigger("click");
    await flushPromises();
    expect(upgrade.feature).toBeNull();
    expect(router.currentRoute.value.path).toBe("/pro");
  });
});
