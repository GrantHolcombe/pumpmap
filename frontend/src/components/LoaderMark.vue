<script setup lang="ts">
// The logo's barbell climbing past its two arrows in three held phases (Grant's design), then
// looping. Top to bottom:
//   1. arrow, arrow, barbell
//   2. arrow, barbell, arrow   (the logo itself)
//   3. barbell, arrow, arrow
// The barbell steps up one slot at a time while the arrows step down to make room. Drawn from
// public/favicon.svg, no new artwork. With reduced motion: the logo, pulsing gently. Decorative
// (aria-hidden): the loader that uses it says what's loading. Used by the full-screen loader
// (AppLoader.vue) and the exercise demo's frame (ExerciseDemo.vue). Preview:
// frontend/branding/loader-preview.html.
withDefaults(defineProps<{ size?: number }>(), { size: 96 });
</script>

<template>
  <svg viewBox="0 0 512 512" :width="size" :height="size" aria-hidden="true">
    <rect width="512" height="512" rx="112" fill="#1e2127" />
    <g class="figure">
      <g class="arrow top"><path d="M176 176 L256 112 L336 176" /></g>
      <g class="arrow bottom"><path d="M176 400 L256 336 L336 400" /></g>
      <g class="weight" fill="#ff7a1a">
        <rect x="96" y="196" width="40" height="120" rx="10" />
        <rect x="376" y="196" width="40" height="120" rx="10" />
        <rect x="56" y="216" width="32" height="80" rx="8" />
        <rect x="424" y="216" width="32" height="80" rx="8" />
        <rect x="136" y="242" width="240" height="28" rx="6" />
      </g>
    </g>
  </svg>
</template>

<style scoped>
svg {
  display: block;
  border-radius: 22%;
  overflow: hidden;
}
.arrow path {
  fill: none;
  stroke: #fff;
  stroke-width: 28;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.arrow.bottom path {
  stroke-opacity: 0.35;
}
/* Three slots, 112 units apart. Each phase holds, then everything steps quickly to the next;
   after phase 3 the loop starts again at phase 1.
   Each part gets the whole shorthand, name included: a nameless shared shorthand plus separate
   animation-name rules was minified to "animation: none" in the production build, leaving
   only the fade (AppLoader.test.ts checks the built CSS). */
.weight {
  animation: weight 1.8s cubic-bezier(0.5, 0, 0.3, 1.3) infinite;
}
.arrow.top {
  animation: arrow-top 1.8s cubic-bezier(0.5, 0, 0.3, 1.3) infinite;
}
.arrow.bottom {
  animation: arrow-bottom 1.8s cubic-bezier(0.5, 0, 0.3, 1.3) infinite;
}
/* phase 1: 0-27%, step, phase 2: 33-60%, step, phase 3: 67-94%; then the figure fades out,
   resets to phase 1 unseen (so the barbell never slides back down), and fades in. */
.figure {
  animation: reset 1.8s linear infinite;
}
@keyframes reset {
  0%, 90% { opacity: 1; }
  95% { opacity: 0; }
  100% { opacity: 1; }
}
@keyframes weight {
  0%, 27% { transform: translateY(112px); }
  33%, 60% { transform: translateY(0); }
  67%, 94% { transform: translateY(-112px); }
  95%, 100% { transform: translateY(112px); }
}
@keyframes arrow-top {
  0%, 60% { transform: translateY(0); }
  67%, 94% { transform: translateY(112px); }
  95%, 100% { transform: translateY(0); }
}
@keyframes arrow-bottom {
  0%, 27% { transform: translateY(-112px); }
  33%, 94% { transform: translateY(0); }
  95%, 100% { transform: translateY(-112px); }
}
@media (prefers-reduced-motion: reduce) {
  .weight,
  .arrow,
  .figure {
    animation: none;
  }
  svg {
    animation: pulse 1.6s ease-in-out infinite;
  }
  @keyframes pulse {
    50% {
      opacity: 0.6;
    }
  }
}
</style>
