import { describe, expect, it } from "vitest";
import {
  bodyStatsOn,
  checkValue,
  CONSENT_VERSION,
  convertStat,
  feetAndInches,
  formatChange,
  formatStat,
  needsNewConsent,
  statSeries,
  statSummary,
  unitFor,
  type BodyStat,
} from "./body-stats";
import type { User } from "./session";

const user = (more: Partial<User> = {}): User => ({ id: 1, email: "a@b.c", unit: "lb", ...more });
let nextId = 1;
const stat = (kind: BodyStat["kind"], value: number, unit: BodyStat["unit"], measured_at: string): BodyStat => ({
  id: nextId++,
  kind,
  value,
  unit,
  measured_at,
});

describe("consent", () => {
  it("is off until agreed to the current wording", () => {
    expect(bodyStatsOn(user())).toBe(false);
    expect(bodyStatsOn(user({ body_stats_consent_at: null }))).toBe(false);
    const on = user({ body_stats_consent_at: "2026-12-08T10:00:00Z", body_stats_consent_version: CONSENT_VERSION });
    expect(bodyStatsOn(on)).toBe(true);
    expect(needsNewConsent(on)).toBe(false);
  });

  it("asks again after the wording changes", () => {
    const old = user({ body_stats_consent_at: "2026-12-08T10:00:00Z", body_stats_consent_version: CONSENT_VERSION - 1 });
    expect(bodyStatsOn(old)).toBe(false);
    expect(needsNewConsent(old)).toBe(true);
    expect(needsNewConsent(user())).toBe(false);
  });
});

describe("units", () => {
  it("follows the weight unit: lb with inches, kg with centimetres", () => {
    expect([unitFor("weight", "lb"), unitFor("height", "lb"), unitFor("body_fat", "lb")]).toEqual(["lb", "in", "%"]);
    expect([unitFor("weight", "kg"), unitFor("height", "kg"), unitFor("body_fat", "kg")]).toEqual(["kg", "cm", "%"]);
  });

  it("converts within a kind", () => {
    expect(convertStat(100, "kg", "lb")).toBeCloseTo(220.46, 2);
    expect(convertStat(70, "in", "cm")).toBeCloseTo(177.8, 5);
    expect(convertStat(177.8, "cm", "in")).toBeCloseTo(70, 5);
    expect(convertStat(18, "%", "%")).toBe(18);
    expect(() => convertStat(70, "in", "lb")).toThrow();
  });

  it("shows height as feet and inches to the half inch", () => {
    expect(feetAndInches(70)).toEqual([5, 10]);
    expect(feetAndInches(70.4)).toEqual([5, 10.5]);
    expect(feetAndInches(71.9)).toEqual([6, 0]);
    expect(formatStat(70.5, "in")).toBe("5 ft 10.5 in");
    expect(formatStat(177.84, "cm")).toBe("177.8 cm");
    expect(formatStat(18.5, "%")).toBe("18.5%");
    expect(formatStat(181.44, "lb")).toBe("181.4 lb");
  });

  it("writes changes with a sign, heights in plain inches", () => {
    expect(formatChange(-2.04, "lb")).toBe("−2 lb");
    expect(formatChange(1.25, "%")).toBe("+1.3%");
    expect(formatChange(0.5, "in")).toBe("+0.5 in");
    expect(formatChange(0.01, "kg")).toBe("No change");
  });
});

describe("checkValue", () => {
  it("matches the API's ranges", () => {
    expect(checkValue("weight", 180, "lb")).toBe("");
    expect(checkValue("weight", 1200, "lb")).toBe("Weight should be between 40 and 1000 lb.");
    expect(checkValue("body_fat", 1, "%")).toMatch(/between 2 and 70/);
    expect(checkValue("height", 250, "cm")).toMatch(/between 90 and 245 cm/);
    expect(checkValue("height", 70, "in")).toBe("");
  });

  it("needs a number in the right unit", () => {
    expect(checkValue("weight", NaN, "kg")).toBe("Enter your weight.");
    expect(checkValue("height", 70, "lb")).toBe("Height can't be in lb.");
  });
});

describe("series and summary", () => {
  const stats = [
    stat("weight", 82, "kg", "2026-12-01T07:00:00"),
    stat("weight", 181, "lb", "2026-12-03T07:00:00"),
    // A second weigh-in the same day: the day's last one counts.
    stat("weight", 180, "lb", "2026-12-03T20:00:00"),
    stat("body_fat", 20, "%", "2026-12-02T07:00:00"),
  ];

  it("is one point per day, in the display unit, oldest first", () => {
    expect(statSeries(stats, "weight", "lb")).toEqual([
      { day: "2026-12-01", value: 180.8 },
      { day: "2026-12-03", value: 180 },
    ]);
    expect(statSeries(stats, "body_fat", "%")).toEqual([{ day: "2026-12-02", value: 20 }]);
    expect(statSeries(stats, "height", "in")).toEqual([]);
  });

  it("sums up latest, change since first and count", () => {
    const s = statSummary(stats, "weight", "lb")!;
    expect(s.latest).toBe(180);
    expect(s.change).toBeCloseTo(-0.78, 2);
    expect(s.count).toBe(3);
    expect(statSummary(stats, "height", "in")).toBeNull();
  });
});
