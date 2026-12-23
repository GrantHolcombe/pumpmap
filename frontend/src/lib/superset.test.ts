import { describe, expect, it } from "vitest";
import { canLink, isLinked, labels, link, move, removeAt, routineLine, setRounds, supersetsOf, unlink } from "./superset";

const ex = (id: number, muscle_group = "Chest") => ({
  id,
  name: `E${id}`,
  muscle_group,
  superset: null as number | null,
  rounds: null as number | null,
});
const five = [1, 2, 3, 4, 5].map((id) => ex(id));
const show = (items: typeof five) => items.map((e, i) => `${labels(items)[i]}:${e.id}`).join(" ");

describe("linking", () => {
  it("groups neighbours, three rounds to start with", () => {
    const items = link(five, 1);
    expect(show(items)).toBe("1:1 A1:2 A2:3 2:4 3:5");
    expect(supersetsOf(items)).toEqual([{ first: 2, size: 2, rounds: 3 }]);
    expect([isLinked(items, 0), isLinked(items, 1), isLinked(items, 2)]).toEqual([false, true, false]);
  });

  it("grows a superset, joins two, and numbers them in order", () => {
    expect(show(link(link(five, 1), 2))).toBe("1:1 A1:2 A2:3 A3:4 2:5");
    const two = link(link(five, 3), 0);
    expect(show(two)).toBe("A1:1 A2:2 1:3 B1:4 B2:5");
    expect(show(link(link(two, 1), 2))).toBe("A1:1 A2:2 A3:3 A4:4 A5:5");
  });

  it("keeps the rounds already chosen", () => {
    const items = setRounds(link(five, 1), 1, 5);
    expect(supersetsOf(link(items, 0))).toEqual([{ first: 1, size: 3, rounds: 5 }]);
    expect(setRounds(items, 1, 99)[1]!.rounds).toBe(20);
    expect(setRounds(items, 1, 0)[1]!.rounds).toBe(1);
  });

  it("splits, leaving no superset of one", () => {
    const four = link(link(link(five, 0), 1), 2);
    expect(show(unlink(four, 1))).toBe("A1:1 A2:2 B1:3 B2:4 1:5");
    expect(show(unlink(four, 0))).toBe("1:1 A1:2 A2:3 A3:4 2:5");
    expect(supersetsOf(unlink(link(five, 0), 0))).toEqual([]);
  });

  it("refuses cardio, the same exercise twice, and the last row", () => {
    expect(canLink([ex(1), ex(2, "Cardio")], 0)).toBe(false);
    expect(canLink([ex(1), ex(1)], 0)).toBe(false);
    const pair = link([ex(1), ex(2), ex(1)], 0);
    expect(canLink(pair, 1)).toBe(false);
    expect(link(pair, 1)).toBe(pair);
    expect(canLink(five, 4)).toBe(false);
  });
});

describe("moving and removing", () => {
  const items = link(link(five, 1), 2); // 1, (2 3 4), 5
  it("trades places inside a superset", () => {
    expect(show(move(items, 1, 1))).toBe("1:1 A1:3 A2:2 A3:4 2:5");
  });
  it("leaves the superset at its edge", () => {
    expect(show(move(items, 3, 1))).toBe("1:1 A1:2 A2:3 2:5 3:4");
    expect(show(move(items, 1, -1))).toBe("1:2 2:1 A1:3 A2:4 3:5");
  });
  it("goes past a whole superset", () => {
    expect(show(move(items, 0, 1))).toBe("A1:2 A2:3 A3:4 1:1 2:5");
    expect(show(move(items, 4, -1))).toBe("1:1 2:5 A1:2 A2:3 A3:4");
  });
  it("does nothing past the ends", () => {
    expect(move(items, 0, -1)).toBe(items);
    expect(move(items, 4, 1)).toBe(items);
  });
  it("removing one of two ends the superset", () => {
    expect(show(removeAt(link(five, 0), 0))).toBe("1:2 2:3 3:4 4:5");
    expect(show(removeAt(items, 2))).toBe("1:1 A1:2 A2:4 2:5");
  });
});

it("reads as a line", () => {
  expect(routineLine(link(five.slice(0, 3), 1))).toBe("E1 · E2 + E3");
  expect(routineLine([])).toBe("");
});
