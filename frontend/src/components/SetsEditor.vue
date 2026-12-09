<script setup lang="ts">
// Per-set entry: one row per set with its own weight and reps. "Add set" copies the last set,
// since the next one is usually the same or one plate different.
import { computed } from "vue";
import { nextFieldOnEnter } from "../lib/keyboard";
import type { SetValues, Unit } from "../lib/lifting";

// `chosen` is the set quick-pick weights fill (null: every set). Tapping a set's number chooses it
// without opening the keyboard, and again goes back to every set; focusing its weight chooses it
// too.
const props = defineProps<{
  unit: Unit;
  idPrefix: string;
  chosen?: number | null;
  /** The weight column's heading; "Weight (lb)" unless given. */
  weightLabel?: string;
}>();
const sets = defineModel<SetValues[]>({ required: true });
const emit = defineEmits<{ choose: [index: number | null] }>();

const MAX_SETS = 100;

function update(index: number, field: keyof SetValues, raw: string) {
  const value = Number(raw);
  if (raw === "" || Number.isNaN(value)) return;
  sets.value = sets.value.map((s, i) => (i === index ? { ...s, [field]: value } : s));
}

function add() {
  const last = sets.value.at(-1) ?? { weight: 0, reps: 8 };
  if (sets.value.length < MAX_SETS) sets.value = [...sets.value, { ...last }];
}

function remove(index: number) {
  if (sets.value.length <= 1) return;
  sets.value = sets.value.filter((_, i) => i !== index);
  // The chosen set keeps being the chosen set; removing it goes back to every set.
  const chosen = props.chosen ?? null;
  if (chosen === index) emit("choose", null);
  else if (chosen !== null && chosen > index) emit("choose", chosen - 1);
}

const select = (event: FocusEvent) => (event.target as HTMLInputElement).select();
const label = computed(() => props.weightLabel ?? `Weight (${props.unit})`);
</script>

<template>
  <div class="sets-editor">
    <div class="head" aria-hidden="true">
      <span>Set</span><span>{{ label }}</span><span>Reps</span><span></span>
    </div>
    <ol class="rows">
      <li v-for="(set, i) in sets" :key="i" class="row" :class="{ chosen: chosen === i }">
        <button
          type="button"
          class="n"
          :aria-pressed="chosen === i"
          :aria-label="`Quick-pick weights fill set ${i + 1}`"
          @click="emit('choose', chosen === i ? null : i)"
        >
          {{ i + 1 }}
        </button>
        <input
          :id="`${idPrefix}-w-${i}`"
          class="input"
          type="number"
          inputmode="decimal"
          step="any"
          min="0"
          max="5000"
          :value="Number.isFinite(set.weight) ? set.weight : ''"
          :aria-label="`Set ${i + 1} ${label}`"
          @input="update(i, 'weight', ($event.target as HTMLInputElement).value)"
          @focus="(select($event), emit('choose', i))"
          enterkeyhint="next"
          @keydown="nextFieldOnEnter"
        />
        <input
          :id="`${idPrefix}-r-${i}`"
          class="input"
          type="number"
          inputmode="numeric"
          step="1"
          min="1"
          max="1000"
          :value="Number.isFinite(set.reps) ? set.reps : ''"
          :aria-label="`Set ${i + 1} reps`"
          @input="update(i, 'reps', ($event.target as HTMLInputElement).value)"
          @focus="select"
          enterkeyhint="next"
          @keydown="nextFieldOnEnter"
        />
        <button
          type="button"
          class="btn btn-ghost icon-btn"
          :aria-label="`Remove set ${i + 1}`"
          :disabled="sets.length === 1"
          @click="remove(i)"
        >
          ×
        </button>
      </li>
    </ol>
    <button type="button" class="btn btn-ghost add" :disabled="sets.length >= MAX_SETS" @click="add">
      + Add set
    </button>
  </div>
</template>

<style scoped>
.head,
.row {
  display: grid;
  grid-template-columns: 36px minmax(0, 1fr) minmax(0, 0.7fr) 44px;
  gap: 8px;
  align-items: center;
}
.head {
  font-size: 0.85rem;
  color: var(--text-muted);
  margin-bottom: 6px;
}
.rows {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 8px;
}
.n {
  min-height: 44px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 8px;
  background: none;
  font: inherit;
  font-weight: 700;
  color: var(--text-muted);
  cursor: pointer;
}
.n[aria-pressed="true"] {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--accent-text);
}
.chosen .input:first-of-type {
  border-color: var(--accent);
}
.input {
  text-align: center;
  font-size: 1.15rem;
  font-weight: 700;
  padding: 0 4px;
  min-width: 0;
  -moz-appearance: textfield;
  appearance: textfield;
}
.input::-webkit-outer-spin-button,
.input::-webkit-inner-spin-button {
  -webkit-appearance: none;
  margin: 0;
}
.icon-btn {
  font-size: 1.3rem;
  padding: 0;
}
.add {
  margin-top: 4px;
  padding: 0 4px;
  min-height: 44px;
  color: var(--accent);
}
</style>
