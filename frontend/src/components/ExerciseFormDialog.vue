<script setup lang="ts">
// Create a custom exercise, or edit/delete one (pass `exercise`). Custom exercises are personal:
// only the person who made them sees them.
import { computed, nextTick, ref, watch } from "vue";
import { EQUIPMENT, MUSCLE_GROUPS, type Exercise, type ExerciseFields } from "../lib/api";
import type { Measure } from "../lib/lifting";
import AppModal from "./AppModal.vue";

const props = withDefaults(
  defineProps<{
    open: boolean;
    exercise?: Exercise | null;
    initialName?: string;
    busy?: boolean;
    error?: string;
  }>(),
  { exercise: null, initialName: "", busy: false, error: "" },
);
const emit = defineEmits<{ save: [fields: ExerciseFields]; delete: []; cancel: [] }>();

const name = ref("");
const equipment = ref<ExerciseFields["equipment"]>("Machine");
const muscle = ref<ExerciseFields["muscle_group"]>("Chest");
// What a rep's load is: the logged weight, body weight plus it, or body weight minus it.
type LoadKind = "weights" | "bodyweight" | "assisted";
const loadKind = ref<LoadKind>("weights");
const share = ref("100");
// What each set counts: reps, a hold's time (Plank) or a carry's distance (Farmer's Carry).
const measure = ref<Measure>("reps");
const cardio = computed(() => muscle.value === "Cardio");
const nameInput = ref<HTMLInputElement>();
const editing = computed(() => props.exercise !== null);

watch(
  () => props.open,
  async (open) => {
    if (!open) return;
    const e = props.exercise;
    name.value = e?.name ?? props.initialName.trim();
    equipment.value = (e?.equipment as ExerciseFields["equipment"]) ?? "Machine";
    muscle.value = (e?.muscle_group as ExerciseFields["muscle_group"]) ?? "Chest";
    loadKind.value = e?.body_weight_pct ? (e.assisted ? "assisted" : "bodyweight") : "weights";
    share.value = String(e?.body_weight_pct ?? 100);
    measure.value = e && e.muscle_group !== "Cardio" ? (e.measure ?? "reps") : "reps";
    await nextTick();
    if (!editing.value) nameInput.value?.focus();
  },
  { immediate: true },
);

// Body weight shares only apply to exercises that count reps (they feed volume).
const usesBodyWeight = computed(() => !cardio.value && measure.value === "reps" && loadKind.value !== "weights");
const shareValue = computed(() => (/^\d{1,3}$/.test(share.value.trim()) ? Number(share.value) : NaN));
const shareValid = computed(() => !usesBodyWeight.value || (shareValue.value >= 1 && shareValue.value <= 100));
const valid = computed(
  () => name.value.trim().length > 0 && name.value.trim().length <= 80 && shareValid.value,
);

function save() {
  if (!valid.value) return;
  emit("save", {
    name: name.value.trim(),
    equipment: equipment.value,
    muscle_group: muscle.value,
    measure: cardio.value ? "time" : measure.value,
    body_weight_pct: usesBodyWeight.value ? shareValue.value : null,
    assisted: usesBodyWeight.value && loadKind.value === "assisted",
  });
}
</script>

<template>
  <AppModal
    :open="open"
    :title="editing ? 'Edit exercise' : 'New custom exercise'"
    :busy="busy"
    placement="top"
    @close="emit('cancel')"
  >
    <form id="exercise-form" class="stack fields" @submit.prevent="save">
      <p v-if="!editing" class="hint">Only you will see it.</p>
      <div>
        <label class="label" for="exercise-name">Name</label>
        <input
          id="exercise-name"
          ref="nameInput"
          v-model="name"
          class="input"
          maxlength="80"
          autocomplete="off"
          enterkeyhint="done"
          placeholder="e.g. Hammer Strength Row"
          required
        />
      </div>
      <div class="pair">
        <div>
          <label class="label" for="exercise-equipment">Equipment</label>
          <select id="exercise-equipment" v-model="equipment" class="input">
            <option v-for="e in EQUIPMENT" :key="e" :value="e">{{ e }}</option>
          </select>
        </div>
        <div>
          <label class="label" for="exercise-muscle">Muscle group</label>
          <select id="exercise-muscle" v-model="muscle" class="input">
            <option v-for="m in MUSCLE_GROUPS" :key="m" :value="m">{{ m }}</option>
          </select>
        </div>
      </div>
      <div v-if="!cardio">
        <label class="label" for="exercise-measure">Each set counts</label>
        <select id="exercise-measure" v-model="measure" class="input">
          <option value="reps">Reps</option>
          <option value="time">Time (a hold, like a plank)</option>
          <option value="distance">Distance (a carry or sled)</option>
        </select>
      </div>
      <div v-if="!cardio && measure === 'reps'" class="pair">
        <div>
          <label class="label" for="exercise-load">Weight logged</label>
          <select id="exercise-load" v-model="loadKind" class="input" aria-describedby="exercise-load-hint">
            <option value="weights">Weight lifted</option>
            <option value="bodyweight">Added weight</option>
            <option value="assisted">Assist</option>
          </select>
        </div>
        <div v-if="usesBodyWeight">
          <label class="label" for="exercise-share">Body weight %</label>
          <input
            id="exercise-share"
            v-model="share"
            class="input"
            inputmode="numeric"
            maxlength="3"
            autocomplete="off"
            :aria-invalid="!shareValid"
          />
        </div>
      </div>
      <p v-if="!cardio && measure !== 'reps'" class="hint">
        Each set logs a weight (0 for none) and {{ measure === "time" ? "how long you held it" : "how far you went" }}.
        Its sets count for the muscle group; volume counts reps only.
      </p>
      <p v-if="!cardio && measure === 'reps'" id="exercise-load-hint" class="hint">
        <template v-if="loadKind === 'weights'">Volume counts the weight you log.</template>
        <template v-else>
          Volume counts your body weight share
          {{ loadKind === "assisted" ? "minus the assist" : "plus any added weight" }}. Pull-ups and
          dips move about 100%, push-ups about 64%.
          <a href="/help/volume-and-1rm/#bodyweight">How it works</a>
        </template>
      </p>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <button
        v-if="editing"
        type="button"
        class="btn btn-ghost delete"
        :disabled="busy"
        @click="emit('delete')"
      >
        Delete this exercise…
      </button>
    </form>
    <template #actions>
      <button type="button" class="btn" :disabled="busy" @click="emit('cancel')">Cancel</button>
      <button type="submit" form="exercise-form" class="btn btn-primary" :disabled="busy || !valid">
        {{ busy ? "Saving…" : editing ? "Save" : "Create" }}
      </button>
    </template>
  </AppModal>
</template>

<style scoped>
.fields {
  color: var(--text);
  margin-top: 8px;
}
.hint {
  margin: 0;
  color: var(--text-muted);
  font-size: 0.9rem;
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
.delete {
  color: var(--danger);
  justify-self: start;
  padding: 0;
}
</style>
