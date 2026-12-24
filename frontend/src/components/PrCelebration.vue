<script setup lang="ts">
// The new-PR celebration (Grant, 2026-12-08): a dark overlay like the loader's, "New PR!" big in
// the middle, and confetti bursting from behind it to fill the screen. It clears itself once the
// confetti is done (3 s); a tap anywhere or Escape clears it sooner. (The beta trial of a "Nice!"
// button it waited for lost to this, Grant 2026-12-15.)
// Above the text the mannequin jumps with a fist up, pumps it and throws both arms up (lib/pr-move.ts),
// in the build picked in Settings. It's decoration: when it isn't downloaded yet, the text stands alone.
// With reduced motion there's no confetti, the mannequin holds its last pose, and the text fades in
// instead of popping.
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { CELEBRATION_MS, confettiPieces } from "../lib/confetti";
import { MOVE_MS, SHEET, loadMove, readyMove } from "../lib/pr-move";
import { session } from "../lib/session";

const props = defineProps<{
  /** Shown while set; null hides it. `records` names them ("Heaviest weight, Best est. 1RM"). */
  celebration: { records: string; lift: string; note?: string } | null;
}>();
const emit = defineEmits<{ close: [] }>();

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
// New pieces for every PR, so two in a row don't look identical.
const pieces = ref(confettiPieces(0));
const move = ref<string>();
let timer: number | undefined;

watch(
  () => props.celebration,
  (now) => {
    clearTimeout(timer);
    if (!now) return;
    const shape = session.user?.body_shape ?? "shoulders";
    move.value = readyMove(shape);
    void loadMove(shape); // for the next one, if it wasn't there
    pieces.value = reducedMotion() ? [] : confettiPieces();
    timer = window.setTimeout(() => emit("close"), CELEBRATION_MS);
  },
  { immediate: true },
);
// Escape clears it too (focus may still be on the Log button behind it).
function onKey(event: KeyboardEvent) {
  if (event.key === "Escape" && props.celebration) emit("close");
}
onMounted(() => window.addEventListener("keydown", onKey));
onBeforeUnmount(() => {
  clearTimeout(timer);
  window.removeEventListener("keydown", onKey);
});

const moveStyle = computed(() => ({
  backgroundImage: `url("${move.value}")`,
  backgroundSize: `${SHEET.columns * 100}% ${SHEET.rows * 100}%`,
  aspectRatio: `${SHEET.width} / ${SHEET.height}`,
  "--columns": SHEET.columns,
  "--rows": SHEET.rows,
  "--move": `${MOVE_MS}ms`,
}));

const style = computed(() =>
  pieces.value.map((p) => ({
    "--dx": `${p.dx.toFixed(1)}vmax`,
    "--dy": `${p.dy.toFixed(1)}vmax`,
    "--fall": `${p.fall.toFixed(1)}vmax`,
    "--spin": `${p.spin.toFixed(0)}deg`,
    "--end-spin": `${p.endSpin.toFixed(0)}deg`,
    "--delay": `${p.delay.toFixed(2)}s`,
    "--duration": `${p.duration.toFixed(2)}s`,
    background: p.color,
    width: `${p.width.toFixed(1)}px`,
    height: `${p.height.toFixed(1)}px`,
    borderRadius: p.round ? "50%" : "2px",
  })),
);
</script>

<template>
  <Transition name="fade">
    <div
      v-if="celebration"
      class="celebration"
      @click="emit('close')"
    >
      <div class="confetti" aria-hidden="true">
        <span v-for="(s, i) in style" :key="i" :style="s" />
      </div>
      <div v-if="move" class="move" :style="moveStyle" aria-hidden="true" />
      <div class="message" role="status">
        <p class="title">New PR!</p>
        <p class="records">{{ celebration.records }}</p>
        <p class="lift">{{ celebration.lift }}</p>
        <p v-if="celebration.note" class="note">{{ celebration.note }}</p>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.celebration {
  position: fixed;
  inset: 0;
  z-index: 100;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 20px;
  padding: var(--edge-top) 24px var(--edge-bottom);
  background: rgb(10 11 14 / 0.78);
  backdrop-filter: blur(2px);
  overflow: hidden;
  text-align: center;
  color: #fff;
  cursor: pointer;
}
/* Every piece sits at the center, behind the text, until its burst starts. */
.confetti {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
.confetti span {
  position: absolute;
  left: 50%;
  top: 50%;
  opacity: 0;
  /* The whole shorthand, name included (see AppLoader.vue: a split shorthand was minified away;
     PrCelebration.test.ts checks the built CSS). */
  animation: burst var(--duration) linear var(--delay) both;
}
/* Out fast and slowing (the pop), then a slow fall as it fades. */
@keyframes burst {
  0% {
    opacity: 1;
    transform: translate(-50%, -50%) rotate(0deg) scale(0.4);
    animation-timing-function: cubic-bezier(0.1, 0.8, 0.3, 1);
  }
  30% {
    opacity: 1;
    transform: translate(calc(-50% + var(--dx)), calc(-50% + var(--dy))) rotate(var(--spin)) scale(1);
    animation-timing-function: cubic-bezier(0.4, 0, 1, 1);
  }
  100% {
    opacity: 0;
    transform: translate(calc(-50% + var(--dx) * 1.1), calc(-50% + var(--dy) + var(--fall))) rotate(var(--end-spin))
      scale(1);
  }
}
/* The sheet of frames, one showing at a time: across the columns once per row, down a row at a time.
   The defaults are the last frame, where it stays. */
.move {
  position: relative;
  height: min(240px, 34vh);
  background-repeat: no-repeat;
  background-position: 100% 100%;
  animation:
    move-across calc(var(--move) / var(--rows)) steps(var(--columns), jump-none) var(--rows) both,
    move-down var(--move) steps(var(--rows), jump-none) both;
}
@keyframes move-across {
  from {
    background-position-x: 0%;
  }
  to {
    background-position-x: 100%;
  }
}
@keyframes move-down {
  from {
    background-position-y: 0%;
  }
  to {
    background-position-y: 100%;
  }
}
/* A phone on its side has room for the words only. */
@media (max-height: 480px) {
  .move {
    display: none;
  }
}
.message {
  position: relative;
  animation: pop 0.5s cubic-bezier(0.3, 1.6, 0.5, 1) both;
}
@keyframes pop {
  0% {
    opacity: 0;
    transform: scale(0.5);
  }
  100% {
    opacity: 1;
    transform: scale(1);
  }
}
.message p {
  margin: 0;
}
.title {
  font-size: clamp(3.5rem, 18vw, 7rem);
  font-weight: 900;
  line-height: 1;
  letter-spacing: -0.02em;
  color: #ff7a1a;
  text-shadow: 0 4px 30px rgb(255 122 26 / 0.45);
}
.records {
  margin-top: 16px !important;
  font-size: clamp(1.25rem, 6vw, 1.75rem);
  font-weight: 700;
}
.lift {
  margin-top: 6px !important;
  font-size: 1.1rem;
  color: rgb(255 255 255 / 0.8);
}
.note {
  margin-top: 12px !important;
  font-size: 0.95rem;
  color: rgb(255 255 255 / 0.7);
}
@media (prefers-reduced-motion: reduce) {
  .move {
    animation: none;
  }
  .message {
    animation: fade-in 0.3s ease-out both;
  }
  @keyframes fade-in {
    from {
      opacity: 0;
    }
  }
}
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.2s;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>
