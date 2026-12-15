<script setup lang="ts">
// Per-set entry: one row per set with its own weight and reps. "Add set" copies the last set's
// weight and reps, since the next one is usually the same or one plate different (not its type,
// RPE or note: a new set is a working set). Each set's ⋯ opens its type (warm-up, drop set, to
// failure), RPE and note; a warm-up's number is marked W, and so on.
// A hold (measure time) has seconds where the reps go and a carry (distance) a distance; RPE
// counts reps in reserve, so only rep exercises offer it.
import { computed, ref } from "vue";
import { nextFieldOnEnter } from "../lib/keyboard";
import {
  AMOUNT_FIELD,
  AMOUNT_LIMITS,
  amountLabel,
  DEFAULT_AMOUNT,
  formatRpe,
  kindMark,
  makeSet,
  plainSet,
  RPE_CHOICES,
  SET_KINDS,
  type Measure,
  type SetKind,
  type SetValues,
  type Unit,
} from "../lib/lifting";

// `chosen` is the set quick-pick weights fill (null: every set). Tapping a set's number chooses it
// without opening the keyboard, and again goes back to every set; focusing its weight chooses it
// too.
const props = defineProps<{
  unit: Unit;
  idPrefix: string;
  chosen?: number | null;
  /** The weight column's heading; "Weight (lb)" unless given. */
  weightLabel?: string;
  /** What each set counts; reps unless given. */
  measure?: Measure;
}>();
const sets = defineModel<SetValues[]>({ required: true });
const emit = defineEmits<{ choose: [index: number | null] }>();

const MAX_SETS = 100;

const m = computed(() => props.measure ?? "reps");
const field = computed(() => AMOUNT_FIELD[m.value]);
const limits = computed(() => AMOUNT_LIMITS[m.value]);
const amountName = computed(() => amountLabel(m.value, props.unit));
// "reps", "seconds" or "distance", for each set's field label.
const amountWord = computed(() => field.value);

function update(index: number, field: "weight" | "reps" | "seconds" | "distance", raw: string) {
  const value = Number(raw);
  if (raw === "" || Number.isNaN(value)) return;
  patch(index, { [field]: value });
}

function patch(index: number, change: Partial<SetValues>) {
  sets.value = sets.value.map((s, i) => (i === index ? { ...s, ...change } : s));
}

const setKind = (index: number, kind: SetKind | null) => patch(index, { kind });
const setRpe = (index: number, raw: string) => patch(index, { rpe: raw === "" ? null : Number(raw) });
const setNote = (index: number, raw: string) => patch(index, { note: raw.trim() ? raw : null });

// Which sets have their details open (by index).
const open = ref(new Set<number>());
function toggle(index: number) {
  const next = new Set(open.value);
  if (!next.delete(index)) next.add(index);
  open.value = next;
}

/** What a closed set's details say under it: "RPE 8 · 2 in reserve · felt fast". */
function extras(set: SetValues): string {
  return [set.rpe != null ? formatRpe(set.rpe) : "", set.note?.trim() ?? ""].filter(Boolean).join(" · ");
}
const kindName = (set: SetValues) => SET_KINDS.find((k) => k.value === (set.kind ?? null))!.label;

function add() {
  const last = sets.value.at(-1) ?? makeSet(0, m.value, DEFAULT_AMOUNT[m.value]);
  if (sets.value.length < MAX_SETS) sets.value = [...sets.value, plainSet(last)];
}

function remove(index: number) {
  if (sets.value.length <= 1) return;
  sets.value = sets.value.filter((_, i) => i !== index);
  open.value = new Set([...open.value].filter((i) => i !== index).map((i) => (i > index ? i - 1 : i)));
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
      <span>Set</span><span>{{ label }}</span><span>{{ amountName }}</span><span></span><span></span>
    </div>
    <ol class="rows">
      <li v-for="(set, i) in sets" :key="i" class="set" :class="{ chosen: chosen === i, warmup: set.kind === 'warmup' }">
        <div class="row">
          <button
            type="button"
            class="n"
            :aria-pressed="chosen === i"
            :aria-label="`Quick-pick weights fill set ${i + 1}`"
            @click="emit('choose', chosen === i ? null : i)"
          >
            {{ i + 1 }}<small v-if="kindMark(set.kind)" class="mark" :title="kindName(set)">{{ kindMark(set.kind) }}</small>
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
            :inputmode="limits.whole ? 'numeric' : 'decimal'"
            :step="limits.whole ? 1 : 'any'"
            :min="limits.min"
            :max="limits.max"
            :value="Number.isFinite(set[field]) ? set[field] : ''"
            :aria-label="`Set ${i + 1} ${amountWord}`"
            @input="update(i, field, ($event.target as HTMLInputElement).value)"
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
          <button
            type="button"
            class="btn btn-ghost icon-btn more"
            :aria-expanded="open.has(i)"
            :aria-controls="`${idPrefix}-d-${i}`"
            :aria-label="`Set ${i + 1} type${m === 'reps' ? ', RPE' : ''} and note`"
            @click="toggle(i)"
          >
            ⋯
          </button>
        </div>
        <p v-if="!open.has(i) && (set.kind || extras(set))" class="extras">
          <template v-if="set.kind">{{ kindName(set) }}</template>
          <template v-if="set.kind && extras(set)"> · </template>{{ extras(set) }}
        </p>
        <div v-if="open.has(i)" :id="`${idPrefix}-d-${i}`" class="details">
          <div class="segmented kinds" role="group" :aria-label="`Set ${i + 1} type`">
            <button
              v-for="k in SET_KINDS"
              :key="k.label"
              type="button"
              :aria-pressed="(set.kind ?? null) === k.value"
              @click="setKind(i, k.value)"
            >
              {{ k.label }}
            </button>
          </div>
          <label v-if="m === 'reps' || set.rpe != null" class="detail">
            <span>RPE</span>
            <select
              class="input"
              :value="set.rpe ?? ''"
              :aria-label="`Set ${i + 1} RPE`"
              @change="setRpe(i, ($event.target as HTMLSelectElement).value)"
            >
              <option value="">Not rated</option>
              <option v-for="r in RPE_CHOICES" :key="r" :value="r">{{ formatRpe(r) }}</option>
            </select>
          </label>
          <label class="detail">
            <span>Note</span>
            <input
              class="input note"
              type="text"
              maxlength="200"
              :value="set.note ?? ''"
              :aria-label="`Set ${i + 1} note`"
              placeholder="Optional"
              @input="setNote(i, ($event.target as HTMLInputElement).value)"
            />
          </label>
        </div>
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
  grid-template-columns: 36px minmax(0, 1fr) minmax(0, 0.7fr) 40px 40px;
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
.mark {
  display: block;
  font-size: 0.7rem;
  line-height: 1;
}
.warmup .row .input {
  color: var(--text-muted);
}
.extras {
  margin: 4px 0 0 44px;
  font-size: 0.85rem;
  color: var(--text-muted);
  overflow-wrap: anywhere;
}
.details {
  display: grid;
  gap: 8px;
  margin: 8px 0 4px 44px;
}
.kinds button {
  font-size: 0.85rem;
  padding: 0 4px;
}
.detail {
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr);
  align-items: center;
  gap: 8px;
  font-size: 0.85rem;
  color: var(--text-muted);
}
.detail .input {
  text-align: left;
  font-size: 1rem;
  font-weight: 400;
  padding: 0 8px;
}
.n[aria-pressed="true"] {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--accent-text);
}
.chosen .row .input:first-of-type {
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
