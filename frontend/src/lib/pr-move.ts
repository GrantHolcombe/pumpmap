// The mannequin's victory move on the new-PR screen (components/PrCelebration.vue): one sheet of
// frames per body build, drawn ahead of time by `npm run celebration` (scripts/celebration.ts), so
// it needs no 3D on the phone. A sheet stepped through in CSS, rather than an animated image, starts
// from its first frame every time and can stand still on its last (reduced motion).
//
// It's fetched when the log form says "New PR if you log this", so most visits never download it.
// If it isn't there by the time the PR is logged (offline, a slow connection), the screen goes
// without it: a PR never waits for a picture.
import hips from "../assets/celebration/pr-move-hips.webp?url";
import shoulders from "../assets/celebration/pr-move-shoulders.webp?url";
import type { BodyShape } from "./session";

/** How the sheet is laid out (left to right, then down), and a frame's size in it. */
export const SHEET = { columns: 9, rows: 4, width: 146, height: 330 };
/** How long the move takes; it then holds the last frame until the screen clears. */
export const MOVE_MS = 2100;

const URLS: Record<BodyShape, string> = { hips, shoulders };
const ready = new Set<BodyShape>();
const loading = new Set<BodyShape>();

/** Fetch a build's sheet, unless the person asked to save data. */
export async function loadMove(shape: BodyShape): Promise<void> {
  if (ready.has(shape) || loading.has(shape)) return;
  if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
  loading.add(shape);
  try {
    const img = new Image();
    img.src = URLS[shape];
    await img.decode();
    ready.add(shape);
  } catch {
    // Offline or cut off: the next PR tries again.
  } finally {
    loading.delete(shape);
  }
}

/** The sheet's address, once it has been fetched. */
export const readyMove = (shape: BodyShape): string | undefined => (ready.has(shape) ? URLS[shape] : undefined);
