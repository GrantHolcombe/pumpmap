import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEMOS } from "./demos";
import { FLOOR, at, outOfLimits } from "./pose";

// Catalog names, first column of exercises.csv (quoted when it has a comma).
const csv = readFileSync(new URL("../../../backend/catalog/exercises.csv", import.meta.url), "utf8");
const names = new Set(
  csv
    .trim()
    .split("\n")
    .slice(1)
    .map((line) => (line.startsWith('"') ? line.slice(1, line.indexOf('"', 1)) : line.split(",")[0]!)),
);

describe("demo pose data", () => {
  it("is keyed by catalog exercise names", () => {
    for (const name of Object.keys(DEMOS)) expect(names.has(name), name).toBe(true);
  });

  it.each(Object.entries(DEMOS))("%s stays within the joint limits", (_, demo) => {
    for (const k of [demo.start, demo.mid, demo.end]) {
      if (k) expect(outOfLimits(k.pose, demo.view)).toEqual([]);
    }
  });

  it.each(Object.entries(DEMOS))("%s keeps the figure above the floor", (_, demo) => {
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      const k = at(demo, t, "shoulders");
      const lowest = Math.max(...k.legs.flatMap((l) => [l.heel[1], l.toe[1], l.knee[1]]), k.hip[1]);
      expect(lowest).toBeLessThanOrEqual(FLOOR + 1);
    }
  });
});
