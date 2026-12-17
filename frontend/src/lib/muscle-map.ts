// Muscles on the exercise demo's mannequin (Grant, 2026-12-17, trialled on the presses): the
// exercise's primary muscles glow in the accent colour and its secondaries in a lighter wash of
// it, brightest while the body moves (both lowering and lifting) and dimmer at the holds, as a
// cue for where to feel the work. The regions are the body map's 14 (lib/muscles.ts), so the
// catalog's muscles fold the same way (neck into traps, adductors into quads, abductors into
// glutes).
//
// Each vertex of the model gets a region from its main bone and where it sits on the body in the
// model's rest pose (standing, arms down): lib/mannequin.ts measures those; this file decides.
// Check a change on the regions sheet (`npm run poses:sheet -- muscles` in frontend/).
import type { Muscle } from "./api";
import { REGION_OF, type Region } from "./muscles";

/** Where a vertex sits in the rest pose, in centimetres. */
export interface VertexSpot {
  /** Its main bone, without the side or dots: "spine003", "upper_arm", "thigh". */
  bone: string;
  /** Height above the floor. */
  y: number;
  /** Distance out from the body's midline (either side). */
  out: number;
  /** In front of the middle of its body part at that height (negative: behind). */
  front: number;
  /** How far along its bone, for an arm or a leg: 0 at the joint nearer the body, 1 at the next. */
  along: number;
}

/** Landmarks of the rest pose, in centimetres. */
export interface Landmarks {
  /** The shoulder joints' height and their distance from the midline. */
  shoulderY: number;
  shoulderOut: number;
  /** The hip joints' height. */
  hipY: number;
  /** Where the neck meets the torso. */
  neckY: number;
}

const TORSO = /^(spine\d*|shoulder|pelvis|breast)$/;

/** On the pectorals: below the collarbones, down to a lower edge that's lowest at the breastbone
 * and rises toward the armpits, and not round the sides of the ribs (a band across the whole
 * front reads as a vest). The model is low-poly here (a vertex every 7 cm or so, none for a gap
 * at the breastbone), so this picks vertices and the shading fades between them. */
function pec(v: VertexSpot, m: Landmarks): boolean {
  const across = v.out / m.shoulderOut; // 0 at the breastbone, 1 at the shoulder joint
  if (across > 0.8) return false;
  return v.y <= m.shoulderY - 2 && v.y >= m.shoulderY - 20 + 12 * across * across;
}

/** The muscle region a vertex belongs to, if any (hands, feet, head and joints have none). */
export function regionAt(v: VertexSpot, m: Landmarks): Region | undefined {
  if (TORSO.test(v.bone)) {
    if (v.y > m.neckY) return v.front < 0 && v.y < m.neckY + 7 ? "traps" : undefined;
    if (v.front >= 0 && pec(v, m)) return "chest";
    // The deltoid caps the shoulder, front, side and back.
    if (v.out > m.shoulderOut - 5 && v.y > m.shoulderY - 12) return "shoulders";
    // The lats wrap round the flanks below the armpits.
    const flank = v.out > m.shoulderOut - 6 && v.front < 5 && v.y < m.shoulderY - 8 && v.y > m.hipY + 18;
    if (flank) return "lats";
    if (v.front >= 0) {
      if (v.y >= m.shoulderY - 20) return undefined; // collarbones, sternum, below the armpits
      return v.y >= m.hipY + 4 ? "abdominals" : undefined;
    }
    if (v.y >= m.shoulderY - 6) return "traps";
    if (v.y >= m.shoulderY - 32) return v.out > 7 ? "lats" : "middle back";
    if (v.y >= m.hipY + 8) return v.out > 11 && v.y > m.hipY + 18 ? "lats" : "lower back";
    return "glutes";
  }
  switch (v.bone) {
    case "upper_arm":
      if (v.along < 0.3) return "shoulders";
      return v.front >= 0 ? "biceps" : "triceps";
    case "forearm":
      return "forearms";
    case "thigh":
      if (v.front < 0 && v.y > m.hipY - 14) return "glutes";
      return v.front >= 0 ? "quadriceps" : "hamstrings";
    case "shin":
      return v.front < 0 && v.along < 0.75 ? "calves" : undefined;
    default:
      return undefined;
  }
}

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
