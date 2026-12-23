<script setup lang="ts">
// The exercise demo: a 3D mannequin (lib/mannequin.ts) easing through one rep as a loop, shown
// when someone taps "Show the demo" under the steps (ExerciseSteps.vue). Tap it to pause; the
// buttons under it switch between front, side, back and three-quarter views. With reduced motion, the
// start and end show side by side instead. The drawing is decorative (aria-hidden): the steps
// carry the meaning.
//
// The renderer and three.js load now, not with the app (cached after the first time), and it
// draws only while on screen. Until it's ready, a skeleton frame holds its space with the
// animated logo in it (not the full-screen loader, which is for page loads: the steps stay
// readable).
//
// When it can't be shown it says why (lib/demo-support.ts): a failed download offers to try again;
// a browser without 3D gets the flat body map with the same muscles, which costs no download.
//
// The exercise's muscles glow on the body (lib/muscle-map.ts): primaries in the accent colour,
// secondaries lighter, brightest mid-movement (pose3d's effort()).
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { canRetry, hasWebGL2, loadFailure, reportDemo, type DemoFailure } from "../lib/demo-support";
import type { DemoFlag as Flag } from "../lib/api";
import type { Demo } from "../lib/demos";
import type { Colors, Muscles, Stage } from "../lib/mannequin";
import { exerciseWeights, REGION_LABELS, REGIONS } from "../lib/muscles";
import { DEFAULT_VIEW, LOOP_MS, VIEWS, effort, progress, type View } from "../lib/pose3d";
import { session } from "../lib/session";
import DemoFlag from "./DemoFlag.vue";
import LoaderMark from "./LoaderMark.vue";

const BodyMap = defineAsyncComponent(() => import("./BodyMap.vue"));

const props = defineProps<{ demo: Demo; muscles?: Muscles; exerciseId: number; flag?: Flag | null }>();

const reduced = ref(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);
const state = ref<"loading" | "ready" | "failed">("loading");
const failure = ref<DemoFailure>("other");
const offline = ref(false);
const paused = ref(false);
const view = ref<View>(DEFAULT_VIEW);
const stills = ref<string[]>([]);
const canvas = ref<HTMLCanvasElement>();
/** The build picked in Settings > Body map figure. */
const shape = computed(() => session.user?.body_shape ?? "shoulders");
const views = Object.entries(VIEWS) as [View, (typeof VIEWS)[View]][];

function colors(): Colors {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return {
    body: v("--demo-body", "#4a505c"),
    outline: v("--text-muted", "#9aa1ad"),
    prop: v("--border", "#343944"),
    bar: v("--text-muted", "#9aa1ad"),
    muscle: v("--accent", "#ff7a1a"),
    cable: v("--text", "#f2f3f5"),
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
  if (visible) stage?.render(progress(phase, props.demo.cycle), effort(phase, props.demo.cycle));
  raf = requestAnimationFrame(tick);
}
/** Draw again after a change of view or colours (needed when paused, or for the stills). */
function redraw() {
  if (!stage) return;
  // Stills: the muscles at full strength; a cycle's end is its start, so show its middle.
  if (reduced.value) stills.value = (props.demo.cycle ? [0, 0.5] : [0, 1]).map((t) => stage!.snapshot(t, 1));
  else stage.render(progress(phase, props.demo.cycle), effort(phase, props.demo.cycle));
}
function onScheme() {
  stage?.setColors(colors());
  redraw();
}
watch(view, (v) => {
  stage?.setView(v);
  redraw();
});

// The fallback: the muscles on the body map, and in words.
const worked = computed(
  () =>
    exerciseWeights({
      muscle_group: "",
      primary_muscles: props.muscles?.primary,
      secondary_muscles: props.muscles?.secondary,
    }).regions,
);
const named = (weight: (w: number) => boolean) =>
  REGIONS.filter((r) => worked.value.has(r) && weight(worked.value.get(r)!))
    .map((r) => REGION_LABELS[r])
    .join(", ");

function fail(why: DemoFailure) {
  if (gone) return;
  failure.value = why;
  offline.value = navigator.onLine === false;
  state.value = "failed";
  if (!offline.value) reportDemo(why);
}

async function start() {
  if (!hasWebGL2()) return fail("no-3d"); // nothing to download, then
  let createStage: typeof import("../lib/mannequin").createStage;
  try {
    const renderer = await import("../lib/mannequin");
    await renderer.warm();
    createStage = renderer.createStage;
  } catch (e) {
    return fail(loadFailure(e));
  }
  try {
    if (gone || !canvas.value) return;
    const made = await createStage(canvas.value, props.demo, colors(), props.muscles, shape.value);
    if (gone) return made.dispose();
    stage = made;
    made.setView(view.value);
    if (reduced.value) {
      redraw();
    } else {
      seen = new IntersectionObserver(([e]) => (visible = e?.isIntersecting ?? true));
      seen.observe(canvas.value);
      sized = new ResizeObserver(() => made.resize());
      sized.observe(canvas.value);
      raf = requestAnimationFrame(tick);
    }
    scheme?.addEventListener?.("change", onScheme);
    state.value = "ready";
    reportDemo("shown");
  } catch {
    fail("other");
  }
}
onMounted(start);

async function retry() {
  state.value = "loading";
  await nextTick(); // the canvas is back
  await start();
}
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
  <div class="demo-area">
    <div v-if="state === 'failed'" class="failed">
      <p class="muted" role="status">
        <template v-if="failure === 'download' && offline">
          The demo needs a connection the first time. Try again when you're online.
        </template>
        <template v-else-if="failure === 'download'">
          The demo didn't download. Check your connection and try again.
        </template>
        <template v-else-if="failure === 'no-3d'">
          Your device or its settings can't show the 3D demo.
        </template>
        <template v-else-if="failure === 'unreadable'">
          This browser is too old to show the demo.
        </template>
        <template v-else>The demo stopped working.</template>
      </p>
      <figure v-if="failure !== 'download' && worked.size" class="muscles">
        <BodyMap :heat="Object.fromEntries(worked)" :shape="shape" />
        <figcaption class="muted">
          Works: {{ named((w) => w === 1) || named(() => true) }}<template
            v-if="named((w) => w === 1) && named((w) => w < 1)"
          >. Also: {{ named((w) => w < 1) }}</template>
        </figcaption>
      </figure>
      <button v-if="canRetry(failure)" type="button" class="btn btn-block" @click="retry">Try again</button>
    </div>
    <template v-else>
      <div class="frame" :class="{ pair: reduced }">
        <div v-if="state === 'loading'" class="loading" role="status">
          <LoaderMark :size="56" />
          <span class="sr-only">Loading the demo…</span>
        </div>
        <div v-if="reduced" class="still" data-testid="demo-still">
          <img v-for="(src, i) in stills" :key="i" :src="src" alt="" />
          <!-- Drawn once per view for the stills; only the images show. -->
          <canvas v-show="stills.length === 0" ref="canvas" aria-hidden="true"></canvas>
        </div>
        <button
          v-else
          type="button"
          class="play"
          :aria-label="paused ? 'Play the demo' : 'Pause the demo'"
          :aria-pressed="paused"
          :disabled="state !== 'ready'"
          @click="paused = !paused"
        >
          <canvas ref="canvas" aria-hidden="true"></canvas>
          <span v-if="paused" class="paused muted" aria-hidden="true">Paused</span>
        </button>
      </div>
      <div class="segmented views" role="group" aria-label="Demo view">
        <button
          v-for="[key, v] in views"
          :key="key"
          type="button"
          :aria-pressed="view === key"
          :aria-label="key === 'threeQuarter' ? 'Three-quarter view' : `${v.label} view`"
          :disabled="state !== 'ready'"
          @click="view = key"
        >
          {{ v.label }}
        </button>
      </div>
      <DemoFlag v-if="state === 'ready' && flag" :flag="flag" :exercise-id="exerciseId" :view="view" />
    </template>
  </div>
</template>

<style scoped>
.demo-area {
  max-width: 240px;
  margin: 4px auto 0;
}
/* The demo's space, held from the first tap so nothing jumps when it's ready. */
.frame {
  position: relative;
  aspect-ratio: 1;
  border-radius: 12px;
  background: var(--surface-2);
}
.frame.pair {
  aspect-ratio: 2 / 1;
}
.demo-area:has(.pair) {
  max-width: 360px;
}
.loading {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
}
.play {
  all: unset;
  box-sizing: border-box;
  display: block;
  width: 100%;
  height: 100%;
  border-radius: 12px;
  cursor: pointer;
}
.play:focus-visible {
  outline: 3px solid var(--accent);
  outline-offset: 2px;
}
.still {
  display: flex;
  gap: 8px;
  height: 100%;
}
canvas,
img {
  display: block;
  width: 100%;
  height: 100%;
  min-width: 0;
}
.views {
  margin-top: 8px;
}
.views button:disabled {
  cursor: default;
  opacity: 0.6;
}
/* In the corner, clear of the figure (which is drawn around the middle). */
.paused {
  position: absolute;
  top: 6px;
  left: 8px;
  font-size: 0.75rem;
}
.failed {
  font-size: 0.9rem;
}
.failed p {
  margin: 0 0 8px;
}
.muscles {
  margin: 0;
  text-align: center;
}
</style>
