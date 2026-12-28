<script setup lang="ts">
// What one exercise name in an imported file becomes: one of ours, their own, or nothing.
import { computed, ref, watch } from "vue";
import { EQUIPMENT, MUSCLE_GROUPS, type Exercise, type ExerciseFields } from "../lib/api";
import { rankSearch } from "../lib/exercise-list";
import { customFor, kindOf, suggestions, type FileExercise } from "../lib/import-match";
import type { Choice } from "../lib/import-run";
import AppModal from "./AppModal.vue";

const props = defineProps<{
  item: FileExercise | null;
  choice: Choice | null;
  exercises: Exercise[];
}>();
const emit = defineEmits<{ choose: [choice: Choice]; close: [] }>();

const search = ref("");
const custom = ref<ExerciseFields | null>(null);

watch(
  () => props.item,
  (item) => {
    search.value = "";
    if (item) custom.value = props.choice?.type === "custom" ? { ...props.choice.fields } : customFor(item);
  },
  { immediate: true },
);

// Only exercises that log something this one has: a run can't become a bench press.
const possible = computed(() => props.exercises.filter((e) => props.item && props.item.has[kindOf(e)] > 0));
const shown = computed(() => {
  if (!props.item) return [];
  return search.value.trim()
    ? rankSearch(search.value, possible.value).slice(0, 20)
    : suggestions(props.item, possible.value);
});
const groups = computed(() => MUSCLE_GROUPS.filter((g) => (g === "Cardio" ? (props.item?.has.cardio ?? 0) > 0 : true)));
const current = computed(() => (props.choice?.type === "match" ? props.choice.exercise.id : null));

function useCustom() {
  if (!custom.value || !props.item) return;
  const cardio = custom.value.muscle_group === "Cardio";
  const measure = cardio || props.item.kind === "cardio" ? "time" : props.item.kind;
  emit("choose", { type: "custom", fields: { ...custom.value, measure } });
}
</script>

<template>
  <AppModal :open="item !== null" :title="item?.name ?? ''" placement="top" @close="emit('close')">
    <div v-if="item && custom" class="match">
      <label class="label" for="import-search">Which exercise is this?</label>
      <input
        id="import-search"
        v-model="search"
        class="input"
        type="search"
        autocomplete="off"
        enterkeyhint="search"
        placeholder="Search exercises"
      />
      <ul v-if="shown.length" class="list" aria-label="Exercises">
        <li v-for="e in shown" :key="e.id">
          <button
            type="button"
            class="list-row"
            :aria-current="e.id === current || undefined"
            @click="emit('choose', { type: 'match', exercise: e })"
          >
            <span class="grow">{{ e.name }}<small>{{ e.equipment }} · {{ e.muscle_group }}</small></span>
            <span v-if="e.id === current" class="tag">Chosen</span>
          </button>
        </li>
      </ul>
      <p v-else class="small">{{ search.trim() ? "Nothing found." : "Nothing in our list looks like it. Try searching." }}</p>

      <h3>Or keep it as your own</h3>
      <div class="pair">
        <div>
          <label class="label" for="import-equipment">Equipment</label>
          <select id="import-equipment" v-model="custom.equipment" class="input">
            <option v-for="e in EQUIPMENT" :key="e" :value="e">{{ e }}</option>
          </select>
        </div>
        <div>
          <label class="label" for="import-muscle">Muscle group</label>
          <select id="import-muscle" v-model="custom.muscle_group" class="input">
            <option v-for="m in groups" :key="m" :value="m">{{ m }}</option>
          </select>
        </div>
      </div>
      <button type="button" class="btn btn-block" @click="useCustom">Keep as my own exercise</button>
      <button type="button" class="btn btn-ghost btn-block" @click="emit('choose', { type: 'skip' })">
        Leave it out
      </button>
    </div>
    <template #actions>
      <button type="button" class="btn close" @click="emit('close')">Cancel</button>
    </template>
  </AppModal>
</template>

<style scoped>
.match {
  display: grid;
  gap: 8px;
  color: var(--text);
}
h3 {
  margin: 12px 0 0;
  font-size: 1rem;
}
.small {
  margin: 0;
  color: var(--text-muted);
  font-size: 0.9rem;
}
.list {
  max-height: 40vh;
  overflow-y: auto;
}
.list-row {
  border: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.pair {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}
.pair > div {
  min-width: 0;
}
select.input {
  padding: 0 10px;
}
.close {
  grid-column: 1 / -1;
}
</style>
