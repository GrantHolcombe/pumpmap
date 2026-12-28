import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { dayKey } from "./lifting";
import { formatPeriod, groupByMonth, inPeriod, periodAxis, periodOf, plotPoints, stepPeriod } from "./periods";

const span = (view: "week" | "month" | "year", day: string) => {
  const p = periodOf(view, day);
  return [p.start, p.end];
};

describe("periodOf", () => {
  it("runs weeks Monday to Sunday, across a month or year end", () => {
    expect(span("week", "2026-12-28")).toEqual(["2026-12-28", "2027-01-03"]);
    expect(span("week", "2027-01-03")).toEqual(["2026-12-28", "2027-01-03"]);
    expect(span("week", "2027-01-04")).toEqual(["2027-01-04", "2027-01-10"]);
  });

  it("knows how long months and years are", () => {
    expect(span("month", "2026-12-31")).toEqual(["2026-12-01", "2026-12-31"]);
    expect(span("month", "2026-02-10")).toEqual(["2026-02-01", "2026-02-28"]);
    expect(span("month", "2028-02-10")).toEqual(["2028-02-01", "2028-02-29"]);
    expect(span("year", "2026-06-15")).toEqual(["2026-01-01", "2026-12-31"]);
  });

  it("includes both ends and nothing outside", () => {
    const nov = periodOf("month", "2026-11-15");
    expect(["2026-10-31", "2026-11-01", "2026-11-30", "2026-12-01"].map((d) => inPeriod(nov, d))).toEqual([
      false,
      true,
      true,
      false,
    ]);
  });
});

describe("stepPeriod", () => {
  const now = "2026-12-30";
  it("moves exactly one period", () => {
    expect(stepPeriod(periodOf("week", now), -1, now)).toBe("2026-12-27");
    expect(stepPeriod(periodOf("month", now), -1, now)).toBe("2026-11-30");
    expect(stepPeriod(periodOf("month", "2026-03-31"), -1, now)).toBe("2026-02-28");
    expect(stepPeriod(periodOf("year", now), -1, now)).toBe("2025-12-31");
    expect(stepPeriod(periodOf("month", "2026-01-31"), 1, now)).toBe("2026-02-28");
  });

  it("lands on today in the current period, and never goes past it", () => {
    expect(stepPeriod(periodOf("month", "2026-11-30"), 1, now)).toBe(now);
    expect(stepPeriod(periodOf("week", now), 1, now)).toBe(now);
  });
});

describe("formatPeriod", () => {
  it("names the period, with the year on a week from another one", () => {
    const now = "2026-12-30";
    expect(formatPeriod(periodOf("week", "2026-12-21"), now)).toBe("Dec 21 – 27");
    expect(formatPeriod(periodOf("week", "2025-06-04"), now)).toBe("Jun 2 – 8, 2025");
    expect(formatPeriod(periodOf("month", "2026-11-30"), now)).toBe("November 2026");
    expect(formatPeriod(periodOf("year", "2025-11-30"), now)).toBe("2025");
  });
});

describe("plotPoints", () => {
  const p = (day: string, value: number) => ({ day, value });

  it("spaces days by date and leaves out other periods", () => {
    const series = [p("2026-10-31", 1), p("2026-11-01", 2), p("2026-11-03", 3), p("2026-11-30", 4), p("2026-12-01", 5)];
    expect(plotPoints(series, periodOf("month", "2026-11-10")).map((q) => [q.x, q.value])).toEqual([
      [0, 2],
      [2, 3],
      [29, 4],
    ]);
  });

  it("averages each month of a year, and skips empty months", () => {
    const series = [p("2025-12-31", 99), p("2026-01-01", 180), p("2026-01-31", 184), p("2026-04-10", 178)];
    expect(plotPoints(series, periodOf("year", "2026-04-10"))).toEqual([
      { day: "2026-01-01", value: 182, x: 0 },
      { day: "2026-04-01", value: 178, x: 3 },
    ]);
  });

  it("is empty when nothing was logged", () => {
    expect(plotPoints([p("2026-01-01", 1)], periodOf("week", "2026-11-10"))).toEqual([]);
  });
});

describe("daylight saving (Los Angeles)", () => {
  const before = process.env.TZ;
  beforeEach(() => (process.env.TZ = "America/Los_Angeles"));
  afterEach(() => {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  });

  it("keeps days whole in the 23 and 25 hour weeks", () => {
    // Sanity: the zone took effect (clocks went forward on March 8, 2026).
    expect(new Date(2026, 2, 8, 12).getTimezoneOffset()).toBe(420);
    expect(new Date(2026, 2, 7, 12).getTimezoneOffset()).toBe(480);
    expect(span("week", "2026-03-08")).toEqual(["2026-03-02", "2026-03-08"]);
    expect(span("month", "2026-03-31")).toEqual(["2026-03-01", "2026-03-31"]);
    const march = plotPoints(
      ["2026-03-07", "2026-03-08", "2026-03-09"].map((day) => ({ day, value: 1 })),
      periodOf("month", "2026-03-08"),
    );
    expect(march.map((q) => q.x)).toEqual([6, 7, 8]);
    expect(periodAxis(periodOf("month", "2026-11-15")).last).toBe(29);
  });

  it("puts a measurement near midnight on its local day", () => {
    const nov = periodOf("month", "2026-11-30");
    expect(inPeriod(nov, dayKey("2026-12-01T07:30:00Z"))).toBe(true); // 11:30 pm on the 30th
    expect(inPeriod(nov, dayKey("2026-12-01T08:30:00Z"))).toBe(false);
  });
});

describe("periodAxis", () => {
  it("covers the whole period", () => {
    const week = periodAxis(periodOf("week", "2026-12-28"));
    expect([week.last, week.ticks.length, week.ticks[0]!.label]).toEqual([6, 7, "Mon"]);
    const month = periodAxis(periodOf("month", "2026-02-01"));
    expect([month.last, month.ticks.map((t) => t.x)]).toEqual([27, [0, 7, 14, 21]]);
    const year = periodAxis(periodOf("year", "2026-02-01"));
    expect([year.last, year.ticks.length]).toEqual([11, 12]);
  });
});

it("groups by month in the order given", () => {
  const days = ["2026-12-02", "2026-12-01", "2026-10-05"];
  expect(groupByMonth(days, (d) => d)).toEqual([
    { month: "2026-12", items: ["2026-12-02", "2026-12-01"] },
    { month: "2026-10", items: ["2026-10-05"] },
  ]);
});
