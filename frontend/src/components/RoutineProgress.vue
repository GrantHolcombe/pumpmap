<script setup lang="ts">
// One routine run's progress on Home's day view (Grant, 2026-12-15: progress belongs where you
// are while working through the routine, not on the day summary, which is for afterwards). Its
// exercises in order with ticks, and a Next button. It collapses to its header and Next button,
// remembered on this device, and the run can be deleted from the day: an accidental duplicate
// start, say. With entries logged to it, you choose whether they stay on the day as ordinary logs
// or go too; either way it takes a deliberate second tap.
import { computed, ref } from "vue";
import AppModal from "./AppModal.vue";
import { api, type Workout } from "../lib/api";
import { track } from "../lib/loading";
import { pendingForRun } from "../lib/outbox";
import { session } from "../lib/session";
import { nextStep, routineSteps, stepLink } from "../lib/workout";

const props = defineProps<{ run: Workout; day: string }>();
const emit = defineEmits<{ deleted: [] }>();

const steps = computed(() =>
  routineSteps(props.run.routine_exercises, [
    ...props.run.entries,
    ...pendingForRun(session.user?.id, props.run.id),
  ]),
);
const next = computed(() => nextStep(steps.value));
const doneCount = computed(() => steps.value.filter((s) => s.done).length);

// Open or collapsed: one setting for every routine card, remembered on this device.
const OPEN_KEY = "pumpmap.routineProgress";
function readOpen() {
  try {
    return localStorage.getItem(OPEN_KEY) !== "collapsed";
  } catch {
    return true;
  }
}
const open = ref(readOpen());
function toggle() {
  open.value = !open.value;
  try {
    localStorage.setItem(OPEN_KEY, open.value ? "open" : "collapsed");
  } catch {
    // Storage blocked: it just won't be remembered.
  }
}
const listId = `steps-${props.run.id}`;

// Deleting the run. Entries logged to it stay unless "delete" is picked.
const entryCount = computed(() => props.run.entries.length);
const asking = ref(false);
const choice = ref<"keep" | "delete">("keep");
const busy = ref(false);
const error = ref("");
function askDelete() {
  choice.value = "keep";
  error.value = "";
  asking.value = true;
}
async function confirmDelete() {
  busy.value = true;
  error.value = "";
  try {
    await track(api.deleteWorkout(props.run.id, entryCount.value > 0 && choice.value === "delete"));
    asking.value = false;
    emit("deleted");
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
const entriesWord = computed(() => (entryCount.value === 1 ? "1 entry" : `${entryCount.value} entries`));
const confirmLabel = computed(() =>
  entryCount.value && choice.value === "delete" ? `Delete run and ${entriesWord.value}` : "Delete run",
);
</script>

<template>
  <section class="steps-card card" :aria-label="`Routine: ${run.name}`">
    <button
      type="button"
      class="head"
      :aria-expanded="open"
      :aria-controls="listId"
      @click="toggle"
    >
      <span class="name">{{ run.name }}</span>
      <span class="muted count">{{ doneCount }} of {{ steps.length }}</span>
      <span class="chevron" :class="{ open }" aria-hidden="true">›</span>
      <span class="sr-only">{{ open ? "Hide steps" : "Show steps" }}</span>
    </button>

    <RouterLink v-if="next" :to="stepLink(run.id, day, next)" class="btn btn-primary btn-block">
      Next: {{ next.exercise.name }}
    </RouterLink>
    <p v-else class="done-note">Routine done. Nice work.</p>

    <div v-show="open" :id="listId" class="body">
      <ol class="steps">
        <li v-for="(s, i) in steps" :key="i" :class="{ done: s.done, superset: s.superset !== null }">
          <span class="check" aria-hidden="true">{{ s.done ? "✓" : s.label }}</span>
          <RouterLink :to="stepLink(run.id, day, s)" class="step-link">
            {{ s.exercise.name }}
            <span class="sr-only">{{ s.done ? "(done)" : "(not done yet)" }}</span>
          </RouterLink>
          <small v-if="s.superset !== null" class="muted rounds">
            {{ Math.min(s.logged, s.rounds) }} of {{ s.rounds }} rounds
          </small>
        </li>
      </ol>
      <button type="button" class="btn btn-ghost delete" @click="askDelete">Delete this run</button>
    </div>

    <AppModal :open="asking" :title="`Delete this run of ${run.name}?`" :busy="busy" @close="asking = false">
      <p v-if="!entryCount">Nothing is logged to it yet. The routine itself stays in Routines.</p>
      <fieldset v-else class="choices" :disabled="busy">
        <legend>{{ entriesWord }} logged to it. What should happen to {{ entryCount === 1 ? "it" : "them" }}?</legend>
        <label class="option">
          <input v-model="choice" type="radio" name="run-entries" value="keep" />
          <span>Keep the sets<small class="muted">They stay on the day as ordinary logs.</small></span>
        </label>
        <label class="option">
          <input v-model="choice" type="radio" name="run-entries" value="delete" />
          <span>Delete the sets too<small class="muted">They're removed from the day for good.</small></span>
        </label>
      </fieldset>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <template #actions>
        <button type="button" class="btn" :disabled="busy" autofocus @click="asking = false">Cancel</button>
        <button type="button" class="btn btn-danger" :disabled="busy" @click="confirmDelete">
          {{ confirmLabel }}
        </button>
      </template>
    </AppModal>
  </section>
</template>

<style scoped>
.steps-card {
  display: grid;
  gap: 12px;
  margin-bottom: 16px;
}
.head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  margin: -8px 0;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.name {
  flex: 1;
  min-width: 0;
  font-weight: 700;
  overflow-wrap: anywhere;
}
.count {
  font-size: 0.9rem;
}
.chevron {
  font-size: 1.4rem;
  line-height: 1;
  transform: rotate(90deg);
  transition: transform 0.15s;
}
.chevron.open {
  transform: rotate(-90deg);
}
.done-note {
  margin: 0;
  color: var(--success);
  font-weight: 600;
}
.body {
  display: grid;
  gap: 8px;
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
.steps .superset {
  margin-left: -8px;
  padding-left: 5px;
  border-left: 3px solid var(--accent);
}
.rounds {
  flex: none;
}
.done .step-link {
  color: var(--text-muted);
}
.delete {
  justify-self: start;
  min-height: 44px;
  padding: 0 4px;
  color: var(--danger);
  font-size: 0.95rem;
}
.choices {
  display: grid;
  gap: 10px;
  margin: 0;
  padding: 0;
  border: 0;
}
.choices legend {
  margin-bottom: 10px;
  padding: 0;
}
.option {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  min-height: 44px;
  cursor: pointer;
}
.option input {
  margin-top: 4px;
  accent-color: var(--accent);
}
.option span {
  display: grid;
  gap: 2px;
  font-weight: 600;
}
.option small {
  font-weight: 400;
}
@media (prefers-reduced-motion: reduce) {
  .chevron {
    transition: none;
  }
}
</style>
