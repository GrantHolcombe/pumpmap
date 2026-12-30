import { describe, expect, it } from "vitest";
import type { Exercise } from "./api";
import { mergeCatalog, type MyExercises } from "./catalog";

const ex = (id: number, name: string, custom = false): Exercise => ({
  id,
  name,
  equipment: "Barbell",
  muscle_group: "Legs",
  custom,
  retired: false,
});

describe("mergeCatalog", () => {
  it("adds your counts to catalog rows and your custom exercises, sorted by name", () => {
    const catalog = [ex(1, "Back Squat"), ex(2, "bench press"), ex(3, "Deadlift")];
    const mine = {
      catalog: "0123456789abcdef",
      custom: [{ ...ex(90, "Cable Kickback", true), logged: 4 }],
      logged: { "1": 7, "999": 2 }, // 999: a retired exercise, not in the list
    };
    const list = mergeCatalog(catalog, mine);
    expect(list.map((e) => [e.id, e.logged])).toEqual([
      [1, 7],
      [2, 0],
      [90, 4],
      [3, 0],
    ]);
    expect(list.find((e) => e.id === 90)?.custom).toBe(true);
  });

  it("adds the days in the last 90, custom exercises too", () => {
    const mine = { catalog: "v", custom: [{ ...ex(90, "Cable Kickback", true), logged: 4 }], logged: { "1": 7 } };
    const days = (m: MyExercises) => mergeCatalog([ex(1, "Back Squat"), ex(3, "Deadlift")], m).map((e) => [e.id, e.days]);
    expect(days({ ...mine, days: { "1": 5, "90": 2 } })).toEqual([[1, 5], [90, 2], [3, 0]]);
    expect(days(mine)).toEqual([[1, 0], [90, 0], [3, 0]]); // from an older API
  });

  it("leaves the cached catalog rows untouched", () => {
    const catalog = [ex(1, "Back Squat")];
    mergeCatalog(catalog, { catalog: "v", custom: [], logged: { "1": 3 } });
    expect(catalog[0].logged).toBeUndefined();
  });

  it("keeps a custom exercise that shares a catalog name, ordered by id", () => {
    const list = mergeCatalog([ex(5, "Hip Thrust")], {
      catalog: "v",
      custom: [{ ...ex(80, "hip thrust", true), logged: 0 }],
      logged: {},
    });
    expect(list.map((e) => e.id)).toEqual([5, 80]);
  });
});
