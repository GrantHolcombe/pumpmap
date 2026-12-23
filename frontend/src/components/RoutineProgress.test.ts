// @vitest-environment happy-dom
import { flushPromises, mount, RouterLinkStub } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, type EntryWithExercise, type Exercise, type Workout } from "../lib/api";
import RoutineProgress from "./RoutineProgress.vue";

const ex = (id: number, name: string) => ({ id, name, muscle_group: "Chest", equipment: "Barbell" }) as Exercise;
const squat = ex(1, "Back Squat");
const bench = ex(2, "Bench Press");
const entry = (id: number, exercise: Exercise) =>
  ({ id, exercise, exercise_id: exercise.id, performed_at: "2026-12-15T18:00:00Z" }) as unknown as EntryWithExercise;

function run(entries: EntryWithExercise[] = []): Workout {
  return { id: 9, name: "Push", routine_id: 3, created_at: "2026-12-15T17:00:00Z", entries, routine_exercises: [squat, bench] };
}

function mountIt(w = run()) {
  return mount(RoutineProgress, {
    props: { run: w, day: "2026-12-15" },
    global: { stubs: { RouterLink: RouterLinkStub } },
    attachTo: document.body,
  });
}
type W = ReturnType<typeof mountIt>;
const button = (w: W, text: string | RegExp) =>
  w.findAll("button").find((b) => (typeof text === "string" ? b.text() === text : text.test(b.text())));

beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  document.body.innerHTML = "";
  // happy-dom's <dialog> needs these to open and close.
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false;
  };
});

describe("RoutineProgress", () => {
  it("shows the steps done, and Next links into the run", () => {
    const w = mountIt(run([entry(1, squat)]));
    expect(w.text()).toContain("1 of 2");
    const next = w.findAllComponents(RouterLinkStub).find((l) => l.text() === "Next: Bench Press");
    expect(next?.props("to")).toBe("/exercise/2?workout=9&day=2026-12-15");
    expect(w.find("li.done").text()).toContain("Back Squat");
  });

  it("says when the routine is done", () => {
    expect(mountIt(run([entry(1, squat), entry(2, bench)])).text()).toContain("Routine done.");
  });

  it("shows a superset's rounds and takes turns", () => {
    const pair = { superset: 1, rounds: 3 };
    const one = { ...entry(1, squat), superset: 1, sets: 1, set_details: [{ weight: 100, reps: 5 }] };
    const w = mountIt({ ...run([one]), routine_exercises: [{ ...squat, ...pair }, { ...bench, ...pair }] });
    expect(w.findAll("li").map((li) => li.find(".check").text())).toEqual(["A1", "A2"]);
    expect(w.findAll("li")[0]!.text()).toContain("1 of 3 rounds");
    const next = w.findAllComponents(RouterLinkStub).find((l) => l.text() === "Next: Bench Press");
    expect(next?.props("to")).toBe("/exercise/2?workout=9&superset=1&day=2026-12-15");
  });

  it("collapses to its header and Next button, and remembers it", async () => {
    const w = mountIt();
    const head = w.find("button.head");
    expect(head.attributes("aria-expanded")).toBe("true");
    await head.trigger("click");
    expect(head.attributes("aria-expanded")).toBe("false");
    expect(w.find("ol.steps").isVisible()).toBe(false);
    expect(w.text()).toContain("Next: Back Squat");
    expect(localStorage.getItem("pumpmap.routineProgress")).toBe("collapsed");

    // A new card (another day, a reload) starts collapsed too.
    w.unmount();
    expect(mountIt().find("button.head").attributes("aria-expanded")).toBe("false");
  });

  it("deletes a run with nothing logged after a confirm", async () => {
    const del = vi.spyOn(api, "deleteWorkout").mockResolvedValue(undefined);
    const w = mountIt();
    await button(w, "Delete this run")!.trigger("click");
    expect(del).not.toHaveBeenCalled();
    expect(w.text()).toContain("Nothing is logged to it yet.");
    expect(w.find("input[type=radio]").exists()).toBe(false);
    await button(w, "Delete run")!.trigger("click");
    await flushPromises();
    expect(del).toHaveBeenCalledWith(9, false);
    expect(w.emitted("deleted")).toHaveLength(1);
  });

  it("keeps the sets unless deleting them is picked", async () => {
    const del = vi.spyOn(api, "deleteWorkout").mockResolvedValue(undefined);
    const w = mountIt(run([entry(1, squat)]));
    await button(w, "Delete this run")!.trigger("click");
    expect(w.text()).toContain("1 entry logged to it.");
    expect((w.find("input[value=keep]").element as HTMLInputElement).checked).toBe(true);
    await button(w, "Delete run")!.trigger("click");
    await flushPromises();
    expect(del).toHaveBeenLastCalledWith(9, false);

    await button(w, "Delete this run")!.trigger("click");
    await w.find("input[value=delete]").setValue();
    await button(w, "Delete run and 1 entry")!.trigger("click");
    await flushPromises();
    expect(del).toHaveBeenLastCalledWith(9, true);
  });

  it("cancel deletes nothing, and an error stays in the dialog", async () => {
    const del = vi.spyOn(api, "deleteWorkout").mockRejectedValue(new Error("Offline"));
    const w = mountIt();
    await button(w, "Delete this run")!.trigger("click");
    await button(w, "Cancel")!.trigger("click");
    expect(del).not.toHaveBeenCalled();

    await button(w, "Delete this run")!.trigger("click");
    await button(w, "Delete run")!.trigger("click");
    await flushPromises();
    expect(w.find("[role=alert]").text()).toBe("Offline");
    expect(w.emitted("deleted")).toBeUndefined();
  });
});
