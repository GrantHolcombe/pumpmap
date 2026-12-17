// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import { clearPendingShare, pendingShare, routineHeat, setPendingShare, shareUrl } from "./share";

const ex = (...groups: string[]) => groups.map((muscle_group) => ({ muscle_group }));

describe("routineHeat", () => {
  it("shades every region of a group for exercises without muscles", () => {
    expect(routineHeat(ex("Back", "Back", "Arms"))).toMatchObject({ lats: 1, traps: 1, biceps: 0.5, chest: 0 });
  });
  it("counts full body without muscles half toward every region", () => {
    expect(routineHeat(ex("Legs", "Full body"))).toMatchObject({ quadriceps: 1, chest: 1 / 3 });
  });
  it("counts primary muscles fully and secondary ones half", () => {
    const bench = { muscle_group: "Chest", primary_muscles: ["chest"], secondary_muscles: ["shoulders", "triceps"] };
    const pushdown = { muscle_group: "Arms", primary_muscles: ["triceps"], secondary_muscles: [] };
    expect(routineHeat([bench, pushdown])).toMatchObject({ triceps: 1, chest: 2 / 3, shoulders: 1 / 3, lats: 0 });
  });
  it("is blank for cardio, Other, or nothing", () => {
    for (const list of [ex("Cardio", "Other"), []]) {
      expect(Object.values(routineHeat(list)).every((n) => n === 0)).toBe(true);
    }
  });
});

describe("pending share", () => {
  beforeEach(() => localStorage.clear());

  it("waits through sign-in", () => {
    expect(pendingShare()).toBeNull();
    setPendingShare("abc");
    expect(pendingShare()).toBe("abc");
    clearPendingShare();
    expect(pendingShare()).toBeNull();
  });
  it("is forgotten after an hour", () => {
    setPendingShare("abc", 0);
    expect(pendingShare(59 * 60_000)).toBe("abc");
    expect(pendingShare(60 * 60_000)).toBeNull();
  });
  it("ignores anything else saved there", () => {
    localStorage.setItem("pumpmap.pendingShare", "nonsense");
    expect(pendingShare()).toBeNull();
  });
});

it("links to /r/", () => {
  expect(shareUrl("abc", "https://pumpmap.app")).toBe("https://pumpmap.app/r/abc");
});
