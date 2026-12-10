// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import { clearPendingShare, pendingShare, routineHeat, setPendingShare, shareUrl } from "./share";

const ex = (...groups: string[]) => groups.map((muscle_group) => ({ muscle_group }));

describe("routineHeat", () => {
  it("shades each group against the most-trained one", () => {
    expect(routineHeat(ex("Back", "Back", "Arms"))).toMatchObject({ Back: 1, Arms: 0.5, Chest: 0 });
  });
  it("counts full body half toward every group", () => {
    expect(routineHeat(ex("Legs", "Full body"))).toMatchObject({ Legs: 1, Chest: 1 / 3 });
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
