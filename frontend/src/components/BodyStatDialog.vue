<script setup lang="ts">
// Editing one body measurement: its value (in the unit shown on the Body screen) and its day.
// Deleting is the row's × on the Body screen, like log entries.
import { ref, watch } from "vue";
import AppModal from "./AppModal.vue";
import BodyValueField from "./BodyValueField.vue";
import DateField from "./DateField.vue";
import { atDay, dayKey } from "../lib/lifting";
import { checkValue, inUnit, kindLabel, type BodyStat, type BodyStatUnit } from "../lib/body-stats";

const props = defineProps<{ stat: BodyStat | null; unit: BodyStatUnit; busy?: boolean; error?: string }>();
const emit = defineEmits<{
  save: [body: { value: number; unit: BodyStatUnit; measured_at: string }];
  close: [];
}>();

const value = ref(NaN);
const day = ref("");
const problem = ref("");
watch(
  () => props.stat,
  (stat) => {
    if (!stat) return;
    value.value = Math.round(inUnit(stat, props.unit) * 10) / 10;
    day.value = dayKey(stat.measured_at);
    problem.value = "";
  },
  { immediate: true },
);

function save() {
  const stat = props.stat!;
  problem.value = checkValue(stat.kind, value.value, props.unit);
  if (problem.value) return;
  emit("save", {
    value: Math.round(value.value * 100) / 100,
    unit: props.unit,
    measured_at: atDay(day.value, new Date(stat.measured_at)),
  });
}
</script>

<template>
  <AppModal
    :open="stat !== null"
    :title="stat ? `Edit ${kindLabel(stat.kind).toLowerCase()}` : ''"
    :busy="busy"
    placement="top"
    @close="emit('close')"
  >
    <template v-if="stat">
      <BodyValueField id="edit-body-value" v-model="value" :kind="stat.kind" :unit="unit" />
      <DateField id="edit-body-day" v-model="day" label="Day" />
      <p v-if="problem || error" class="error" role="alert">{{ problem || error }}</p>
    </template>
    <template #actions>
      <button type="button" class="btn" :disabled="busy" @click="emit('close')">Cancel</button>
      <button type="button" class="btn btn-primary" :disabled="busy" @click="save">Save</button>
    </template>
  </AppModal>
</template>

<style scoped>
:deep(.date-field) {
  margin-top: 12px;
}
</style>
