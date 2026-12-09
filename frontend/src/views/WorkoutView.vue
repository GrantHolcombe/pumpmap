<script setup lang="ts">
import BackButton from "../components/BackButton.vue";
// One workout: what was done, a summary (Pro in the plan, Grant 2026-11-30; ungated until
// billing), and, when it was started from a routine, the routine's exercises in order with
// what's next. Rename it, or ungroup it (the entries stay).
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import AppModal from "../components/AppModal.vue";
import ConfirmDialog from "../components/ConfirmDialog.vue";
import MuscleGroupRows from "../components/MuscleGroupRows.vue";
import MuscleHeatCard from "../components/MuscleHeatCard.vue";
import ProLocked from "../components/ProLocked.vue";
import SummaryStats from "../components/SummaryStats.vue";
import { track } from "../lib/loading";
import { api, type Workout } from "../lib/api";
import { dayKey, formatDay, formatShort } from "../lib/lifting";
import { hasPro } from "../lib/pro";
import { session } from "../lib/session";
import { useWeighIns, withLoad } from "../lib/body-weight";
import { compact, groupRows } from "../lib/summary";
import { byExercise, formatMinutes, nextStep, routineSteps, workoutStats } from "../lib/workout";

const props = defineProps<{ id: number }>();
const router = useRouter();
const pro = computed(() => hasPro(session.user));
const unit = computed(() => session.user?.unit ?? "lb");

const workout = ref<Workout>();
const error = ref("");

onMounted(load);
async function load() {
  try {
    workout.value = await track(api.workout(props.id));
  } catch (e) {
    error.value = (e as Error).message;
  }
}


const day = computed(() => {
  const first = workout.value?.entries[0];
  return first ? dayKey(first.performed_at) : null;
});
// Volume counts body weight on bodyweight and assisted exercises (lib/body-weight.ts).
const weighIns = useWeighIns();
const loadedEntries = computed(() => withLoad(workout.value?.entries ?? [], (e) => e.exercise, weighIns.value));
const stats = computed(() => (workout.value ? workoutStats(loadedEntries.value, unit.value) : null));
// Same cards and muscle-group rows as the week summary (no comparison: one session).
const statCards = computed(() => {
  const s = stats.value;
  if (!s) return [];
  return [
    { label: "Exercises", value: String(s.exercises.length) },
    { label: "Sets", value: String(s.sets) },
    { label: "Volume", value: `${compact(s.volume)} ${unit.value}` },
    { label: "Duration", value: formatMinutes(s.minutes) || "—" },
  ];
});
const groups = computed(() => groupRows(loadedEntries.value, [], unit.value));
// One row per exercise, in the order first done.
const rows = computed(() => byExercise(workout.value?.entries ?? []));
const steps = computed(() =>
  workout.value?.routine_exercises.length
    ? routineSteps(workout.value.routine_exercises, workout.value.entries)
    : [],
);
const next = computed(() => nextStep(steps.value));
const logLink = (exerciseId: number) => `/exercise/${exerciseId}?workout=${props.id}`;

// Rename
const renaming = ref(false);
const newName = ref("");
const busy = ref(false);
function openRename() {
  newName.value = workout.value?.name ?? "";
  renaming.value = true;
}
async function rename() {
  busy.value = true;
  try {
    workout.value = await api.updateWorkout(props.id, { name: newName.value.trim() });
    renaming.value = false;
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}

// Ungroup
const ungrouping = ref(false);
async function ungroup() {
  busy.value = true;
  try {
    await api.deleteWorkout(props.id);
    router.replace(day.value ? `/?day=${day.value}` : "/");
  } catch (e) {
    error.value = (e as Error).message;
    ungrouping.value = false;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <main>
    <header class="topbar">
      <BackButton />
      <h1>{{ workout?.name ?? "…" }}</h1>
      <button v-if="workout" type="button" class="btn btn-ghost" @click="openRename">Rename</button>
    </header>
    <p v-if="error" class="error" role="alert">{{ error }}</p>

    <template v-if="workout && stats">
      <p class="muted sub">
        {{ day ? formatDay(day) : "Not started yet" }}
        <template v-if="formatMinutes(stats.minutes)"> · {{ formatMinutes(stats.minutes) }}</template>
      </p>

      <!-- Following a routine: its exercises in order, with what's next. -->
      <section v-if="steps.length" class="steps-card card">
        <RouterLink v-if="next" :to="logLink(next.exercise.id)" class="btn btn-primary btn-block">
          Next: {{ next.exercise.name }}
        </RouterLink>
        <p v-else class="done-note">Routine done. Nice work.</p>
        <ol class="steps">
          <li v-for="(s, i) in steps" :key="i" :class="{ done: s.done }">
            <span class="check" aria-hidden="true">{{ s.done ? "✓" : i + 1 }}</span>
            <RouterLink :to="logLink(s.exercise.id)" class="step-link">
              {{ s.exercise.name }}
              <span class="sr-only">{{ s.done ? "(done)" : "(not done yet)" }}</span>
            </RouterLink>
          </li>
        </ol>
      </section>

      <ProLocked
        v-if="workout.entries.length && !pro"
        feature="Workout summary"
        detail="Sets, reps, volume and duration for this workout, and which muscles it hit."
      />
      <template v-else-if="workout.entries.length">
        <SummaryStats label="Workout summary" :stats="statCards" />
        <!-- Same scope as this page: this workout's entries only. -->
        <MuscleHeatCard :entries="workout.entries" />
        <MuscleGroupRows :groups="groups" :unit="unit" />
      </template>

      <h2>Exercises</h2>
      <ul v-if="rows.length" class="list">
        <li v-for="row in rows" :key="row.exercise.id">
          <RouterLink :to="logLink(row.exercise.id)" class="list-row">
            <span class="grow">
              {{ row.exercise.name }}
              <small>{{ row.entries.map(formatShort).join(", ") }}</small>
            </span>
            <span aria-hidden="true" class="muted">›</span>
          </RouterLink>
        </li>
      </ul>
      <p v-else class="muted">Nothing logged yet. Start with the first exercise above.</p>

      <button type="button" class="btn btn-ghost ungroup" @click="ungrouping = true">
        Ungroup this workout
      </button>
    </template>

    <AppModal :open="renaming" title="Rename workout" placement="top" :busy="busy" @close="renaming = false">
      <label class="label" for="workout-name">Name</label>
      <input
        id="workout-name"
        v-model="newName"
        class="input"
        maxlength="60"
        enterkeyhint="done"
        @keydown.enter.prevent="newName.trim() && rename()"
      />
      <template #actions>
        <button type="button" class="btn" :disabled="busy" @click="renaming = false">Cancel</button>
        <button type="button" class="btn btn-primary" :disabled="busy || !newName.trim()" @click="rename">
          Save
        </button>
      </template>
    </AppModal>

    <ConfirmDialog
      :open="ungrouping"
      title="Ungroup this workout?"
      confirm-label="Ungroup"
      :busy="busy"
      @confirm="ungroup"
      @cancel="ungrouping = false"
    >
      Your logged entries stay; they just won't be grouped as "{{ workout?.name }}" any more.
    </ConfirmDialog>
  </main>
</template>

<style scoped>
.sub {
  margin: -8px 0 16px;
}
.steps-card {
  display: grid;
  gap: 12px;
  margin-bottom: 16px;
}
.done-note {
  margin: 0;
  color: var(--success);
  font-weight: 600;
}
.steps {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 4px;
}
.steps li {
  display: flex;
  align-items: center;
  gap: 10px;
}
.check {
  flex: none;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  font-size: 0.85rem;
  font-weight: 700;
  background: var(--surface-2);
  color: var(--text-muted);
}
.done .check {
  background: var(--success);
  color: #fff;
}
.step-link {
  flex: 1;
  min-height: 40px;
  display: flex;
  align-items: center;
  text-decoration: none;
}
.done .step-link {
  color: var(--text-muted);
}
.ungroup {
  margin-top: 16px;
  color: var(--text-muted);
  min-height: 44px;
  padding: 0 4px;
}
</style>
