// The new-PR screen's move holds up on the real model, as the demos' tests ask of them, and the
// sheets the app ships are laid out the way it steps through them.
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { clashes, poser } from "../../src/lib/mannequin";
import { SHEET } from "../../src/lib/pr-move";
import { CELEBRATION } from "./move";

const file = readFileSync(new URL("../../src/assets/mannequin/mannequin.glb", import.meta.url));
const glb = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
const FRAMES = SHEET.columns * SHEET.rows;
const MOMENTS = Array.from({ length: FRAMES }, (_, i) => i / (FRAMES - 1));

describe.each(["shoulders", "hips"] as const)("the celebration, %s build", (shape) => {
  it("puts no part of the body through another or the floor", async () => {
    const c = (await clashes(glb, shape))(CELEBRATION);
    const found = MOMENTS.flatMap((t) => [
      ...[c.body(t)].filter((o) => o && o.depth > 2),
      ...[c.floor(t)].filter((o) => o && o.depth > 1.5),
    ].map((o) => `${o!.what} ${o!.depth.toFixed(1)} cm into ${o!.into} at ${t.toFixed(2)}`));
    expect(found).toEqual([]);
  });

  it("ships a sheet with every frame, small enough to fetch at the gym", async () => {
    const sheet = readFileSync(new URL(`../../src/assets/celebration/pr-move-${shape}.webp`, import.meta.url));
    const { width, height, hasAlpha } = await sharp(sheet).metadata();
    expect({ width, height, hasAlpha }).toEqual({ width: SHEET.width * SHEET.columns, height: SHEET.height * SHEET.rows, hasAlpha: true });
    expect(sheet.length).toBeLessThan(150 * 1024);
  });
});

it("jumps clear of the floor, and moves without a joint snapping", async () => {
  const pose = await poser(glb);
  const steps = Array.from({ length: 85 }, (_, i) => pose(CELEBRATION, i / 84)); // every 25 ms
  const feet = steps.map((m) => Math.min(m.ankles[0][1], m.ankles[1][1]));
  expect(Math.max(...feet) - feet[0]!).toBeGreaterThan(20);
  const snaps = steps.slice(1).flatMap((m, i) =>
    Object.entries(m.joints).flatMap(([name, q]) => {
      const turned = (q.angleTo(steps[i]!.joints[name]!) * 180) / Math.PI;
      return turned > 40 ? [`${name} ${turned.toFixed(0)}° at ${((i + 1) / 84).toFixed(2)}`] : [];
    }),
  );
  expect(snaps).toEqual([]);
  const twisted = steps.flatMap((m, i) => m.wristTwists.flatMap((w) => (w > 60 ? [`wrist ${w.toFixed(0)}° at ${(i / 84).toFixed(2)}`] : [])));
  expect(twisted).toEqual([]);
});
