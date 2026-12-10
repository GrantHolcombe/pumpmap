<script setup lang="ts">
// Front and back body outline with each muscle group shaded by `heat` (0–1). Original artwork
// for this app: a smooth, symmetric silhouette (half drawn as curves, mirrored around x = 100)
// with simple mitten hands. Muscle regions are rough shapes clipped to the silhouette, so they
// follow its edges. One region per catalog group: Chest, Back, Legs, Shoulders, Arms, Core.
// Colors come from the theme tokens (light and dark). The list beside the map carries the same
// information in words, so the drawing is aria-hidden.
//
// Two figures, picked in Settings > Body map figure (app_user.body_shape): broader shoulders (the
// default) or wider hips. A display preference only, so the code and the UI describe the drawing,
// never a gender. Both share the regions and the shading; the wider-hips figure has narrower
// shoulders and arms set closer in, a narrower waist and wider hips, so the regions that sit on
// those parts have their own shapes.
import { computed } from "vue";
import type { BodyShape } from "../lib/session";

const props = withDefaults(defineProps<{ heat: Record<string, number>; shape?: BodyShape }>(), {
  shape: "shoulders",
});

/** One figure: its outline, and region shapes for the right half (the left half is the same
 *  mirrored with scale(-1,1) at x = 100). */
interface Figure {
  outline: string;
  shoulder: string;
  upperArm: string;
  forearm: string;
  chest: string;
  abs: string;
  thighFront: string;
  lowerLeg: string;
  upperBack: string;
  obliqueBack: string;
  glute: string;
  hamstring: string;
  /** A few anatomy lines: the midline, ab rows or chest / shoulder blades. */
  frontLines: string;
  backLines: string;
}

const ABS = "M101 116 C110 118 120 118 127 116 C130 140 130 160 127 186 C118 196 108 198 101 198 Z";
const THIGH_FRONT = "M100 208 H140 V306 H100 Z";
const LOWER_LEG = "M100 314 H140 V408 H100 Z";

const FIGURES: Record<BodyShape, Figure> = {
  shoulders: {
    outline:
      "M100 8 C112 8 119 18 118 32 C118 43 114 50 110 55 C109 58 109 62 110 65 C116 71 127 72 137 76 C147 80 151 91 151 104 C152 122 153 140 154 158 C156 176 158 194 159 207 C163 214 165 228 161 238 C157 246 148 245 146 237 C144 228 146 216 147 208 C145 190 142 174 140 158 C138 140 137 124 134 112 C132 132 128 150 127 168 C127 186 132 200 133 216 C134 250 130 280 127 302 C125 316 130 332 129 352 C128 374 122 392 120 405 C123 415 126 424 120 429 C114 432 106 431 104 425 C103 417 106 409 106 400 C106 384 108 368 108 350 C108 332 106 318 106 305 C106 280 104 250 100 226 C96 250 94 280 94 305 C94 318 92 332 92 350 C92 368 94 384 94 400 C94 409 97 417 96 425 C94 431 86 432 80 429 C74 424 77 415 80 405 C78 392 72 374 71 352 C70 332 75 316 73 302 C70 280 66 250 67 216 C68 200 73 186 73 168 C72 150 68 132 66 112 C63 124 62 140 60 158 C58 174 55 190 53 208 C54 216 56 228 54 237 C52 245 43 246 39 238 C35 228 37 214 41 207 C42 194 44 176 46 158 C47 140 48 122 49 104 C49 91 53 80 63 76 C73 72 84 71 90 65 C91 62 91 58 90 55 C86 50 82 43 82 32 C81 18 88 8 100 8 Z",
    shoulder: "M128 74 C142 74 156 86 156 104 C156 112 150 116 142 114 C136 110 130 100 126 88 Z",
    upperArm: "M133 106 H160 V160 H133 Z",
    forearm: "M136 160 H166 V212 H136 Z",
    chest: "M101 80 C112 78 126 80 134 90 C136 100 133 110 126 114 C116 118 106 117 101 114 Z",
    abs: ABS,
    thighFront: THIGH_FRONT,
    lowerLeg: LOWER_LEG,
    upperBack:
      "M100 62 C114 66 128 74 136 84 C138 100 136 114 132 126 C130 146 126 160 120 172 C112 176 106 176 100 176 Z",
    obliqueBack: "M120 150 H134 V190 H118 Z",
    glute: "M100 178 C114 176 130 186 134 204 C134 216 126 224 114 224 C106 224 100 220 100 214 Z",
    hamstring: "M100 224 H140 V306 H100 Z",
    frontLines: "M100 84 V196 M84 138 H116 M85 160 H115",
    backLines: "M100 66 V176 M82 100 C88 112 94 116 100 112 C106 116 112 112 118 100",
  },
  hips: {
    outline:
      "M100 10 C111 10 117 19 116 32 C116 42 113 49 109 54 C108 58 108 62 109 66 C114 71 122 73 130 77 C139 81 145 91 145 103 C146 121 148 139 150 157 C153 175 156 193 157 206 C161 213 163 226 159 236 C155 244 146 243 144 235 C142 226 144 214 145 207 C143 190 139 174 136 157 C133 140 131 124 128 112 C129 128 125 144 121 158 C119 174 133 196 135 218 C137 250 131 280 126 302 C124 316 128 332 127 352 C126 374 120 392 119 405 C122 415 124 424 118 429 C112 432 105 431 103 425 C102 417 105 409 105 400 C105 384 107 368 107 350 C107 332 105 318 105 305 C105 280 104 250 100 228 C96 250 95 280 95 305 C95 318 93 332 93 350 C93 368 95 384 95 400 C95 409 98 417 97 425 C95 431 88 432 82 429 C76 424 78 415 81 405 C80 392 74 374 73 352 C72 332 76 316 74 302 C69 280 63 250 65 218 C67 196 81 174 79 158 C75 144 71 128 72 112 C69 124 67 140 64 157 C61 174 57 190 55 207 C56 214 58 226 56 235 C54 243 45 244 41 236 C37 226 39 213 43 206 C44 193 47 175 50 157 C52 139 54 121 55 103 C55 91 61 81 70 77 C78 73 86 71 91 66 C92 62 92 58 91 54 C87 49 84 42 84 32 C83 19 89 10 100 10 Z",
    shoulder: "M121 75 C134 75 149 86 149 103 C149 111 144 114 137 112 C131 108 126 99 120 88 Z",
    upperArm: "M130 106 H156 V158 H130 Z",
    forearm: "M133 156 H162 V212 H142 Z",
    chest: "M101 84 C110 82 122 84 128 92 C131 102 128 112 121 116 C113 119 105 117 101 113 Z",
    abs: ABS,
    thighFront: THIGH_FRONT,
    lowerLeg: LOWER_LEG,
    upperBack:
      "M100 62 C112 66 122 73 129 82 C131 98 129 112 126 124 C124 144 120 158 116 170 C110 174 105 175 100 175 Z",
    obliqueBack: "M114 146 H128 V186 H112 Z",
    glute: "M100 176 C116 174 134 186 138 206 C138 220 128 228 114 228 C106 228 100 224 100 218 Z",
    hamstring: "M100 228 H140 V306 H100 Z",
    frontLines: "M100 84 V196 M87 140 H113 M89 160 H111",
    backLines: "M100 66 V174 M85 98 C90 110 95 114 100 110 C105 114 110 110 115 98",
  },
};

const fig = computed(() => FIGURES[props.shape] ?? FIGURES.shoulders);

let uid = 0;
const id = `body-${++uid}-${Math.random().toString(36).slice(2, 7)}`;

// Unshaded groups show the plain body color; any heat starts visibly above it.
const level = (group: string) => {
  const h = props.heat[group] ?? 0;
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
            <path :d="fig.shoulder" class="region" :style="{ '--o': level('Shoulders') }" />
            <path :d="fig.upperArm" class="region" :style="{ '--o': level('Arms') }" />
            <path :d="fig.forearm" class="region" :style="{ '--o': level('Arms') }" />
            <template v-if="side === 'front'">
              <path :d="fig.chest" class="region" :style="{ '--o': level('Chest') }" />
              <path :d="fig.abs" class="region" :style="{ '--o': level('Core') }" />
              <path :d="fig.thighFront" class="region" :style="{ '--o': level('Legs') }" />
            </template>
            <template v-else>
              <path :d="fig.upperBack" class="region" :style="{ '--o': level('Back') }" />
              <path :d="fig.obliqueBack" class="region" :style="{ '--o': level('Core') }" />
              <path :d="fig.glute" class="region" :style="{ '--o': level('Legs') }" />
              <path :d="fig.hamstring" class="region" :style="{ '--o': level('Legs') }" />
            </template>
            <path :d="fig.lowerLeg" class="region" :style="{ '--o': level('Legs') }" />
          </g>
        </template>
        <!-- a few anatomy lines: the midline, ab rows or chest / shoulder blades -->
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
/* A region is the body color with the accent mixed in by the group's heat; the thin --surface
   stroke separates neighboring muscles. */
.region {
  fill: color-mix(in srgb, var(--accent) calc(var(--o, 0) * 100%), var(--surface-2));
  stroke: var(--surface);
  stroke-width: 1.5;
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
