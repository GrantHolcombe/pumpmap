// @vitest-environment happy-dom
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import type { Exercise } from "../lib/api";
import type { FileExercise } from "../lib/import-match";
import type { Choice } from "../lib/import-run";
import ImportMatchDialog from "./ImportMatchDialog.vue";

const exercise = (id: number, name: string, over: Partial<Exercise> = {}): Exercise => ({
  id, name, equipment: "Barbell", muscle_group: "Back", custom: false, retired: false, measure: "reps", ...over,
});
const exercises = [
  exercise(1, "Barbell Row"),
  exercise(2, "Plank", { equipment: "Bodyweight", muscle_group: "Core", measure: "time" }),
  exercise(3, "Bench Press", { muscle_group: "Chest" }),
];
const item: FileExercise = {
  name: "Pendlay Row (Barbell)", entries: 2, sets: 6, kind: "reps", category: null,
  has: { reps: 6, time: 0, distance: 0, cardio: 0 },
};
const setup = (over: Partial<FileExercise> = {}) =>
  mount(ImportMatchDialog, {
    props: { item: { ...item, ...over }, choice: null, exercises },
    attachTo: document.body,
  });
const chosen = (w: ReturnType<typeof setup>) => w.emitted<[Choice]>("choose")?.at(-1)?.[0];
const button = (w: ReturnType<typeof setup>, text: string) => w.findAll("button").find((b) => b.text().includes(text))!;

describe("ImportMatchDialog", () => {
  it("suggests close names and takes the one tapped", async () => {
    const w = setup();
    expect(w.findAll(".list button").map((b) => b.text())).toEqual([expect.stringContaining("Barbell Row")]);
    await button(w, "Barbell Row").trigger("click");
    expect(chosen(w)).toMatchObject({ type: "match", exercise: { id: 1 } });
  });
  it("searches, leaving out exercises that log something else", async () => {
    const w = setup();
    await w.get("#import-search").setValue("bench");
    expect(w.findAll(".list button")).toHaveLength(1);
    await w.get("#import-search").setValue("plank");
    expect(w.text()).toContain("Nothing found.");
  });
  it("keeps it as their own, with a corrected muscle group", async () => {
    const w = setup();
    expect(w.findAll("#import-muscle option").map((o) => o.text())).not.toContain("Cardio");
    await w.get("#import-muscle").setValue("Full body");
    await button(w, "Keep as my own").trigger("click");
    expect(chosen(w)).toMatchObject({
      type: "custom",
      fields: { name: "Pendlay Row (Barbell)", equipment: "Barbell", muscle_group: "Full body", measure: "reps" },
    });
  });
  it("leaves it out", async () => {
    const w = setup();
    await button(w, "Leave it out").trigger("click");
    expect(chosen(w)).toEqual({ type: "skip" });
  });
});
