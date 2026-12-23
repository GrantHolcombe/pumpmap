// Muscles on the exercise demo's mannequin (Grant, 2026-12-17, trialled on the presses): the
// exercise's primary muscles glow in the accent colour and its secondaries in a lighter wash of
// it, brightest while the body moves (both lowering and lifting) and dimmer at the holds, as a
// cue for where to feel the work. The regions are the body map's 14 (lib/muscles.ts), so the
// catalog's muscles fold the same way (neck into traps, adductors into quads, abductors into
// glutes).
//
// Where each region is on the body is drawn in lib/muscle-detail.ts, by the same outlines that
// shape the muscles. Check a change on the regions sheet (`npm run poses:sheet -- muscles` in
// frontend/).
import type { Muscle } from "./api";
import { REGION_OF, type Region } from "./muscles";

/** How strongly a primary and a secondary muscle show (0 none, 1 the accent colour itself). */
export const PRIMARY = 0.85;
export const SECONDARY = 0.4;

/** How strongly each region shows for an exercise's muscles. A region named both ways (two of
 * the catalog's muscles fold into it) shows as primary. */
export function muscleLevels(primary: readonly Muscle[], secondary: readonly Muscle[]): Partial<Record<Region, number>> {
  const out: Partial<Record<Region, number>> = {};
  for (const m of secondary) out[REGION_OF[m]] = SECONDARY;
  for (const m of primary) out[REGION_OF[m]] = PRIMARY;
  return out;
}
