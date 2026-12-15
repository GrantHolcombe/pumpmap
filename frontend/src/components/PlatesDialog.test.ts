// @vitest-environment happy-dom
import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { session, type User } from "../lib/session";
import PlatesDialog from "./PlatesDialog.vue";

const setBar = vi.fn();
vi.mock("../lib/api", () => ({ api: { setBar: (b: string) => setBar(b) } }));

const user = (over: Partial<User> = {}): User => ({ id: 1, email: "a@example.com", unit: "lb", ...over });

function open(props: Partial<{ weight: number; working: number; unit: "lb" | "kg"; canAdd: boolean }> = {}) {
  return mount(PlatesDialog, {
    props: { open: true, weight: 225, working: 225, unit: "lb", canAdd: true, ...props },
    attachTo: document.body,
  });
}

beforeEach(() => {
  session.user = user();
  setBar.mockReset();
});

describe("PlatesDialog", () => {
  it("shows the plates per side and the warm-up ramp", async () => {
    const w = open();
    await flushPromises();
    expect(w.get(".plates-text").text()).toBe("45 × 2");
    expect(w.findAll(".plate").map((p) => p.text())).toEqual(["45", "45"]);
    expect(w.findAll(".warmups .set").map((s) => s.text())).toEqual([
      "45 × 5",
      "45 × 5",
      "90 × 5",
      "135 × 3",
      "180 × 2",
    ]);
  });

  it("uses the account's barbell, and saves a new one", async () => {
    session.user = user({ bar: "light" });
    setBar.mockResolvedValue(user({ bar: "training" }));
    const w = open({ weight: 135 });
    await flushPromises();
    expect(w.get(".plates-text").text()).toBe("45 + 5");
    await w.findAll(".segmented button").find((b) => b.text().startsWith("Training"))!.trigger("click");
    await flushPromises();
    expect(setBar).toHaveBeenCalledWith("training");
    expect(w.get(".plates-text").text()).toBe("45 + 10");
  });

  it("says when a weight can't be loaded exactly, or is under the bar", async () => {
    const w = open({ weight: 187 });
    await flushPromises();
    expect(w.text()).toContain("Can't be loaded exactly; that's 185 lb.");
    await w.setProps({ weight: 30 });
    expect(w.text()).toContain("Lighter than the 45 lb bar.");
  });

  it("Add warm-ups hands them over and closes; the guide-only variant has no button", async () => {
    const w = open();
    await flushPromises();
    await w.findAll("button").find((b) => b.text() === "Add warm-ups")!.trigger("click");
    const [sets] = w.emitted("add")![0] as [{ weight: number; kind: string }[]];
    expect(sets.map((s) => s.weight)).toEqual([45, 45, 90, 135, 180]);
    expect(sets.every((s) => s.kind === "warmup")).toBe(true);
    expect(w.emitted("close")).toHaveLength(1);

    const guide = open({ canAdd: false });
    await flushPromises();
    expect(guide.findAll("button").some((b) => b.text() === "Add warm-ups")).toBe(false);
  });
});
