import { describe, expect, it } from "vitest";
import { neighborDays, plainSteps } from "./day-nav";

// Local noon on a day, so the test passes in any time zone.
const noon = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12).toISOString();

describe("neighborDays", () => {
  it("turns the nearest entries into local days", () => {
    expect(neighborDays({ previous: noon(2026, 11, 12), next: noon(2026, 11, 25) }, "2026-12-10")).toEqual({
      previous: "2026-11-12",
      next: "2026-11-25",
    });
  });

  it("has no arrow where there's nothing logged, and never goes past today", () => {
    expect(neighborDays({ previous: null, next: null }, "2026-12-10")).toEqual({ previous: null, next: null });
    expect(neighborDays({ previous: null, next: noon(2026, 12, 11) }, "2026-12-10").next).toBeNull();
  });
});

describe("plainSteps", () => {
  it("steps one day, not past today", () => {
    expect(plainSteps("2026-12-01", "2026-12-10")).toEqual({ previous: "2026-11-30", next: "2026-12-02" });
    expect(plainSteps("2026-12-10", "2026-12-10").next).toBeNull();
  });
});
