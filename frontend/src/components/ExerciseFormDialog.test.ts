// @vitest-environment happy-dom
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import type { Exercise, ExerciseFields } from "../lib/api";
import ExerciseFormDialog from "./ExerciseFormDialog.vue";

function setup(exercise: Partial<Exercise> | null = null) {
  const full = exercise && {
    id: 1,
    name: "Dip Station",
    equipment: "Bodyweight",
    muscle_group: "Chest",
    custom: true,
    retired: false,
    ...exercise,
  };
  return mount(ExerciseFormDialog, {
    props: { open: true, exercise: full, initialName: "Weighted Dip" },
    attachTo: document.body,
  });
}

async function submit(w: ReturnType<typeof setup>) {
  await w.get("form").trigger("submit");
  return w.emitted<[ExerciseFields]>("save")?.at(-1)?.[0];
}

describe("ExerciseFormDialog", () => {
  it("creates a weights exercise by default", async () => {
    const w = setup();
    expect(w.find("#exercise-share").exists()).toBe(false);
    expect(await submit(w)).toEqual({
      name: "Weighted Dip",
      equipment: "Machine",
      muscle_group: "Chest",
      measure: "reps",
      body_weight_pct: null,
      assisted: false,
    });
  });

  it("sends a body weight share for bodyweight and assisted exercises", async () => {
    const w = setup();
    await w.get("#exercise-load").setValue("bodyweight");
    expect((w.get("#exercise-share").element as HTMLInputElement).value).toBe("100");
    await w.get("#exercise-share").setValue("64");
    expect(await submit(w)).toMatchObject({ body_weight_pct: 64, assisted: false });

    await w.get("#exercise-load").setValue("assisted");
    expect(w.text()).toContain("minus the assist");
    expect(await submit(w)).toMatchObject({ body_weight_pct: 64, assisted: true });
  });

  it("won't save a share outside 1-100", async () => {
    const w = setup();
    await w.get("#exercise-load").setValue("bodyweight");
    for (const bad of ["0", "101", "", "5.5", "abc"]) {
      await w.get("#exercise-share").setValue(bad);
      expect(await submit(w)).toBeUndefined();
    }
  });

  it("opens an existing exercise with its rule, and cardio has none", async () => {
    const w = setup({ body_weight_pct: 90, assisted: true });
    expect((w.get("#exercise-load").element as HTMLSelectElement).value).toBe("assisted");
    expect((w.get("#exercise-share").element as HTMLInputElement).value).toBe("90");

    await w.get("#exercise-muscle").setValue("Cardio");
    expect(w.find("#exercise-load").exists()).toBe(false);
    expect(await submit(w)).toMatchObject({ body_weight_pct: null, assisted: false });
  });
});
