<script setup lang="ts">
import BackButton from "../components/BackButton.vue";
// One day's summary, made automatically from everything logged that local day (Grant,
// 2026-12-10: it replaced grouping entries into workouts by hand, and summaries are Free). A
// routine run that day names the day and shows its steps with what's next; otherwise the
// title is the date. A session past midnight counts as two days.
import { computed, ref, watch } from "vue";
import { useRouter } from "vue-router";
import MuscleGroupRows from "../components/MuscleGroupRows.vue";
import MuscleHeatCard from "../components/MuscleHeatCard.vue";
import SummaryStats from "../components/SummaryStats.vue";
import { track } from "../lib/loading";
import { api, type EntryWithExercise, type Workout } from "../lib/api";
import { useDayNeighbors } from "../lib/day-nav";
import { dayRange, formatDay, formatShort, today } from "../lib/lifting";
import { session } from "../lib/session";
import { useWeighIns, withLoad } from "../lib/body-weight";
import { compact, groupRows } from "../lib/summary";
import {
  byExercise,
  dayTitle,
  formatMinutes,
  nextStep,
  routineSteps,
  workoutStats,
} from "../lib/workout";

const props = defineProps<{ date: string }>();
const router = useRouter();
const unit = computed(() => session.user?.unit ?? "lb");

const valid = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= today();
const isToday = computed(() => props.date === today());

const entries = ref<EntryWithExercise[]>([]);
const runs = ref<Workout[]>([]);
const loadedDay = ref("");
const error = ref("");

watch(
  () => props.date,
  async (day) => {
    if (!valid(day)) return router.replace("/");
    error.value = "";
    try {
      const [start, end] = dayRange(day);
      const [rows, started] = await track(
        Promise.all([api.logsBetween(start, end), api.workoutsBetween(start, end)]),
      );
      if (props.date !== day) return; // a slower, older answer
      entries.value = rows;
      runs.value = started;
      loadedDay.value = day;
    } catch (e) {
      error.value = (e as Error).message;
    }
  },
  { immediate: true },
);
const loaded = computed(() => loadedDay.value === props.date);

// The arrows skip days with nothing logged (lib/day-nav.ts).
const neighbors = useDayNeighbors(computed(() => (valid(props.date) ? props.date : null)));
function openDay(day: string) {
  router.replace(`/day/${day}`);
}

const title = computed(() => (loaded.value ? dayTitle(runs.value) : null));

// Volume counts body weight on bodyweight and assisted exercises (lib/body-weight.ts).
const weighIns = useWeighIns();
const loadedEntries = computed(() => withLoad(entries.value, (e) => e.exercise, weighIns.value));
const stats = computed(() => workoutStats(loadedEntries.value, unit.value));
// Same cards and muscle-group rows as the week summary (no comparison: one day).
const statCards = computed(() => {
  const s = stats.value;
  return [
    { label: "Exercises", value: String(s.exercises.length) },
    { label: "Sets", value: String(s.sets) },
    { label: "Volume", value: `${compact(s.volume)} ${unit.value}` },
    { label: "Duration", value: formatMinutes(s.minutes) || "—" },
  ];
});
const groups = computed(() => groupRows(loadedEntries.value, [], unit.value));
// One row per exercise, in the order first done.
const rows = computed(() => byExercise(entries.value));

// Routines run this day, each with its steps and what's next.
const routineCards = computed(() =>
  runs.value
    .filter((w) => w.routine_exercises.length)
    .map((w) => {
      const steps = routineSteps(w.routine_exercises, w.entries);
      return { run: w, steps, next: nextStep(steps) };
    }),
);
const stepLink = (run: Workout, exerciseId: number) =>
  `/exercise/${exerciseId}?workout=${run.id}&day=${props.date}`;
const exerciseLink = (exerciseId: number) => `/exercise/${exerciseId}?day=${props.date}`;
</script>

<template>
  <main>
    <header class="topbar">
      <BackButton />
      <h1>{{ title ?? formatDay(date) }}</h1>
    </header>

    <div class="day-nav">
      <button
        type="button"
        class="btn icon-btn"
        aria-label="Previous day with logs"
        :disabled="!neighbors?.previous"
        @click="neighbors?.previous && openDay(neighbors.previous)"
      >
        ‹
      </button>
      <div class="day-label">
        <strong>{{ isToday ? "Today" : formatDay(date) }}</strong>
        <small v-if="loaded && formatMinutes(stats.minutes)" class="muted">
          {{ formatMinutes(stats.minutes) }}
        </small>
      </div>
      <button
        type="button"
        class="btn icon-btn"
        aria-label="Next day with logs"
        :disabled="!neighbors?.next"
        @click="neighbors?.next && openDay(neighbors.next)"
      >
        ›
      </button>
    </div>

    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-else-if="!loaded" class="muted">Loading…</p>

    <template v-else>
      <!-- Following a routine: its exercises in order, with what's next. -->
      <section
        v-for="c in routineCards"
        :key="c.run.id"
        class="steps-card card"
        :aria-label="`Routine: ${c.run.name}`"
      >
        <h2 v-if="routineCards.length > 1" class="steps-title">{{ c.run.name }}</h2>
        <RouterLink v-if="c.next" :to="stepLink(c.run, c.next.exercise.id)" class="btn btn-primary btn-block">
          Next: {{ c.next.exercise.name }}
        </RouterLink>
        <p v-else class="done-note">Routine done. Nice work.</p>
        <ol class="steps">
          <li v-for="(s, i) in c.steps" :key="i" :class="{ done: s.done }">
            <span class="check" aria-hidden="true">{{ s.done ? "✓" : i + 1 }}</span>
            <RouterLink :to="stepLink(c.run, s.exercise.id)" class="step-link">
              {{ s.exercise.name }}
              <span class="sr-only">{{ s.done ? "(done)" : "(not done yet)" }}</span>
            </RouterLink>
          </li>
        </ol>
      </section>

      <template v-if="entries.length">
        <SummaryStats label="Day summary" :stats="statCards" />
        <!-- Same scope as this page: this day's entries only, unweighted. -->
        <MuscleHeatCard :entries="entries" />
        <MuscleGroupRows :groups="groups" :unit="unit" />

        <h2>Exercises</h2>
        <ul class="list">
          <li v-for="row in rows" :key="row.exercise.id">
            <RouterLink :to="exerciseLink(row.exercise.id)" class="list-row">
              <span class="grow">
                {{ row.exercise.name }}
                <small>{{ row.entries.map(formatShort).join(", ") }}</small>
              </span>
              <span aria-hidden="true" class="muted">›</span>
            </RouterLink>
          </li>
        </ul>
      </template>
      <p v-else-if="routineCards.length" class="muted">Nothing logged yet. Start with the first exercise above.</p>
      <p v-else class="muted">Nothing logged on {{ formatDay(date) }}.</p>
    </template>
  </main>
</template>

<style scoped>
.day-nav {
  display: grid;
  grid-template-columns: var(--tap) 1fr var(--tap);
  align-items: center;
  gap: 8px;
  margin-bottom: 16px;
}
.day-nav .btn {
  padding: 0;
}
.day-label {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
}
.day-label small {
  font-size: 0.85rem;
}
.steps-card {
  display: grid;
  gap: 12px;
  margin-bottom: 16px;
}
.steps-title {
  margin: 0;
  font-size: 1rem;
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
</style>
