// @vitest-environment happy-dom
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import type { LogEntry } from "../lib/lifting";
import EditEntryDialog from "./EditEntryDialog.vue";

const run: LogEntry = {
  id: 9,
  exercise_id: 7,
  weight: null,
  unit: "lb",
  reps: null,
  sets: null,
  duration_seconds: 750, // 12 min 30 s
  set_details: [],
  performed_at: "2026-11-23T18:00:00",
};

const mountWith = (entry: LogEntry) =>
  mount(EditEntryDialog, { props: { entry }, attachTo: document.body, global: { stubs: { teleport: true } } });

describe("EditEntryDialog with a cardio entry", () => {
  it("edits minutes and seconds", async () => {
    const w = mountWith(run);
    expect(w.text()).not.toContain("Per set");
    expect(w.find('[aria-label="How this entry was logged"]').exists()).toBe(false);
    const [minutes, seconds] = w.findAll<HTMLInputElement>("input[type=number]");
    expect([minutes!.element.value, seconds!.element.value]).toEqual(["12", "30"]);

    await w.get("form").trigger("submit");
    expect(w.emitted("save")![0]![0]).toMatchObject({ duration_seconds: 750 });

    await minutes!.setValue("20");
    await seconds!.setValue(""); // empty is 0
    await w.get("form").trigger("submit");
    expect(w.emitted("save")![1]![0]).toMatchObject({ duration_seconds: 1200 });
    w.unmount();
  });

  it("edits, adds and takes off the distance", async () => {
    const w = mountWith({ ...run, cardio_distance: 1.5 });
    expect(w.text()).toContain("Distance (mi)");
    const distance = w.findAll<HTMLInputElement>("input[type=number]")[2]!; // minutes, seconds, distance
    expect(distance.element.value).toBe("1.5");
    await distance.setValue("1.75");
    await w.get("form").trigger("submit");
    expect(w.emitted("save")![0]![0]).toMatchObject({ duration_seconds: 750, cardio_distance: 1.75 });
    await distance.setValue("");
    await w.get("form").trigger("submit");
    expect(w.emitted("save")![1]![0]).toMatchObject({ duration_seconds: 750, cardio_distance: null });
    w.unmount();
  });

  it("a lift still edits weight, reps and sets", () => {
    const w = mountWith({ ...run, weight: 135, reps: 8, sets: 3, duration_seconds: null });
    expect(w.text()).toContain("Per set");
    expect(w.findAll("input[type=number]")).toHaveLength(3);
    w.unmount();
  });

  it("a hold edits its seconds where a lift has reps", async () => {
    const w = mountWith({ ...run, weight: 0, seconds: 60, sets: 3, duration_seconds: null });
    expect(w.text()).toContain("Seconds");
    expect(w.text()).not.toContain("Reps");
    await w.findAll("input[type=number]")[1]!.setValue("90"); // weight, seconds, sets
    await w.get("form").trigger("submit");
    expect(w.emitted("save")![0]![0]).toMatchObject({ weight: 0, seconds: 90, sets: 3 });
    expect(w.emitted("save")![0]![0]).not.toHaveProperty("reps");
    w.unmount();
  });

  it("a per-set carry keeps its distances", async () => {
    const w = mountWith({
      ...run,
      unit: "kg",
      weight: 70,
      distance: 40,
      sets: 2,
      duration_seconds: null,
      set_details: [
        { weight: 70, distance: 40 },
        { weight: 70, distance: 30 },
      ],
    });
    expect(w.text()).toContain("Distance (m)");
    await w.get("form").trigger("submit");
    expect(w.emitted("save")![0]![0]).toMatchObject({
      set_details: [
        { weight: 70, distance: 40 },
        { weight: 70, distance: 30 },
      ],
    });
    w.unmount();
  });
});
