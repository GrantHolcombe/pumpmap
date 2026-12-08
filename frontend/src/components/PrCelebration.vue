<script setup lang="ts">
// The new-PR celebration (Grant, 2026-12-08): a dark overlay like the loader's, "New PR!" big in
// the middle, and confetti bursting from behind it to fill the screen. How it goes away is a beta
// experiment (Settings > Beta, "New PR celebration"):
//   auto: clears itself once the confetti is done (3 s); a tap anywhere clears it sooner.
//   tap:  stays until "Nice!" is tapped (or Escape), so it can't be missed.
// With reduced motion there's no confetti and the text fades in instead of popping.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { CELEBRATION_MS, confettiPieces } from "../lib/confetti";

const props = defineProps<{
  /** Shown while set; null hides it. `records` names them ("Heaviest weight, Best est. 1RM"). */
  celebration: { records: string; lift: string; note?: string } | null;
  dismiss: "auto" | "tap";
}>();
const emit = defineEmits<{ close: [] }>();

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
// New pieces for every PR, so two in a row don't look identical.
const pieces = ref(confettiPieces(0));
const ok = ref<HTMLButtonElement>();
let timer: number | undefined;

watch(
  () => props.celebration,
  async (now) => {
    clearTimeout(timer);
    if (!now) return;
    pieces.value = reducedMotion() ? [] : confettiPieces();
    if (props.dismiss === "auto") timer = window.setTimeout(() => emit("close"), CELEBRATION_MS);
    else {
      await nextTick();
      ok.value?.focus();
    }
  },
  { immediate: true },
);
// Escape clears it in either variant (focus may still be on the Log button behind it).
function onKey(event: KeyboardEvent) {
  if (event.key === "Escape" && props.celebration) emit("close");
}
onMounted(() => window.addEventListener("keydown", onKey));
onBeforeUnmount(() => {
  clearTimeout(timer);
  window.removeEventListener("keydown", onKey);
});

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

// Auto: a tap anywhere clears it early. Tap: only the button does, so a stray touch can't.
function onOverlayClick() {
  if (props.dismiss === "auto") emit("close");
}
</script>

<template>
  <Transition name="fade">
    <div
      v-if="celebration"
      class="celebration"
      :class="dismiss"
      :role="dismiss === 'tap' ? 'dialog' : undefined"
      :aria-modal="dismiss === 'tap' ? 'true' : undefined"
      :aria-label="dismiss === 'tap' ? 'New PR' : undefined"
      @click="onOverlayClick"
    >
      <div class="confetti" aria-hidden="true">
        <span v-for="(s, i) in style" :key="i" :style="s" />
      </div>
      <div class="message" role="status">
        <p class="title">New PR!</p>
        <p class="records">{{ celebration.records }}</p>
        <p class="lift">{{ celebration.lift }}</p>
        <p v-if="celebration.note" class="note">{{ celebration.note }}</p>
      </div>
      <button v-if="dismiss === 'tap'" ref="ok" type="button" class="btn btn-primary ok" @click="emit('close')">
        Nice!
      </button>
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
  gap: 32px;
  padding: var(--edge-top) 24px var(--edge-bottom);
  background: rgb(10 11 14 / 0.78);
  backdrop-filter: blur(2px);
  overflow: hidden;
  text-align: center;
  color: #fff;
}
.celebration.auto {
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
.ok {
  position: relative;
  min-width: 180px;
  font-size: 1.1rem;
}
@media (prefers-reduced-motion: reduce) {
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
