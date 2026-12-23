<script setup lang="ts">
// Edit a logged entry: fix a typo, switch between quick and per set, or move it to another day.
// The weight stays in the unit the entry was logged in. A cardio entry edits its time
// and distance; a hold its seconds and a carry its distance, where a lift has reps.
import { computed, ref, watch } from "vue";
import type { LogBody } from "../lib/api";
import {
  AMOUNT_FIELD,
  AMOUNT_LIMITS,
  amountLabel,
  amountOf,
  atDay,
  cardioDistanceOf,
  cardioDistanceUnit,
  cardioSeconds,
  dayKey,
  isCardio,
  makeSet,
  MAX_CARDIO_DISTANCE,
  setMeasure,
  setsOf,
  summarizeSets,
  validCardioDistance,
  validCardioTime,
  validSets,
  weightLabel,
  weightStep,
  type LoadFields,
  type Measure,
  type LogEntry,
  type QuickValues,
  type SetValues,
} from "../lib/lifting";
import AppModal from "./AppModal.vue";
import DateField from "./DateField.vue";
import SetsEditor from "./SetsEditor.vue";
import Stepper from "./Stepper.vue";

export type EntryPatch = LogBody & { performed_at: string };

const props = withDefaults(defineProps<{
  entry: LogEntry | null;
  busy?: boolean;
  exercise?: (LoadFields & { measure?: Measure; equipment?: string }) | null;
}>(), {
  busy: false,
});
const emit = defineEmits<{ save: [patch: EntryPatch]; cancel: [] }>();

const mode = ref<"quick" | "sets">("quick");
const weight = ref(0);
const amount = ref(1); // reps, a hold's seconds or a carry's distance
const sets = ref(1);
// What the entry's sets count, from the entry itself.
const measure = computed(() => (props.entry ? setMeasure(props.entry.set_details[0] ?? props.entry) : "reps"));
const limits = computed(() => AMOUNT_LIMITS[measure.value]);
const quick = (): QuickValues => ({
  weight: weight.value,
  sets: sets.value,
  [AMOUNT_FIELD[measure.value]]: amount.value,
});
const setRows = ref<SetValues[]>([]);
const day = ref("");
const cardio = computed(() => (props.entry ? isCardio(props.entry) : false));
const minutes = ref(0);
const seconds = ref(0);
const distance = ref(NaN); // cardio's, optional: NaN when empty

watch(
  () => props.entry,
  (entry) => {
    if (!entry) return;
    weight.value = entry.weight ?? 0;
    amount.value = amountOf(entry) || 1;
    sets.value = entry.sets ?? 1;
    minutes.value = Math.floor((entry.duration_seconds ?? 60) / 60);
    seconds.value = (entry.duration_seconds ?? 60) % 60;
    distance.value = entry.cardio_distance ?? NaN;
    setRows.value = entry.set_details.map((s) => ({ ...s }));
    mode.value = entry.set_details.length ? "sets" : "quick";
    day.value = dayKey(entry.performed_at);
  },
  { immediate: true },
);

function switchMode(next: "quick" | "sets") {
  if (next === mode.value || !props.entry) return;
  if (next === "sets") {
    setRows.value = setsOf({ unit: props.entry.unit, reps: null, ...quick() });
  } else if (setRows.value.length) {
    const top = summarizeSets(setRows.value);
    weight.value = top.weight;
    sets.value = top.sets;
    amount.value = amountOf(top);
  }
  mode.value = next;
}

const valid = computed(
  () =>
    Boolean(day.value) &&
    (cardio.value
      ? validCardioTime(minutes.value, seconds.value) && validCardioDistance(distance.value)
      : mode.value === "sets"
        ? validSets(setRows.value, measure.value)
        : validSets([makeSet(weight.value, measure.value, amount.value)], measure.value)),
);

function save() {
  if (!props.entry || !valid.value) return;
  // Keep the entry's own time of day; only the date moves.
  const performed_at = atDay(day.value, new Date(props.entry.performed_at));
  if (cardio.value) {
    const duration_seconds = cardioSeconds(minutes.value, seconds.value);
    emit("save", { duration_seconds, cardio_distance: cardioDistanceOf(distance.value), performed_at });
    return;
  }
  emit(
    "save",
    mode.value === "sets"
      ? { set_details: setRows.value, performed_at }
      : { ...quick(), performed_at },
  );
}
</script>

<template>
  <AppModal
    :open="entry !== null"
    title="Edit entry"
    :busy="busy"
    placement="top"
    @close="emit('cancel')"
  >
    <form v-if="entry" id="edit-entry" class="stack fields" @submit.prevent="save">
      <template v-if="cardio">
        <Stepper v-model="minutes" label="Minutes" :step="5" :max="1440" />
        <Stepper v-model="seconds" label="Seconds" :step="5" :max="59" />
        <Stepper
          v-model="distance"
          :label="`Distance (${cardioDistanceUnit(entry.unit)})`"
          :step="0.5"
          :max="MAX_CARDIO_DISTANCE"
          decimals
          optional
        />
      </template>
      <template v-else>
        <div class="segmented" role="group" aria-label="How this entry was logged">
          <button type="button" :aria-pressed="mode === 'quick'" @click="switchMode('quick')">
            Quick
          </button>
          <button type="button" :aria-pressed="mode === 'sets'" @click="switchMode('sets')">
            Per set
          </button>
        </div>
        <template v-if="mode === 'quick'">
          <Stepper
            v-model="weight"
            :label="weightLabel(entry.unit, exercise)"
            :step="weightStep(entry.unit)"
            :max="5000"
            decimals
          />
          <!-- Stacked, not side by side: the dialog is too narrow for two steppers in a row. -->
          <Stepper
            v-model="amount"
            :label="amountLabel(measure, entry.unit)"
            :step="limits.step"
            :min="limits.min"
            :max="limits.max"
            :decimals="!limits.whole"
          />
          <Stepper v-model="sets" label="Sets" :min="1" :max="100" />
        </template>
        <SetsEditor
          v-else
          v-model="setRows"
          :unit="entry.unit"
          id-prefix="edit"
          :measure="measure"
          :weight-label="weightLabel(entry.unit, exercise)"
        />
      </template>
      <DateField id="edit-day" v-model="day" label="Date" />
    </form>
    <template #actions>
      <button type="button" class="btn" :disabled="busy" @click="emit('cancel')">Cancel</button>
      <button type="submit" form="edit-entry" class="btn btn-primary" :disabled="busy || !valid">
        {{ busy ? "Saving…" : "Save" }}
      </button>
    </template>
  </AppModal>
</template>

<style scoped>
.fields {
  color: var(--text);
  margin-top: 12px;
}
</style>
