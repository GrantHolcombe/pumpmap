<script setup lang="ts">
// The number field for a body stat, in the unit it's entered in. Height in inches is asked as
// feet and inches (two boxes); everything else is one decimal box with its unit beside it.
// The model is the value in `unit` (NaN while empty).
import { computed, ref, watch } from "vue";
import { feetAndInches, kindLabel, type BodyStatKind, type BodyStatUnit } from "../lib/body-stats";

const props = defineProps<{ id: string; kind: BodyStatKind; unit: BodyStatUnit }>();
const model = defineModel<number>({ required: true });

const label = computed(() => `${kindLabel(props.kind)}${props.unit === "in" ? "" : ` (${props.unit})`}`);

// What's typed, kept as text so "18." or an empty box survive while typing.
const text = ref("");
const feet = ref("");
const inches = ref("");
const num = (t: string) => (t.trim() === "" ? NaN : Number(t.trim().replace(",", ".")));

function fromModel(value: number) {
  if (!Number.isFinite(value)) {
    text.value = feet.value = inches.value = "";
    return;
  }
  text.value = String(Math.round(value * 10) / 10);
  const [ft, inch] = feetAndInches(value);
  feet.value = String(ft);
  inches.value = String(inch);
}
// Outside changes (opening the edit dialog, clearing after a save) refill the boxes; our own
// typing doesn't, because it already matches.
watch(model, (value) => {
  if (value !== current()) fromModel(value);
}, { immediate: true });

function current(): number {
  if (props.unit !== "in") return num(text.value);
  const ft = num(feet.value);
  const inch = num(inches.value);
  if (!Number.isFinite(ft) && !Number.isFinite(inch)) return NaN;
  return (Number.isFinite(ft) ? ft : 0) * 12 + (Number.isFinite(inch) ? inch : 0);
}
const typed = () => (model.value = current());
</script>

<template>
  <div class="body-value">
    <template v-if="unit === 'in'">
      <span class="label" :id="`${id}-label`">{{ label }}</span>
      <div class="row" role="group" :aria-labelledby="`${id}-label`">
        <label class="unit-box">
          <input
            :id="id"
            class="input"
            inputmode="numeric"
            aria-label="Feet"
            v-model="feet"
            @input="typed"
          />
          <span aria-hidden="true">ft</span>
        </label>
        <label class="unit-box">
          <input
            class="input"
            inputmode="decimal"
            aria-label="Inches"
            v-model="inches"
            @input="typed"
          />
          <span aria-hidden="true">in</span>
        </label>
      </div>
    </template>
    <template v-else>
      <label class="label" :for="id">{{ label }}</label>
      <div class="row">
        <span class="unit-box">
          <input
            :id="id"
            class="input"
            inputmode="decimal"
            v-model="text"
            @input="typed"
          />
          <span aria-hidden="true">{{ unit }}</span>
        </span>
      </div>
    </template>
  </div>
</template>

<style scoped>
.row {
  display: flex;
  gap: 8px;
}
.unit-box {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1;
  min-width: 0;
}
.unit-box .input {
  flex: 1;
  min-width: 0;
  font-size: 1.25rem;
  font-weight: 600;
}
.unit-box span {
  color: var(--text-muted);
}
</style>
