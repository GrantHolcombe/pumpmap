// The page scripts/celebration.ts opens: draws the move with the demo renderer and hands back one
// sheet of frames, cropped alike, on a clear background (the screen behind it is a dark overlay in
// both themes, so there's one set of colours).
import { createStage } from "../../src/lib/mannequin";
import { SHEET } from "../../src/lib/pr-move";
import type { BodyShape } from "../../src/lib/session";
import { CELEBRATION } from "./move";

const COLORS = { body: "#c9ced8", outline: "#5d6573", prop: "#ff7a1a", bar: "#9aa1ad", muscle: "#ff7a1a", cable: "#f2f3f5" };
/** Drawn this much bigger, then scaled down, for smooth edges. */
const DRAWN = 1100;

/** A crop, as shares of the drawing: x, y, width, height. */
export type Box = [number, number, number, number];

/** Without a `box`, only the tightest one round the whole move comes back; with it, the sheet as a PNG. */
async function draw(o: { shape: BodyShape; box?: Box }): Promise<{ tight: Box; sheet?: string }> {
  const canvas = document.createElement("canvas");
  canvas.style.cssText = `position:absolute;left:-9999px;width:${DRAWN}px;height:${DRAWN}px`;
  document.body.append(canvas);
  const stage = await createStage(canvas, CELEBRATION, COLORS, undefined, o.shape);
  stage.setView("threeQuarter");
  const frames = SHEET.columns * SHEET.rows;
  const images: HTMLImageElement[] = [];
  for (let i = 0; i < frames; i++) {
    const img = new Image();
    img.src = stage.snapshot(i / (frames - 1), 0);
    await img.decode();
    images.push(img);
  }
  stage.dispose();
  canvas.remove();

  // Every frame on top of the others, small: what's drawn on anywhere is the box.
  const n = 275;
  const small = Object.assign(document.createElement("canvas"), { width: n, height: n });
  const s = small.getContext("2d", { willReadFrequently: true })!;
  for (const img of images) s.drawImage(img, 0, 0, n, n);
  const { data } = s.getImageData(0, 0, n, n);
  let [x0, y0, x1, y1] = [n, n, 0, 0];
  for (let p = 0; p < n * n; p++)
    if (data[p * 4 + 3]! > 0) {
      const [x, y] = [p % n, Math.floor(p / n)];
      [x0, x1, y0, y1] = [Math.min(x0, x), Math.max(x1, x), Math.min(y0, y), Math.max(y1, y)];
    }
  const tight: Box = [x0 / n, y0 / n, (x1 + 1 - x0) / n, (y1 + 1 - y0) / n];
  if (!o.box) return { tight };

  const { columns, rows, width, height } = SHEET;
  const [bx, by, bw, bh] = o.box;
  // To fit a frame with a pixel to spare on every side, centred.
  const scale = Math.min((width - 2) / bw, (height - 2) / bh);
  const sheet = Object.assign(document.createElement("canvas"), { width: width * columns, height: height * rows });
  const c = sheet.getContext("2d")!;
  c.imageSmoothingQuality = "high";
  images.forEach((img, i) => {
    const [w, h] = [bw * scale, bh * scale];
    const at = [(i % columns) * width + (width - w) / 2, Math.floor(i / columns) * height + (height - h) / 2] as const;
    c.drawImage(img, bx * img.naturalWidth, by * img.naturalHeight, bw * img.naturalWidth, bh * img.naturalHeight, ...at, w, h);
  });
  return { tight, sheet: sheet.toDataURL("image/png") };
}
export type Draw = typeof draw;
Object.assign(window, { draw });
document.body.dataset.ready = "1";
