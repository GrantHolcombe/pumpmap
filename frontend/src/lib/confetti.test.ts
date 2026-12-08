import { describe, expect, it } from "vitest";
import { CELEBRATION_MS, CONFETTI_COLORS, confettiPieces } from "./confetti";

/** A small seeded generator, so the tests see the same pieces every run. */
function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 2 ** 32;
    return seed / 2 ** 32;
  };
}

describe("confettiPieces", () => {
  const pieces = confettiPieces(120, seeded(7));

  it("makes the number asked for, repeatably", () => {
    expect(pieces).toHaveLength(120);
    expect(confettiPieces(120, seeded(7))).toEqual(pieces);
  });

  it("fills the screen: every quarter gets pieces, thrown well away from the center", () => {
    const quarters = new Set(pieces.map((p) => `${p.dx > 0}${p.dy > 0}`));
    expect(quarters.size).toBe(4);
    for (const p of pieces) expect(Math.hypot(p.dx, p.dy + 10)).toBeGreaterThanOrEqual(25);
    expect(Math.max(...pieces.map((p) => Math.abs(p.dx)))).toBeGreaterThan(55);
  });

  it("finishes inside the celebration's time, so the auto-clear never cuts a piece off", () => {
    for (const p of pieces) {
      expect(p.delay).toBeGreaterThanOrEqual(0);
      expect((p.delay + p.duration) * 1000).toBeLessThanOrEqual(CELEBRATION_MS);
    }
  });

  it("uses only the palette, with strips and dots", () => {
    for (const p of pieces) expect(CONFETTI_COLORS).toContain(p.color);
    expect(pieces.some((p) => p.round)).toBe(true);
    expect(pieces.some((p) => !p.round && p.height > p.width)).toBe(true);
    for (const p of pieces.filter((p) => p.round)) expect(p.height).toBe(p.width);
  });
});
