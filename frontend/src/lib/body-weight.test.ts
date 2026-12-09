// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import type { BodyStat } from "./body-stats";
import { bodyWeightOn, setBodyStats, useWeighIns, weighIns, withLoad } from "./body-weight";
import { convert, type LogEntry } from "./lifting";
import { session, type User } from "./session";

const bodyStats = vi.fn(async (): Promise<BodyStat[]> => []);
vi.mock("./api", () => ({ api: { bodyStats: () => bodyStats() } }));

// Noon local time, so the day is the same in any time zone.
const noon = (day: string) => {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, d, 12).toISOString();
};
let id = 0;
const stat = (day: string, value: number, unit: BodyStat["unit"] = "kg", kind: BodyStat["kind"] = "weight"): BodyStat => ({
  id: ++id,
  kind,
  value,
  unit,
  measured_at: noon(day),
});
const log = (day: string, over: Partial<LogEntry> = {}): LogEntry => ({
  id: ++id,
  exercise_id: 1,
  weight: 0,
  unit: "kg",
  reps: 10,
  sets: 3,
  set_details: [],
  performed_at: noon(day),
  ...over,
});

describe("weighIns", () => {
  it("keeps weights only, oldest first, in kg", () => {
    const list = weighIns([stat("2026-12-05", 176, "lb"), stat("2026-12-01", 24, "%", "body_fat"), stat("2026-12-01", 81)]);
    expect(list.map((w) => w.day)).toEqual(["2026-12-01", "2026-12-05"]);
    expect(list[0]!.kg).toBe(81);
    expect(list[1]!.kg).toBeCloseTo(convert(176, "lb", "kg"));
  });
});

describe("bodyWeightOn", () => {
  const list = weighIns([stat("2026-12-01", 80), stat("2026-12-08", 78)]);

  it("uses the last weigh-in on or before the day", () => {
    expect(bodyWeightOn(list, noon("2026-12-05"))).toBe(80);
    expect(bodyWeightOn(list, noon("2026-12-08"))).toBe(78);
    expect(bodyWeightOn(list, noon("2026-12-20"))).toBe(78);
  });

  it("uses the first weigh-in for entries before any", () => {
    expect(bodyWeightOn(list, noon("2026-11-01"))).toBe(80);
  });

  it("is null with no weigh-ins", () => {
    expect(bodyWeightOn([], noon("2026-12-05"))).toBeNull();
  });
});

describe("withLoad", () => {
  const list = weighIns([stat("2026-12-01", 80), stat("2026-12-08", 78)]);

  it("attaches the exercise's rule and that day's body weight", () => {
    const [a, b] = withLoad([log("2026-12-02"), log("2026-12-09")], () => ({ body_weight_pct: 100 }), list);
    expect(a!.load).toEqual({ pct: 100, assisted: false, bodyKg: 80 });
    expect(b!.load).toEqual({ pct: 100, assisted: false, bodyKg: 78 });
  });

  it("leaves weighted exercises alone", () => {
    const entries = [log("2026-12-02", { weight: 100 })];
    expect(withLoad(entries, () => ({ body_weight_pct: null }), list)[0]).toBe(entries[0]);
  });
});

describe("useWeighIns", () => {
  const user = (over: Partial<User>) =>
    ({ id: 7, unit: "kg", body_stats_consent_at: "2026-12-01T00:00:00Z", body_stats_consent_version: 1, ...over }) as User;

  beforeEach(() => {
    bodyStats.mockClear();
    setBodyStats([]);
  });

  it("loads the signed-in user's weigh-ins once body stats are on", async () => {
    bodyStats.mockResolvedValueOnce([stat("2026-12-01", 80)]);
    session.user = user({ id: 8 });
    const list = useWeighIns();
    await vi.waitFor(() => expect(list.value).toHaveLength(1));
    expect(bodyStats).toHaveBeenCalledTimes(1);
    useWeighIns(); // a second screen doesn't load them again
    await nextTick();
    expect(bodyStats).toHaveBeenCalledTimes(1);
  });

  it("is empty, and loads nothing, with body stats off", async () => {
    session.user = user({ id: 9, body_stats_consent_at: null, body_stats_consent_version: null });
    const list = useWeighIns();
    await nextTick();
    expect(list.value).toEqual([]);
    expect(bodyStats).not.toHaveBeenCalled();
  });
});
