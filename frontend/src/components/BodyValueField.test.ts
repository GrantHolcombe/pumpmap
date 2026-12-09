// @vitest-environment happy-dom
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { defineComponent, h, ref } from "vue";
import BodyValueField from "./BodyValueField.vue";

function field(unit: "lb" | "in" | "%", start = NaN) {
  const value = ref(start);
  const w = mount(
    defineComponent({
      setup: () => () =>
        h(BodyValueField, {
          id: "v",
          kind: unit === "in" ? "height" : unit === "%" ? "body_fat" : "weight",
          unit,
          modelValue: value.value,
          "onUpdate:modelValue": (v: number) => (value.value = v),
        }),
    }),
  );
  return { w, value };
}

describe("BodyValueField", () => {
  it("is one box with its unit, keeping a half-typed decimal", async () => {
    const { w, value } = field("lb");
    expect(w.find("label").text()).toBe("Weight (lb)");
    const input = w.find("input");
    await input.setValue("181.");
    expect(value.value).toBe(181);
    expect((input.element as HTMLInputElement).value).toBe("181.");
    await input.setValue("181,4");
    expect(value.value).toBe(181.4);
    await input.setValue("");
    expect(value.value).toBeNaN();
  });

  it("asks height in inches as feet and inches", async () => {
    const { w, value } = field("in");
    const [feet, inches] = w.findAll("input");
    await feet!.setValue("5");
    expect(value.value).toBe(60);
    await inches!.setValue("10.5");
    expect(value.value).toBe(70.5);
  });

  it("fills in from the model (editing a measurement)", () => {
    const { w } = field("in", 70);
    const [feet, inches] = w.findAll("input").map((i) => (i.element as HTMLInputElement).value);
    expect([feet, inches]).toEqual(["5", "10"]);
  });
});
