<script setup lang="ts">
// Plate calculator (Pro, barbell exercises; lib/plates.ts): the plates per side for the weight on
// the form, the barbell (saved to the account, like Settings > Barbell), and warm-up sets up to the
// working weight. The warm-up-sets experiment decides whether one tap adds them or they're a guide.
import { computed, ref } from "vue";
import AppModal from "./AppModal.vue";
import { api } from "../lib/api";
import { formatWeight, type SetValues, type Unit } from "../lib/lifting";
import { BARS, formatPlates, loadBar, PLATES, warmupSets, type Bar } from "../lib/plates";
import { session, setUser } from "../lib/session";

const props = defineProps<{
  open: boolean;
  /** The weight to load: the quick weight, or the chosen (else heaviest) set. */
  weight: number;
  /** The heaviest working set, which warm-ups build to. */
  working: number;
  unit: Unit;
  /** Show "Add warm-ups" (the warm-up-sets experiment's default). */
  canAdd: boolean;
}>();
const emit = defineEmits<{ close: []; add: [sets: SetValues[]] }>();

const bar = computed<Bar>(() => session.user?.bar ?? "standard");
const loading = computed(() => loadBar(props.weight, props.unit, bar.value));
const warmups = computed(() => warmupSets(props.working, props.unit, bar.value));
const plateText = (w: number) => formatPlates(loadBar(w, props.unit, bar.value).perSide);
// Plates drawn to scale against the heaviest plate there is, so a 2.5 still shows.
const heaviest = computed(() => PLATES[props.unit][0]!);
const height = (p: number) => `${Math.round(30 + (70 * p) / heaviest.value)}%`;

const barError = ref("");
async function chooseBar(next: Bar) {
  barError.value = "";
  if (next === bar.value) return;
  try {
    setUser(await api.setBar(next));
  } catch (e) {
    barError.value = (e as Error).message;
  }
}

function add() {
  emit("add", warmups.value);
  emit("close");
}
</script>

<template>
  <AppModal :open="open" title="Plates" @close="emit('close')">
    <p class="target">
      <strong>{{ formatWeight(weight, unit) }}</strong>
      <span v-if="loading.belowBar">Lighter than the {{ formatWeight(loading.bar, unit) }} bar.</span>
      <span v-else>Per side: <strong class="plates-text">{{ formatPlates(loading.perSide) }}</strong></span>
    </p>
    <p v-if="!loading.belowBar && !loading.exact" class="muted small">
      Can't be loaded exactly; that's {{ formatWeight(loading.total, unit) }}.
    </p>
    <div
      v-if="loading.perSide.length"
      class="drawing"
      role="img"
      :aria-label="`One side of the bar: ${formatPlates(loading.perSide)}`"
    >
      <span class="sleeve" />
      <span v-for="(p, i) in loading.perSide" :key="i" class="plate" :style="{ height: height(p) }">
        {{ p.toLocaleString(undefined, { maximumFractionDigits: 2 }) }}
      </span>
      <span class="sleeve end" />
    </div>

    <span class="label section-title" id="plates-bar-label">Barbell</span>
    <div class="segmented" role="group" aria-labelledby="plates-bar-label">
      <button
        v-for="b in BARS"
        :key="b.value"
        type="button"
        :aria-pressed="bar === b.value"
        @click="chooseBar(b.value)"
      >
        <span>{{ b.label }}</span> <small>{{ b[unit] }} {{ unit }}</small>
      </button>
    </div>
    <p v-if="barError" class="error" role="alert">{{ barError }}</p>

    <template v-if="warmups.length">
      <span class="label section-title">Warm-up sets to {{ formatWeight(working, unit) }}</span>
      <ol class="warmups" aria-label="Suggested warm-up sets">
        <li v-for="(s, i) in warmups" :key="i">
          <span class="set">{{ s.weight }} × {{ s.reps }}</span>
          <span class="muted">{{ plateText(s.weight) }}</span>
        </li>
      </ol>
    </template>
    <p v-else class="muted small">No warm-ups: the working weight is the empty bar.</p>
    <p class="muted small how"><a href="/help/plates-and-warm-ups/">How it works</a></p>

    <template #actions>
      <button type="button" class="btn" :class="{ wide: !(canAdd && warmups.length) }" @click="emit('close')">
        Close
      </button>
      <button v-if="canAdd && warmups.length" type="button" class="btn btn-primary nowrap" @click="add">
        Add warm-ups
      </button>
    </template>
  </AppModal>
</template>

<style scoped>
.small {
  font-size: 0.9rem;
}
.target {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0 0 8px;
  color: var(--text);
}
.target > strong {
  font-size: 1.4rem;
  font-variant-numeric: tabular-nums;
}
.drawing {
  display: flex;
  align-items: center;
  gap: 3px;
  height: 84px;
  margin: 8px 0 16px;
}
.sleeve {
  width: 28px;
  height: 10px;
  border-radius: 3px;
  background: var(--text-muted);
}
.sleeve.end {
  width: 12px;
}
.plate {
  display: grid;
  place-items: center;
  min-width: 28px;
  padding: 0 2px;
  border-radius: 4px;
  background: var(--accent);
  color: var(--accent-text);
  font-size: 0.75rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.section-title {
  display: block;
  margin: 16px 0 6px;
}
.warmups {
  margin: 0;
  padding: 0;
  list-style: none;
}
.warmups li {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 6px 0;
  border-bottom: 1px solid var(--border);
}
.warmups .set {
  color: var(--text);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
/* Bar name over its weight, so three fit across a phone. */
.segmented button {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  line-height: 1.2;
  padding-block: 4px;
}
.segmented small {
  font-weight: 500;
}
.how {
  margin: 12px 0 0;
}
.nowrap {
  padding-inline: 8px;
  white-space: nowrap;
}
.wide {
  grid-column: 1 / -1;
}
</style>
