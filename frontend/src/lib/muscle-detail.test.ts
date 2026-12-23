import { describe, expect, it } from "vitest";
import { BELLIES, BUILD_BELLIES, MAP, detailMap, glowMap, inside, smooth } from "./muscle-detail";
import { REGIONS, type Region } from "./muscles";
import type { BodyShape } from "./session";

/** The map's height and crease at a spot, in centimetres on the rest pose. */
function at(side: "front" | "back", out: number, y: number, shape: BodyShape = "shoulders") {
  const m = detailMap(shape);
  const c = Math.floor(out * MAP.perCm) + (side === "back" ? m.width / 2 : 0);
  const i = 2 * (Math.floor(y * MAP.perCm) * m.width + c);
  return { height: m.data[i]!, crease: m.data[i + 1]! };
}

describe("muscle detail map", () => {
  it("tells inside from outside, and how far", () => {
    const square = [[0, 0], [10, 0], [10, 10], [0, 10]] as const;
    expect(inside(5, 5, square)).toBeCloseTo(5);
    expect(inside(5, 1, square)).toBeCloseTo(1);
    expect(inside(5, 13, square)).toBeCloseTo(-3);
  });

  it("smooths an outline through its own points", () => {
    const { outline } = BELLIES[0]!;
    const curve = smooth(outline, 4);
    expect(curve).toHaveLength(outline.length * 4);
    outline.forEach((p, i) => expect(curve[i * 4]).toEqual([...p]));
  });

  it("raises the pecs, abs and lats on their own side of the body only", () => {
    expect(at("front", 8, 133).height).toBeGreaterThan(1.5);
    expect(at("front", 3.5, 110).height).toBeGreaterThan(0.5);
    expect(at("back", 12, 118).height).toBeGreaterThan(1.5);
    // The front of the throat and the breastbone's lower end have no muscle drawn.
    expect(at("front", 0.5, 150).height).toBe(0);
    expect(at("front", 4, 123).height).toBe(0);
  });

  it("leaves a crease between ab rows", () => {
    const gap = at("front", 3, 113.5);
    const belly = at("front", 3, 110);
    expect(belly.crease).toBe(0);
    expect(gap.crease).toBeGreaterThan(0.3);
    expect(gap.height).toBeLessThan(belly.height / 2);
  });

  it("keeps every outline on the half it is drawn for", () => {
    for (const b of Object.values(BUILD_BELLIES).flat())
      for (const [out, y] of smooth(b.outline)) {
        expect(out, b.name).toBeGreaterThan(0);
        expect(out, b.name).toBeLessThan(MAP.out);
        expect(y, b.name).toBeGreaterThan(0);
        expect(y, b.name).toBeLessThan(MAP.up);
      }
  });
});

describe("the wider-hips build's muscles", () => {
  it("draws the chest and abs its own way, and still draws every region", () => {
    const row = (name: string) => BUILD_BELLIES.hips.find((b) => b.name === name);
    expect(row("pec")!.outline).not.toEqual(BELLIES.find((b) => b.name === "pec")!.outline);
    expect(new Set(BUILD_BELLIES.hips.map((b) => b.region))).toEqual(new Set(BELLIES.map((b) => b.region)));
    // Two lines across the abs, not three: no crease where the first build's top one is.
    expect(at("front", 3, 113.5, "hips").crease).toBe(0);
    expect(at("front", 3, 108.3, "hips").crease).toBeGreaterThan(0.3);
    expect(row("abs 4")).toBeUndefined();
  });

  it("draws the limbs flatter", () => {
    expect(at("front", 8, 72, "hips").height).toBeLessThan(at("front", 8, 72).height);
  });

  it("bounds the glow by its own outlines", () => {
    const { width } = detailMap();
    const i = Math.floor(113.5 * MAP.perCm) * width + 3 * MAP.perCm;
    expect(glowMap({ abdominals: 1 }, "hips")[i]).toBe(255);
    expect(glowMap({ abdominals: 1 })[i]).toBeLessThan(20);
  });
});

describe("muscle glow", () => {
  /** The regions lit at a spot, each tried alone. */
  const regionsAt = (side: "front" | "back", out: number, y: number) => REGIONS.filter((r) => glowAt({ [r]: 1 }, side, out, y) > 127);
  function glowAt(levels: Partial<Record<Region, number>>, side: "front" | "back", out: number, y: number) {
    const { width } = detailMap();
    return glowMap(levels)[Math.floor(y * MAP.perCm) * width + Math.floor(out * MAP.perCm) + (side === "back" ? width / 2 : 0)]!;
  }

  it("lights each region where it is on the body, and no other", () => {
    const spots: [Region, "front" | "back", number, number][] = [
      ["chest", "front", 8, 133],
      ["abdominals", "front", 3.5, 110],
      ["abdominals", "front", 11, 105],
      ["traps", "back", 4, 140],
      ["middle back", "back", 13, 135],
      ["lats", "back", 12, 118],
      ["lower back", "back", 1.5, 105],
      ["shoulders", "front", 21, 137],
      ["shoulders", "back", 21, 137],
      ["biceps", "front", 26, 124],
      ["triceps", "back", 24.5, 125],
      ["forearms", "front", 40, 110],
      ["glutes", "back", 9, 86],
      ["quadriceps", "front", 8, 72],
      ["quadriceps", "front", 3, 77], // the adductors
      ["hamstrings", "back", 11, 65],
      ["calves", "back", 5, 38],
    ];
    for (const [region, side, out, y] of spots) expect(regionsAt(side, out, y), `${side} ${out}, ${y}`).toEqual([region]);
    expect(new Set(spots.map((s) => s[0]))).toEqual(new Set(REGIONS));
  });

  it("leaves the head, hands, feet, kneecaps and shins plain", () => {
    for (const [out, y] of [[2, 162], [48, 92], [6, 3], [8, 49], [9, 33]] as const) expect(regionsAt("front", out, y)).toEqual([]);
  });

  it("stops at the muscle's edge, leaving the grooves between ab rows unlit", () => {
    expect(glowAt({ abdominals: 1 }, "front", 3, 110)).toBe(255);
    expect(glowAt({ abdominals: 1 }, "front", 3, 113.5)).toBeLessThan(20);
  });

  it("shows a secondary as strongly as its level says, and nothing without muscles", () => {
    expect(glowAt({ chest: 0.4 }, "front", 8, 133)).toBe(102);
    expect(glowMap({}).some((x) => x > 0)).toBe(false);
  });
});
