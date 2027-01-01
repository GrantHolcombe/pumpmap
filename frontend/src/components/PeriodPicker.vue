<script setup lang="ts">
// Week / Month / Year, and ‹ › to step one period at a time. The day it holds (v-model:day) is
// any day in the period, so changing the view stays around the same dates. › stops at the
// current period, and ‹ at the one holding `first`, the earliest day with something to show.
// `steps-only` leaves out the Week / Month / Year choice, for a page with its own.
import { computed } from "vue";
import { formatPeriod, inPeriod, PERIOD_VIEWS, periodOf, stepPeriod, type PeriodView } from "../lib/periods";

const props = defineProps<{ first: string; now: string; stepsOnly?: boolean }>();
const view = defineModel<PeriodView>("view", { required: true });
const day = defineModel<string>("day", { required: true });

const period = computed(() => periodOf(view.value, day.value));
const current = computed(() => inPeriod(period.value, props.now));
const canGoBack = computed(() => props.first < period.value.start);
</script>

<template>
  <div v-if="!stepsOnly" class="segmented" role="group" aria-label="Period">
    <button v-for="v in PERIOD_VIEWS" :key="v.value" type="button" :aria-pressed="view === v.value" @click="view = v.value">
      {{ v.label }}
    </button>
  </div>
  <div class="period-nav">
    <button
      type="button"
      class="btn icon-btn"
      :aria-label="`Previous ${view}`"
      :disabled="!canGoBack"
      @click="day = stepPeriod(period, -1, now)"
    >
      ‹
    </button>
    <div class="period-label" aria-live="polite">
      <strong>{{ current ? `This ${view}` : formatPeriod(period, now) }}</strong>
      <small v-if="current" class="muted">{{ formatPeriod(period, now) }}</small>
    </div>
    <button
      type="button"
      class="btn icon-btn"
      :aria-label="`Next ${view}`"
      :disabled="period.end >= now"
      @click="day = stepPeriod(period, 1, now)"
    >
      ›
    </button>
  </div>
</template>

<style scoped>
.period-nav {
  display: grid;
  grid-template-columns: var(--tap) 1fr var(--tap);
  align-items: center;
  gap: 8px;
  margin: 8px 0 12px;
}
.period-nav .btn {
  padding: 0;
}
.period-label {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  min-height: 44px;
}
.period-label small {
  font-size: 0.85rem;
}
</style>
