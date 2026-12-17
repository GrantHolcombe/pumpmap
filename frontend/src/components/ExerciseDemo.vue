<script setup lang="ts">
// The exercise demo: a 3D mannequin (lib/mannequin.ts) easing through one rep as a loop. Tap to
// pause. With reduced motion, the start and end show side by side instead. It's decorative
// (aria-hidden): the steps carry the meaning, and if the device can't draw it (no WebGL, or the
// model can't load offline before it was ever opened) the demo stays hidden.
//
// The renderer and three.js load only now, when a demo first opens, and it draws only while on
// screen.
import { onBeforeUnmount, onMounted, ref } from "vue";
import type { Demo } from "../lib/demos";
import type { Colors, Stage } from "../lib/mannequin";
import { LOOP_MS, progress } from "../lib/pose3d";

const props = defineProps<{ demo: Demo }>();

const reduced = ref(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);
const state = ref<"loading" | "ready" | "failed">("loading");
const paused = ref(false);
const stills = ref<string[]>([]);
const canvas = ref<HTMLCanvasElement>();

function colors(): Colors {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return {
    body: v("--demo-body", "#4a505c"),
    outline: v("--text-muted", "#9aa1ad"),
    prop: v("--border", "#343944"),
    bar: v("--text-muted", "#9aa1ad"),
  };
}

let stage: Stage | undefined;
let gone = false;
let raf = 0;
let last: number | undefined;
let phase = 0;
let visible = true;
let seen: IntersectionObserver | undefined;
let sized: ResizeObserver | undefined;
const scheme = window.matchMedia?.("(prefers-color-scheme: dark)");

function tick(now: number) {
  if (last !== undefined && !paused.value && visible) phase = (phase + (now - last) / LOOP_MS) % 1;
  last = now;
  if (visible) stage?.render(progress(phase));
  raf = requestAnimationFrame(tick);
}
function onScheme() {
  if (!stage) return;
  stage.setColors(colors());
  if (reduced.value) stills.value = [0, 1].map((t) => stage!.snapshot(t));
  else stage.render(progress(phase));
}

onMounted(async () => {
  try {
    const { createStage } = await import("../lib/mannequin");
    if (gone || !canvas.value) return;
    const made = await createStage(canvas.value, props.demo, colors());
    if (gone) return made.dispose();
    stage = made;
    if (reduced.value) {
      stills.value = [0, 1].map((t) => made.snapshot(t));
    } else {
      seen = new IntersectionObserver(([e]) => (visible = e?.isIntersecting ?? true));
      seen.observe(canvas.value);
      sized = new ResizeObserver(() => made.resize());
      sized.observe(canvas.value);
      raf = requestAnimationFrame(tick);
    }
    scheme?.addEventListener?.("change", onScheme);
    state.value = "ready";
  } catch {
    state.value = "failed";
  }
});
onBeforeUnmount(() => {
  gone = true;
  cancelAnimationFrame(raf);
  seen?.disconnect();
  sized?.disconnect();
  scheme?.removeEventListener?.("change", onScheme);
  stage?.dispose();
});
</script>

<template>
  <div v-if="state !== 'failed'" class="wrap" :class="{ loading: state === 'loading' }">
    <div v-if="reduced" class="demo still" data-testid="demo-still">
      <img v-for="(src, i) in stills" :key="i" :src="src" alt="" />
      <!-- Drawn once for the stills, then only the images show. -->
      <canvas v-show="stills.length === 0" ref="canvas" aria-hidden="true"></canvas>
    </div>
    <button
      v-else
      type="button"
      class="demo"
      :aria-label="paused ? 'Play the demo' : 'Pause the demo'"
      :aria-pressed="paused"
      :disabled="state !== 'ready'"
      @click="paused = !paused"
    >
      <canvas ref="canvas" aria-hidden="true"></canvas>
      <span v-if="paused" class="paused muted" aria-hidden="true">Paused</span>
    </button>
  </div>
</template>

<style scoped>
.wrap {
  transition: opacity 0.2s;
}
.loading {
  opacity: 0;
}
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
canvas,
img {
  display: block;
  width: 100%;
  aspect-ratio: 1;
  min-width: 0;
}
/* In the corner, clear of the figure (which is drawn around the middle). */
.paused {
  position: absolute;
  top: 2px;
  left: 4px;
  font-size: 0.75rem;
}
@media (prefers-reduced-motion: reduce) {
  .wrap {
    transition: none;
  }
}
</style>
