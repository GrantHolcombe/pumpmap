// @vitest-environment happy-dom
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import ExerciseSteps from "./ExerciseSteps.vue";

describe("ExerciseSteps", () => {
  it("lists the steps in order, collapsed under How to do it", () => {
    const w = mount(ExerciseSteps, { props: { steps: ["Stand tall.", "Squat down.", "Stand up."] } });
    const details = w.get("details");
    expect(details.attributes("open")).toBeUndefined();
    expect(w.get("summary").text()).toContain("How to do it");
    expect(w.findAll("ol > li").map((li) => li.text())).toEqual(["Stand tall.", "Squat down.", "Stand up."]);
  });

  it("shows nothing without steps (custom exercises)", () => {
    const w = mount(ExerciseSteps, { props: { steps: [] } });
    expect(w.find("details").exists()).toBe(false);
  });
});
