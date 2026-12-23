// The body map's artwork (components/BodyMap.vue draws it): the exercise demos' 3D mannequin seen
// straight on, traced to static SVG paths so these screens need no 3D (Grant, 2026-12-17: one
// source for the figure). The paths are lib/body-art.json: don't edit them by hand. Change the
// muscles in lib/muscle-detail.ts or the body in lib/body-build.ts, then run
// `npm run body:art -- --write` and look at the sheet it draws.
//
// Regions are shapes for the right half of the drawing, clipped to the outline so they follow its
// edges; the left half is the same mirrored around x = 100. A muscle can be several shapes.
//
// Two figures, picked in Settings > Body map figure (app_user.body_shape): broader shoulders (the
// default) or wider hips. A display preference only, so the code and the UI describe the drawing,
// never a gender.
import type { Region } from "./muscles";
import type { BodyShape } from "./session";
import art from "./body-art.json";

export interface RegionShape {
  region: Region;
  d: string;
}

export interface Figure {
  outline: string;
  front: RegionShape[];
  back: RegionShape[];
}

export const FIGURES = art as Record<BodyShape, Figure>;
