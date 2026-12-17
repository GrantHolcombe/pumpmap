<script setup lang="ts">
// The exercise demo: the figure from lib/pose.ts easing between its keyframes as a short loop.
// Tap to pause. With reduced motion, the start and end show side by side instead. The drawing
// is decorative (aria-hidden): the steps carry the meaning.
import { computed, onBeforeUnmount, onMounted, ref, useId } from "vue";
import { LOOP_MS, at, frame, shapes, viewBox, type Demo, type Shape } from "../lib/pose";
import type { BodyShape } from "../lib/session";

const props = defineProps<{ demo: Demo; shape: BodyShape }>();

const reduced = ref(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);
const paused = ref(false);
const phase = ref(0);

const id = useId();
const box = computed(() => viewBox(props.demo, props.shape).join(" "));

interface Layers {
  floor: string[];
  back: string[];
  lines: string[];
  far: string[];
  body: string[];
  arms: string[];
  over: string[];
  joints: string[];
  front: string[];
}
function layers(list: Shape[]): Layers {
  const of = (layer: Shape["layer"]) => list.filter((s) => s.layer === layer).map((s) => s.d);
  return {
    floor: of("floor"),
    back: of("prop-back"),
    lines: of("prop-line"),
    far: of("far"),
    body: of("body"),
    arms: of("arm"),
    over: of("over"),
    joints: of("joint"),
    front: of("prop"),
  };
}

const moving = computed(() =>
  layers(shapes(props.demo, frame(props.demo, phase.value, props.shape), props.shape)),
);
const still = computed(() =>
  [0, 1].map((t) => layers(shapes(props.demo, at(props.demo, t, props.shape), props.shape))),
);

let raf = 0;
let last: number | undefined;
function tick(now: number) {
  if (last !== undefined && !paused.value) phase.value = (phase.value + (now - last) / LOOP_MS) % 1;
  last = now;
  raf = requestAnimationFrame(tick);
}
let media: MediaQueryList | undefined;
const onMotion = (e: MediaQueryListEvent) => (reduced.value = e.matches);
onMounted(() => {
  media = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  media?.addEventListener?.("change", onMotion);
  raf = requestAnimationFrame(tick);
});
onBeforeUnmount(() => {
  cancelAnimationFrame(raf);
  media?.removeEventListener?.("change", onMotion);
});
</script>

<template>
  <div v-if="reduced" class="demo still" data-testid="demo-still">
    <svg v-for="(l, i) in still" :key="i" :viewBox="box" aria-hidden="true" focusable="false">
      <path v-for="(d, j) in l.floor" :key="'f' + j" class="floor" :d="d" />
      <path v-for="(d, j) in l.back" :key="'b' + j" class="prop" :d="d" />
      <path v-for="(d, j) in l.lines" :key="'l' + j" class="line" :d="d" />
      <path v-for="(d, j) in l.far" :key="'fo' + j" class="outline" :d="d" />
      <path v-for="(d, j) in l.far" :key="'fa' + j" class="far" :d="d" />
      <path v-for="(d, j) in l.body" :key="'bo' + j" class="outline" :d="d" />
      <path v-for="(d, j) in l.body" :key="'bd' + j" class="body" :d="d" />
      <mask :id="`${id}-${i}`" maskUnits="userSpaceOnUse" x="-500" y="-500" width="1200" height="1200">
        <path v-for="(d, j) in l.over" :key="'mi' + j" fill="#fff" :d="d" />
        <path v-for="(d, j) in l.joints" :key="'mo' + j" fill="#000" :d="d" />
      </mask>
      <g :mask="`url(#${id}-${i})`">
        <path v-for="(d, j) in l.arms" :key="'ae' + j" class="edge" :d="d" />
        <path v-for="(d, j) in l.arms" :key="'ar' + j" class="body" :d="d" />
      </g>
      <path v-for="(d, j) in l.front" :key="'p' + j" class="prop" :d="d" />
    </svg>
  </div>
  <button
    v-else
    type="button"
    class="demo"
    :aria-label="paused ? 'Play the demo' : 'Pause the demo'"
    :aria-pressed="paused"
    @click="paused = !paused"
  >
    <svg :viewBox="box" aria-hidden="true" focusable="false">
      <path v-for="(d, i) in moving.floor" :key="'f' + i" class="floor" :d="d" />
      <path v-for="(d, i) in moving.back" :key="'b' + i" class="prop" :d="d" />
      <path v-for="(d, i) in moving.lines" :key="'l' + i" class="line" :d="d" />
      <path v-for="(d, i) in moving.far" :key="'fo' + i" class="outline" :d="d" />
      <path v-for="(d, i) in moving.far" :key="'fa' + i" class="far" :d="d" />
      <path v-for="(d, i) in moving.body" :key="'bo' + i" class="outline" :d="d" />
      <path v-for="(d, i) in moving.body" :key="'bd' + i" class="body" :d="d" />
      <mask :id="id" maskUnits="userSpaceOnUse" x="-500" y="-500" width="1200" height="1200">
        <path v-for="(d, i) in moving.over" :key="'mi' + i" fill="#fff" :d="d" />
        <path v-for="(d, i) in moving.joints" :key="'mo' + i" fill="#000" :d="d" />
      </mask>
      <g :mask="`url(#${id})`">
        <path v-for="(d, i) in moving.arms" :key="'ae' + i" class="edge" :d="d" />
        <path v-for="(d, i) in moving.arms" :key="'ar' + i" class="body" :d="d" />
      </g>
      <path v-for="(d, i) in moving.front" :key="'p' + i" class="prop" :d="d" />
    </svg>
    <span v-if="paused" class="paused muted" aria-hidden="true">Paused</span>
  </button>
</template>

<style scoped>
/* The same look as scripts/pose-sheet.ts (the contact sheet). */
.demo {
  all: unset;
  box-sizing: border-box;
  display: block;
  position: relative;
  width: 100%;
  max-width: 240px;
  margin: 0 auto 8px;
  border-radius: 12px;
  cursor: pointer;
}
.demo:focus-visible {
  outline: 3px solid var(--accent);
  outline-offset: 2px;
}
.still {
  display: flex;
  gap: 8px;
  max-width: 360px;
  cursor: default;
}
svg {
  display: block;
  width: 100%;
  height: auto;
}
.floor {
  stroke: var(--border);
  stroke-width: 2;
  stroke-linecap: round;
  fill: none;
}
.line {
  stroke: var(--text-muted);
  stroke-width: 2;
  stroke-linecap: round;
  fill: none;
}
.prop {
  fill: color-mix(in srgb, var(--border) 60%, transparent);
  stroke: var(--text-muted);
  stroke-width: 1.2;
}
.outline {
  fill: var(--text-muted);
  stroke: var(--text-muted);
  stroke-width: 3.2;
  stroke-linejoin: round;
}
.far {
  fill: color-mix(in srgb, var(--surface-2) 70%, var(--text-muted));
}
.body {
  fill: var(--surface-2);
}
/* An arm's edge where it lies over the body (masked: not at the shoulder). */
.edge {
  fill: none;
  stroke: var(--text-muted);
  stroke-width: 3.2;
}
/* In the corner, clear of the figure (which is drawn around the middle). */
.paused {
  position: absolute;
  top: 2px;
  left: 4px;
  font-size: 0.75rem;
}
</style>
