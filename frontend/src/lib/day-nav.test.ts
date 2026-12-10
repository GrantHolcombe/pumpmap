import { describe, expect, it } from "vitest";
import { neighborDays, neighborWeeks, plainSteps, plainWeekSteps } from "./day-nav";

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

describe("neighborWeeks", () => {
  // Thursday Dec 10 2026: this week starts Monday Dec 7.
  const now = "2026-12-10";

  it("turns the nearest entries into their weeks, skipping empty ones", () => {
    expect(neighborWeeks({ previous: noon(2026, 11, 12), next: noon(2026, 12, 9) }, "2026-11-23", now)).toEqual({
      previous: "2026-11-09",
      next: "2026-12-07",
    });
  });

  it("has no previous week with nothing earlier; next is this week from an older week with nothing later", () => {
    expect(neighborWeeks({ previous: null, next: null }, "2026-11-23", now)).toEqual({ previous: null, next: "2026-12-07" });
    expect(neighborWeeks({ previous: null, next: null }, "2026-12-07", now)).toEqual({ previous: null, next: null });
    // Something logged after this week (a future date) doesn't count.
    expect(neighborWeeks({ previous: null, next: noon(2026, 12, 15) }, "2026-12-07", now).next).toBeNull();
  });
});

describe("plainWeekSteps", () => {
  it("steps one week, not past this week", () => {
    expect(plainWeekSteps("2026-11-23", "2026-12-10")).toEqual({ previous: "2026-11-16", next: "2026-11-30" });
    expect(plainWeekSteps("2026-12-07", "2026-12-10").next).toBeNull();
  });
});
