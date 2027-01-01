// @vitest-environment happy-dom
import { flushPromises, mount, RouterLinkStub } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../lib/api";
import type { Recap, RecapTotals } from "../lib/recap";
import RecapPanel from "./RecapPanel.vue";

const t = (over: Partial<RecapTotals> = {}): RecapTotals => ({
  days: 0, sets: 0, reps: 0, volume_kg: 0, cardio_seconds: 0, exercises: 0, records: 0, ...over,
});
let id = 0;
const row = (name: string, total: Partial<RecapTotals>, records = {}): Recap["exercises"][number] => ({
  exercise: { id: ++id, name, muscle_group: "Chest", equipment: "Barbell", custom: false, retired: false },
  total: t({ days: 1, sets: 3, ...total }),
  before: t(),
  records,
});
const recap = (over: Partial<Recap> = {}): Recap => ({
  first_day: "2026-01-05",
  total: t({ days: 8, sets: 90, records: 2, volume_kg: 1000 }),
  before: t({ days: 6, sets: 95 }),
  exercises: [row("Bench Press", { days: 8 }, { weight: 100 })],
  ...over,
});

async function panel(answer: Recap, day = "2026-12-10", view: "month" | "year" = "month") {
  const asked = vi.spyOn(api, "recap").mockResolvedValue(answer);
  const w = mount(RecapPanel, { props: { view, day }, global: { stubs: { RouterLink: RouterLinkStub } } });
  await flushPromises();
  return { w, asked, text: () => w.text().replace(/\s+/g, " ") };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 10, 12));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("RecapPanel", () => {
  it("says a month isn't over, and compares the same days", async () => {
    const { asked, text } = await panel(recap());
    expect(asked.mock.calls[0]![0]).toMatchObject({ start: "2026-12-01", beforeStart: "2026-11-01", beforeEnd: "2026-11-10" });
    expect(text()).toContain("So far. Compared with the same days: Nov 1 – 10.");
    expect(text()).toContain("+2 vs Nov 1 – 10");
    expect(text()).toContain("−5 vs Nov 1 – 10");
  });

  it("a finished month compares with the whole month before", async () => {
    const { text } = await panel(recap(), "2026-11-30");
    expect(text()).not.toContain("So far");
    expect(text()).toContain("+2 vs October 2026");
  });

  it("says so when there's nothing to compare with, instead of showing everything as a gain", async () => {
    const { text } = await panel(recap({ before: t() }), "2026-01-31");
    expect(text()).toContain("Nothing logged in December 2025 to compare with.");
    expect(text()).not.toContain("vs ");
    expect(text()).not.toContain("+8");
  });

  it("an empty month says only that, and what the one before had", async () => {
    const { w, text } = await panel(recap({ total: t(), before: t({ days: 1 }), exercises: [] }), "2026-10-31");
    expect(text()).toContain("Nothing logged in October 2026. You trained 1 day in September 2026.");
    expect(w.find("h2").exists()).toBe(false);
  });

  it("a new account's first month", async () => {
    const { w, text } = await panel(recap({ first_day: null, total: t(), before: t(), exercises: [] }));
    expect(text()).toContain("Nothing logged yet this month.");
    expect(w.get('[aria-label="Previous month"]').attributes("disabled")).toBeDefined();
  });

  it("lists the 5 most used, and folds the records after 5", async () => {
    const exercises = Array.from({ length: 7 }, (_, i) => row(`Lift ${i + 1}`, {}, { weight: 50 + i }));
    const { w } = await panel(recap({ exercises }));
    const items = (name: string) => w.findAll(`[aria-label="${name}"] li`);
    expect(items("Most used")).toHaveLength(5);
    expect(items("New records")).toHaveLength(5);
    await w.findAll("button").find((b) => b.text() === "Show all 7")!.trigger("click");
    expect(items("New records")).toHaveLength(7);
  });

  it("only cardio: its time, not zero sets and volume", async () => {
    const run = row("Run", { sets: 0, cardio_seconds: 3600 });
    const { w } = await panel(recap({ total: t({ days: 2, cardio_seconds: 5400, exercises: 1 }), exercises: [run] }));
    const stats = w.get('[aria-label="Month totals"]').text();
    expect(stats).toContain("1 h 30 min");
    expect(stats).not.toContain("Volume");
  });

  it("shows why when it can't load", async () => {
    vi.spyOn(api, "recap").mockRejectedValue(new Error("No connection"));
    const w = mount(RecapPanel, { props: { view: "year", day: "2026-12-10" } });
    await flushPromises();
    expect(w.get('[role="alert"]').text()).toBe("No connection");
  });
});
