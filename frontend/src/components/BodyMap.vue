<script setup lang="ts">
// Front and back body outline with each muscle region shaded by `heat` (0–1, by region name from
// lib/muscles.ts). The artwork and the two figures (Broader shoulders / Wider hips) are in
// lib/body-figures.ts. Colors come from the theme tokens (light and dark). The list beside the map
// carries the same information in words, so the drawing is aria-hidden.
import { computed } from "vue";
import { FIGURES } from "../lib/body-figures";
import type { Region } from "../lib/muscles";
import type { BodyShape } from "../lib/session";

const props = withDefaults(defineProps<{ heat: Partial<Record<Region, number>>; shape?: BodyShape }>(), {
  shape: "shoulders",
});

const fig = computed(() => FIGURES[props.shape] ?? FIGURES.shoulders);

let uid = 0;
const id = `body-${++uid}-${Math.random().toString(36).slice(2, 7)}`;

// Unshaded regions show the plain body color; any heat starts visibly above it.
const level = (region: Region) => {
  const h = props.heat[region] ?? 0;
  return h > 0 ? 0.25 + 0.75 * h : 0;
};
</script>

<template>
  <div class="body-map" :data-shape="shape" aria-hidden="true">
    <svg v-for="side in ['front', 'back'] as const" :key="side" viewBox="0 0 200 452" class="figure">
      <defs>
        <clipPath :id="`${id}-${side}`"><path :d="fig.outline" /></clipPath>
      </defs>
      <path :d="fig.outline" class="body" />
      <g :clip-path="`url(#${id}-${side})`">
        <template v-for="mirror in [false, true]" :key="String(mirror)">
          <g :transform="mirror ? 'translate(200 0) scale(-1 1)' : undefined">
            <path
              v-for="(r, i) in fig[side]"
              :key="i"
              :d="r.d"
              class="region"
              :data-region="r.region"
              :style="{ '--o': level(r.region) }"
            />
          </g>
        </template>
        <!-- a few anatomy lines: the midline, ab rows or shoulder blades -->
        <path :d="side === 'front' ? fig.frontLines : fig.backLines" class="detail" />
      </g>
      <path :d="fig.outline" class="outline" />
      <text x="100" y="449" class="caption">{{ side === "front" ? "Front" : "Back" }}</text>
    </svg>
  </div>
</template>

<style scoped>
.body-map {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 2px;
  min-width: 0;
}
.figure {
  width: 100%;
  height: auto;
}
.body {
  fill: var(--surface-2);
}
/* A region is the body color with the accent mixed in by its heat; the thin --surface
   stroke separates neighboring muscles. */
.region {
  fill: color-mix(in srgb, var(--accent) calc(var(--o, 0) * 100%), var(--surface-2));
  stroke: var(--surface);
  stroke-width: 1.5;
}
/* Before Safari 16.2: the accent over the body color, close enough where regions overlap. */
@supports not (color: color-mix(in srgb, red 50%, blue)) {
  .region {
    fill: var(--accent);
    fill-opacity: var(--o, 0);
  }
}
.detail {
  fill: none;
  stroke: var(--surface);
  stroke-width: 1.2;
  stroke-linecap: round;
  opacity: 0.8;
}
.outline {
  fill: none;
  stroke: var(--text-muted);
  stroke-width: 1.6;
  stroke-linejoin: round;
}
.caption {
  fill: var(--text-muted);
  font-size: 13px;
  text-anchor: middle;
}
</style>
