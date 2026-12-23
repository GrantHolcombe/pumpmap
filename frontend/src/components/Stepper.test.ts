// @vitest-environment happy-dom
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import Stepper from "./Stepper.vue";

function stepper(props: Record<string, unknown> = {}) {
  const wrapper = mount(Stepper, {
    props: { label: "Weight (lb)", modelValue: 100, step: 5, "onUpdate:modelValue": (v: number) => wrapper.setProps({ modelValue: v }), ...props },
    attachTo: document.body,
  });
  return wrapper;
}

describe("Stepper", () => {
  it("steps up and down by its step", async () => {
    const w = stepper();
    await w.get('button[aria-label="More weight (lb)"]').trigger("click");
    await w.get('button[aria-label="More weight (lb)"]').trigger("click");
    await w.get('button[aria-label="Less weight (lb)"]').trigger("click");
    expect(w.props("modelValue")).toBe(105);
    w.unmount();
  });

  it("stays within min and max", async () => {
    const w = stepper({ modelValue: 1, min: 1, max: 3, step: 1 });
    await w.get('button[aria-label^="Less"]').trigger("click");
    expect(w.props("modelValue")).toBe(1);
    await w.setProps({ modelValue: 3 });
    await w.get('button[aria-label^="More"]').trigger("click");
    expect(w.props("modelValue")).toBe(3);
    w.unmount();
  });

  it("an optional field starts empty, steps from 0 and empties again at 0", async () => {
    const w = stepper({ label: "Distance (km)", modelValue: NaN, step: 0.5, optional: true });
    expect(w.get("input").element.value).toBe("");
    expect(w.get("input").attributes("placeholder")).toBe("Optional");
    await w.get('button[aria-label^="Less"]').trigger("click");
    expect(w.props("modelValue")).toBeNaN();
    await w.get('button[aria-label^="More"]').trigger("click");
    expect(w.props("modelValue")).toBe(0.5);
    await w.get('button[aria-label^="Less"]').trigger("click");
    expect(w.props("modelValue")).toBeNaN();
    w.unmount();
  });

  it("takes typed numbers and labels the field", async () => {
    const w = stepper();
    const input = w.get("input");
    expect(input.attributes("enterkeyhint")).toBe("next");
    expect(w.get("label").attributes("for")).toBe(input.attributes("id"));
    await input.setValue("142.5");
    expect(w.props("modelValue")).toBe(142.5);
    w.unmount();
  });

  it("Enter moves to the next number field instead of submitting", async () => {
    const form = document.createElement("form");
    let submitted = false;
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      submitted = true;
    });
    document.body.append(form);
    const first = mount(Stepper, { props: { label: "Reps", modelValue: 8 }, attachTo: form });
    const second = mount(Stepper, { props: { label: "Sets", modelValue: 3 }, attachTo: form });

    const reps = first.get("input").element as HTMLInputElement;
    reps.focus();
    await first.get("input").trigger("keydown", { key: "Enter" });
    expect(document.activeElement).toBe(second.get("input").element);

    // On the last field, Enter just closes the keyboard.
    await second.get("input").trigger("keydown", { key: "Enter" });
    expect(document.activeElement).not.toBe(second.get("input").element);
    expect(submitted).toBe(false);
    first.unmount();
    second.unmount();
    form.remove();
  });
});
