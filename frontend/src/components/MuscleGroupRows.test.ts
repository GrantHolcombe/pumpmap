// @vitest-environment happy-dom
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import type { GroupRow } from "../lib/summary";
import MuscleGroupRows from "./MuscleGroupRows.vue";
import SummaryStats from "./SummaryStats.vue";

const t = (sets: number, exercises: string[] = []) => ({ days: 1, sets, reps: sets * 5, volume: sets * 500, cardioSeconds: 0, exercises });
const rows: GroupRow[] = [
  { group: "Back", ...t(6, ["Row", "Pulldown"]), previous: t(4) },
  { group: "Legs", ...t(0), previous: t(3) },
  { group: "Core", ...t(0), previous: t(0) },
];

describe("MuscleGroupRows", () => {
  it("shows sets, volume and exercises per group, and 'Not trained'", () => {
    const w = mount(MuscleGroupRows, { props: { groups: rows, unit: "lb" } });
    const items = w.findAll("li").map((li) => li.text());
    expect(items[0]).toContain("6 sets");
    expect(items[0]).toContain("3,000 lb · Row, Pulldown");
    expect(items[2]).toContain("Not trained");
  });

  it("without compare: no previous bars, diffs or legend (a single day)", () => {
    const w = mount(MuscleGroupRows, { props: { groups: rows, unit: "lb" } });
    expect(w.find(".bar.before").exists()).toBe(false);
    expect(w.find(".legend").exists()).toBe(false);
    expect(w.text()).not.toContain("+2");
    expect(w.text()).not.toContain("last week");
  });

  it("with compare: diffs, the previous bar and what was done before", () => {
    const compare = { now: "This week", before: "Last week", beforeText: "last week" };
    const w = mount(MuscleGroupRows, { props: { groups: rows, unit: "lb", compare } });
    expect(w.findAll("li")[0]!.text()).toContain("+2");
    expect(w.findAll("li")[1]!.text()).toContain("3 sets last week");
    expect(w.find(".legend").text()).toContain("Last week");
  });

  it("lists Cardio by time, without bars", () => {
    const cardio = {
      group: "Cardio",
      ...t(0, ["Treadmill"]),
      cardioSeconds: 1800,
      previous: { ...t(0), cardioSeconds: 1200 },
    };
    const compare = { now: "This week", before: "Last week", beforeText: "last week" };
    const w = mount(MuscleGroupRows, { props: { groups: [...rows, cardio], unit: "lb", compare } });
    const last = w.findAll("li").at(-1)!;
    expect(last.text()).toContain("Cardio");
    expect(last.text()).toContain("30 min");
    expect(last.text()).toContain("+10 min");
    expect(last.text()).toContain("Treadmill");
    expect(last.text()).not.toContain("sets");
    expect(last.find(".bars").exists()).toBe(false);
  });
});

describe("SummaryStats", () => {
  const stats = [
    { label: "Sets", value: "12", diff: "+3" },
    { label: "Days trained", value: "2", diff: "" },
  ];
  it("shows the comparison line only when asked", () => {
    const plain = mount(SummaryStats, { props: { label: "Day summary", stats } });
    expect(plain.findAll("small")).toHaveLength(0);
    const compared = mount(SummaryStats, { props: { label: "Week totals", stats, vsLabel: "vs last week" } });
    const lines = compared.findAll("small").map((s) => s.text());
    expect(lines).toEqual(["+3 vs last week", "Same as last week"]);
    expect(compared.find("small.up").exists()).toBe(true);
    expect(compared.get("section").attributes("aria-label")).toBe("Week totals");
  });
});
