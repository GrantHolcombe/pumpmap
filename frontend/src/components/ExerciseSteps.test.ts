// @vitest-environment happy-dom
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import ExerciseSteps from "./ExerciseSteps.vue";

describe("ExerciseSteps", () => {
  it("lists the steps in order, collapsed under How to do it", () => {
    const w = mount(ExerciseSteps, { props: { name: "Made Up Lift", steps: ["Stand tall.", "Squat down.", "Stand up."], custom: false } });
    const details = w.get("details");
    expect(details.attributes("open")).toBeUndefined();
    expect(w.get("summary").text()).toContain("How to do it");
    expect(w.findAll("ol > li").map((li) => li.text())).toEqual(["Stand tall.", "Squat down.", "Stand up."]);
  });

  it("shows nothing without steps (custom exercises)", () => {
    const w = mount(ExerciseSteps, { props: { name: "Mine", steps: [], custom: true } });
    expect(w.html()).toBe("<!--v-if-->");
  });

  it("says when steps didn't load (an old offline copy) and offers to try again", async () => {
    const w = mount(ExerciseSteps, { props: { name: "Back Squat", custom: false } });
    expect(w.find("details").exists()).toBe(false);
    expect(w.get("[role=status]").text()).toContain("Steps didn't load (no connection)");
    await w.get("button").trigger("click");
    expect(w.emitted("retry")).toHaveLength(1);

    await w.setProps({ retrying: true });
    expect(w.get("button").text()).toBe("Trying…");
    expect(w.get("button").attributes("disabled")).toBeDefined();
  });

  it("never shows the note for a custom exercise", () => {
    const w = mount(ExerciseSteps, { props: { name: "Mine", custom: true } });
    expect(w.find("[role=status]").exists()).toBe(false);
  });
});

describe("ExerciseSteps demo", () => {
  it("shows the demo only for an exercise with pose data, once opened", async () => {
    const stubs = { global: { stubs: { ExerciseDemo: true } } };
    const w = mount(ExerciseSteps, { props: { name: "Back Squat", steps: ["Squat."], custom: false }, ...stubs });
    expect(w.findComponent({ name: "ExerciseDemo" }).exists()).toBe(false);
    (w.get("details").element as HTMLDetailsElement).open = true;
    await w.get("details").trigger("toggle");
    expect(w.findComponent({ name: "ExerciseDemo" }).exists()).toBe(true);

    const none = mount(ExerciseSteps, { props: { name: "Zercher Squat", steps: ["Squat."], custom: false }, ...stubs });
    (none.get("details").element as HTMLDetailsElement).open = true;
    await none.get("details").trigger("toggle");
    expect(none.findComponent({ name: "ExerciseDemo" }).exists()).toBe(false);
  });
});
