// @vitest-environment happy-dom
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import type { SetValues } from "../lib/lifting";
import SetsEditor from "./SetsEditor.vue";

function editor(sets: SetValues[], chosen: number | null = null) {
  const wrapper = mount(SetsEditor, {
    props: {
      unit: "lb" as const,
      idPrefix: "t",
      chosen,
      onChoose: (i: number | null) => wrapper.setProps({ chosen: i }),
      modelValue: sets,
      "onUpdate:modelValue": (v: SetValues[]) => wrapper.setProps({ modelValue: v }),
    },
  });
  return wrapper;
}
const rows = (w: ReturnType<typeof editor>) => w.props("modelValue") as SetValues[];

describe("SetsEditor", () => {
  it("adds a set as a copy of the last one", async () => {
    const w = editor([{ weight: 135, reps: 8 }, { weight: 155, reps: 5 }]);
    await w.get("button.add").trigger("click");
    expect(rows(w)).toEqual([
      { weight: 135, reps: 8 },
      { weight: 155, reps: 5 },
      { weight: 155, reps: 5 },
    ]);
  });

  it("edits one set's weight and reps", async () => {
    const w = editor([{ weight: 135, reps: 8 }, { weight: 135, reps: 8 }]);
    await w.get('input[aria-label="Set 2 Weight (lb)"]').setValue("145");
    await w.get('input[aria-label="Set 2 reps"]').setValue("6");
    expect(rows(w)).toEqual([
      { weight: 135, reps: 8 },
      { weight: 145, reps: 6 },
    ]);
  });

  it("removes a set but never the last one", async () => {
    const w = editor([{ weight: 100, reps: 5 }, { weight: 110, reps: 5 }]);
    await w.get('button[aria-label="Remove set 1"]').trigger("click");
    expect(rows(w)).toEqual([{ weight: 110, reps: 5 }]);
    expect(w.get('button[aria-label="Remove set 1"]').attributes("disabled")).toBeDefined();
  });

  it("ignores an empty field while typing", async () => {
    const w = editor([{ weight: 100, reps: 5 }]);
    await w.get('input[aria-label="Set 1 reps"]').setValue("");
    expect(rows(w)).toEqual([{ weight: 100, reps: 5 }]);
  });

  describe("choosing the set quick-pick weights fill", () => {
    const three = () => [100, 110, 120].map((weight) => ({ weight, reps: 5 }));
    const chosen = (w: ReturnType<typeof editor>) => w.props("chosen");
    const number = (w: ReturnType<typeof editor>, n: number) =>
      w.get(`button[aria-label="Quick-pick weights fill set ${n}"]`);

    it("tapping a set number chooses it, and again goes back to every set", async () => {
      const w = editor(three());
      await number(w, 2).trigger("click");
      expect(chosen(w)).toBe(1);
      expect(number(w, 2).attributes("aria-pressed")).toBe("true");
      expect(w.findAll("li")[1]!.classes()).toContain("chosen");
      await number(w, 2).trigger("click");
      expect(chosen(w)).toBeNull();
    });

    it("focusing a set's weight chooses it", async () => {
      const w = editor(three());
      await w.get('input[aria-label="Set 3 Weight (lb)"]').trigger("focus");
      expect(chosen(w)).toBe(2);
    });

    it("removing a set keeps the chosen one chosen, or goes back to every set", async () => {
      const w = editor(three(), 2);
      await w.get('button[aria-label="Remove set 1"]').trigger("click");
      expect(chosen(w)).toBe(1); // still the 120 set
      await w.get('button[aria-label="Remove set 2"]').trigger("click");
      expect(chosen(w)).toBeNull();
    });
  });

  it("labels the weight column as given (Assist on assisted machines)", () => {
    const w = mount(SetsEditor, {
      props: { unit: "lb" as const, idPrefix: "t", modelValue: [{ weight: 40, reps: 8 }], weightLabel: "Assist (lb)" },
    });
    expect(w.text()).toContain("Assist (lb)");
    expect(w.find('[aria-label="Set 1 Assist (lb)"]').exists()).toBe(true);
  });
});
