// @vitest-environment happy-dom
import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it } from "vitest";
import { dayKey } from "../lib/lifting";
import { upgrade } from "../lib/pro";
import { session } from "../lib/session";
import type { SummaryEntry } from "../lib/summary";
import MuscleHeatCard from "./MuscleHeatCard.vue";

let id = 0;
const entry = (group: string, sets: number, day = "2026-12-01"): SummaryEntry => ({
  id: ++id,
  exercise_id: 1,
  weight: 100,
  unit: "lb",
  reps: 5,
  sets,
  set_details: [],
  performed_at: new Date(`${day}T12:00:00`).toISOString(),
  exercise: { id: 1, name: group, muscle_group: group },
});
const card = (entries: SummaryEntry[], asOf?: string, rolling?: boolean) =>
  mount(MuscleHeatCard, { props: { entries, asOf, rolling } });
const shade = (w: ReturnType<typeof card>, group: string) =>
  Number(w.findAll(".groups li").find((li) => li.text().includes(group))!.get(".swatch").attributes("style")!.match(/--o: ([\d.]+)/)![1]);

beforeEach(() => {
  localStorage.clear();
  session.user = null;
});

describe("MuscleHeatCard", () => {
  it("shows the load of exactly the entries it's given, most sets first", () => {
    const w = card([entry("Chest", 6), entry("Legs", 3)]);
    const rows = w.findAll(".groups li").map((li) => li.text());
    expect(rows[0]).toContain("Chest");
    expect(rows[0]).toContain("6 sets");
    expect(rows[1]).toContain("3 sets");
    expect(rows.at(-1)).toContain("Not trained");
    expect(rows).toHaveLength(6);
    expect(w.find(".body-map").exists()).toBe(true);
  });

  it("follows its entries when the summary changes (another week)", async () => {
    const w = card([entry("Chest", 6)]);
    await w.setProps({ entries: [entry("Back", 2)] });
    expect(w.findAll(".groups li")[0]!.text()).toContain("Back");
    expect(w.text()).not.toContain("6 sets");
  });

  it("hides only the map, keeps the list, and remembers it", async () => {
    const w = card([entry("Arms", 3)]);
    await w.get("button.toggle").trigger("click");
    expect(w.find(".body-map").exists()).toBe(false);
    expect(w.findAll(".groups li")).toHaveLength(6);
    expect(w.get("button.toggle").attributes("aria-label")).toBe("Show body map");
    expect(w.get("button.toggle").attributes("aria-pressed")).toBe("false");
    expect(card([entry("Arms", 3)]).find(".body-map").exists()).toBe(false);
  });

  it("week mode: recent sets shade more, the list stays plain with the last day, and a note links to how", () => {
    // Fixed past dates, so "today" never applies: Sun Nov 30 2025, legs that day (x1), chest
    // that Tuesday (5 days before: x0.24).
    const w = card([entry("Chest", 6, "2025-11-25"), entry("Legs", 4, "2025-11-30")], "2025-11-30");
    expect(shade(w, "Legs")).toBeGreaterThan(shade(w, "Chest")); // 4 x1 beats 6 x0.24
    expect(w.findAll(".groups li").find((li) => li.text().includes("Chest"))!.text()).toMatch(/6 sets\s*· last Tue/);
    expect(w.get(".note").text()).toBe("Shaded by sets, weighted toward the last few days. How it works");
    expect(w.get(".note a").attributes("href")).toBe("/help/acute-load/#freshness");
  });

  it("rolling (the current week): the note says it covers the last 7 days", () => {
    const w = card([entry("Chest", 6, "2025-11-25")], "2025-11-30", true);
    expect(w.get(".note").text()).toBe("Shaded by sets over the last 7 days, weighted toward the most recent. How it works");
    expect(w.get(".note a").attributes("href")).toBe("/help/acute-load/#freshness");
  });

  it("day mode: no weighting, no last day; the note says so", () => {
    const w = card([entry("Chest", 6, "2026-12-01"), entry("Legs", 4, "2026-12-06")]);
    expect(shade(w, "Chest")).toBeGreaterThan(shade(w, "Legs"));
    expect(w.text()).not.toContain("last");
    expect(w.text()).not.toContain("weighted");
    expect(w.get(".note").text()).toBe("Shaded by sets on this day. How it works");
    expect(w.get(".note a").attributes("href")).toBe("/help/acute-load/");
  });

  it("draws the figure picked in Settings > Body map figure, broader shoulders by default", () => {
    const outline = (w: ReturnType<typeof card>) => w.get(".body-map path.outline").attributes("d");
    const shoulders = card([entry("Chest", 6)]);
    expect(shoulders.get(".body-map").attributes("data-shape")).toBe("shoulders");

    session.user = { id: 1, email: "a@example.com", unit: "lb", body_shape: "hips" };
    const hips = card([entry("Chest", 6)]);
    expect(hips.get(".body-map").attributes("data-shape")).toBe("hips");
    expect(outline(hips)).not.toBe(outline(shoulders));
    // Same regions and shading either way (each figure cuts them into its own shapes), Chest shaded.
    const regions = (w: ReturnType<typeof card>) => new Set(w.findAll(".region").map((r) => r.attributes("data-region")));
    expect(regions(hips)).toEqual(regions(shoulders));
    const shaded = (w: ReturnType<typeof card>) =>
      w.findAll(".region").filter((r) => r.attributes("style") === "--o: 1;").map((r) => r.attributes("data-region"));
    expect(shaded(hips)).toEqual(shaded(shoulders));
    expect(shaded(hips)).toEqual(["chest", "chest"]); // left and right, front only
  });

  it("shades primary muscles fully and secondary ones partly, and names a group's muscles", () => {
    const bench = { ...entry("Chest", 4), exercise: { id: 2, name: "Bench Press", muscle_group: "Chest", primary_muscles: ["chest"], secondary_muscles: ["shoulders", "triceps"] } };
    const squat = { ...entry("Legs", 4), exercise: { id: 3, name: "Squat", muscle_group: "Legs", primary_muscles: ["quadriceps"], secondary_muscles: ["glutes"] } };
    const w = card([bench, squat]);
    const level = (region: string) =>
      Number(w.get(`.region[data-region="${region}"]`).attributes("style")!.match(/--o: ([\d.]+)/)![1]);
    expect(level("chest")).toBe(1);
    expect(level("triceps")).toBeCloseTo(0.625); // half the sets: 0.25 + 0.75 x 0.5
    expect(level("shoulders")).toBeCloseTo(0.625);
    expect(level("biceps")).toBe(0);
    const row = (g: string) => w.findAll(".groups li").find((li) => li.text().includes(g))!;
    expect(row("Legs").get(".muscles").text()).toBe("Quads 4 · Glutes 2");
    expect(row("Arms").text()).toContain("2 sets");
    expect(row("Arms").get(".muscles").text()).toBe("Triceps 2");
    expect(row("Shoulders").find(".muscles").exists()).toBe(false); // one region: the row says it
  });

  it("says just \"today\" for a group trained today", () => {
    const now = dayKey(new Date().toISOString());
    expect(card([entry("Chest", 6, now)], now).find(".groups li").text()).toMatch(/6 sets\s*· today$/);
  });

  it("trend: each group against its usual, in words", () => {
    const w = mount(MuscleHeatCard, {
      props: { entries: [entry("Chest", 6)], asOf: "2026-12-01", trend: { ready: true, ratios: { Chest: 1.2, Legs: 0.3 } } },
    });
    const row = (g: string) => w.findAll(".groups li").find((li) => li.text().includes(g))!;
    expect(row("Chest").get(".trend").text()).toContain("Above usual");
    expect(row("Legs").get(".trend").text()).toContain("Well below usual");
    expect(row("Back").find(".trend").exists()).toBe(false);
    expect(w.text()).toContain("7 days of sets against your usual 4 weeks");
  });

  it("trend: says when it's still building a baseline", () => {
    const w = mount(MuscleHeatCard, {
      props: { entries: [entry("Chest", 6)], asOf: "2026-12-01", trend: { ready: false, ratios: {} } },
    });
    expect(w.text()).toContain("building your baseline");
    expect(w.find(".trend").exists()).toBe(false);
  });

  it("trend: on Free, a quiet Pro option that asks when tapped", async () => {
    const w = mount(MuscleHeatCard, { props: { entries: [entry("Chest", 6)], asOf: "2026-12-01", trend: "locked" } });
    await w.get(".trend-pro").trigger("click");
    expect(upgrade.feature).toBe("Muscle group trends");
    upgrade.feature = null;
  });

  it("doesn't show for a summary with nothing in it", () => {
    expect(card([]).find("section").exists()).toBe(false);
  });
});
