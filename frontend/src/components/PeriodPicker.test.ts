// @vitest-environment happy-dom
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import type { PeriodView } from "../lib/periods";
import PeriodPicker from "./PeriodPicker.vue";

const NOW = "2026-12-28";
function picker(first: string) {
  const w = mount(PeriodPicker, {
    props: {
      first,
      now: NOW,
      view: "month" as PeriodView,
      day: NOW,
      "onUpdate:view": (view) => w.setProps({ view }),
      "onUpdate:day": (day) => w.setProps({ day }),
    },
  });
  const button = (name: string) => w.findAll("button").find((b) => (b.attributes("aria-label") ?? b.text()) === name)!;
  const label = () => w.find(".period-label").text();
  return { button, label };
}

describe("PeriodPicker", () => {
  it("steps back to the first period with something in it, and forward to the current one", async () => {
    const { button, label } = picker("2026-11-30");
    expect(label()).toContain("This month");
    expect(button("Next month").attributes("disabled")).toBeDefined();
    await button("Previous month").trigger("click");
    expect(label()).toBe("November 2026");
    expect(button("Previous month").attributes("disabled")).toBeDefined();
    await button("Next month").trigger("click");
    expect(label()).toContain("This month");
  });

  it("stays around the same dates when the view changes", async () => {
    const { button, label } = picker("2025-01-01");
    await button("Previous month").trigger("click");
    await button("Week").trigger("click");
    expect(label()).toBe("Nov 30 – Dec 6");
    await button("Month").trigger("click");
    expect(label()).toBe("November 2026");
    await button("Year").trigger("click");
    expect(label()).toContain("This year");
  });
});
