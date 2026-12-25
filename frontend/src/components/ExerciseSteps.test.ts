// @vitest-environment happy-dom
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import ExerciseSteps from "./ExerciseSteps.vue";

describe("ExerciseSteps", () => {
  it("lists the steps in order, collapsed under How to do it", () => {
    const w = mount(ExerciseSteps, { props: { exerciseId: 1, name: "Made Up Lift", steps: ["Stand tall.", "Squat down.", "Stand up."], custom: false } });
    const details = w.get("details");
    expect(details.attributes("open")).toBeUndefined();
    expect(w.get("summary").text()).toContain("How to do it");
    expect(w.findAll("ol > li").map((li) => li.text())).toEqual(["Stand tall.", "Squat down.", "Stand up."]);
  });

  it("shows nothing without steps (custom exercises)", () => {
    const w = mount(ExerciseSteps, { props: { exerciseId: 1, name: "Mine", steps: [], custom: true } });
    expect(w.html()).toBe("<!--v-if-->");
  });

  it("says when steps didn't load (an old offline copy) and offers to try again", async () => {
    const w = mount(ExerciseSteps, { props: { exerciseId: 1, name: "Back Squat", custom: false } });
    expect(w.find("details").exists()).toBe(false);
    expect(w.get("[role=status]").text()).toContain("Steps didn't load (no connection)");
    await w.get("button").trigger("click");
    expect(w.emitted("retry")).toHaveLength(1);

    await w.setProps({ retrying: true });
    expect(w.get("button").text()).toBe("Trying…");
    expect(w.get("button").attributes("disabled")).toBeDefined();
  });

  it("never shows the note for a custom exercise", () => {
    const w = mount(ExerciseSteps, { props: { exerciseId: 1, name: "Mine", custom: true } });
    expect(w.find("[role=status]").exists()).toBe(false);
  });
});

describe("ExerciseSteps demo", () => {
  const stubs = { global: { stubs: { ExerciseDemo: true } } };
  const openUp = async (w: ReturnType<typeof mount>) => {
    (w.get("details").element as HTMLDetailsElement).open = true;
    await w.get("details").trigger("toggle");
  };

  it("offers the demo under the steps, and loads it only when asked", async () => {
    const w = mount(ExerciseSteps, { props: { exerciseId: 1, name: "Back Squat", steps: ["Squat."], custom: false }, ...stubs });
    await openUp(w);
    const show = w.get("button");
    expect(show.text()).toBe("Show the demo");
    expect(w.findComponent({ name: "ExerciseDemo" }).exists()).toBe(false);
    // After the steps: read them first.
    expect(w.get("ol").element.compareDocumentPosition(show.element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(show.classes()).toEqual(["btn", "btn-block"]); // secondary: "Log it" stays the one primary
    await show.trigger("click");
    expect(w.get("button").text()).toBe("Hide the demo");
    expect(w.get("button").classes()).toEqual(["btn", "btn-block", "hide"]);
    expect(w.findComponent({ name: "ExerciseDemo" }).exists()).toBe(true);

    await w.get("button").trigger("click"); // Hide the demo
    expect(w.findComponent({ name: "ExerciseDemo" }).exists()).toBe(false);
    expect(w.get("button").text()).toBe("Show the demo");
  });

  it("offers no demo for an exercise without pose data", async () => {
    const none = mount(ExerciseSteps, { props: { exerciseId: 1, name: "Neck Press", steps: ["Press."], custom: false }, ...stubs });
    await openUp(none);
    expect(none.find("button").exists()).toBe(false);
  });

  it("offers to request one only where a demo could be made", () => {
    const offers = (name: string, more = {}) =>
      mount(ExerciseSteps, { props: { exerciseId: 1, name, steps: ["Go."], custom: false, requested: false, ...more }, ...stubs })
        .findComponent({ name: "DemoRequest" })
        .exists();
    expect(offers("Swimming (Freestyle)")).toBe(true);
    expect(offers("Back Squat")).toBe(false); // has a demo
    expect(offers("Neck Press")).toBe(false); // warned about
    expect(offers("Swimming (Freestyle)", { custom: true })).toBe(false);
    expect(offers("Swimming (Freestyle)", { requested: undefined })).toBe(false); // an old offline copy
  });
});
