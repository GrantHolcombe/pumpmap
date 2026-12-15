<script setup lang="ts">
import BackButton from "../components/BackButton.vue";
// One day's summary, made automatically from everything logged that local day (Grant,
// 2026-12-10: it replaced grouping entries into workouts by hand, and summaries are Free). A
// routine run that day names the day; otherwise the title is the date. Its progress is on Home's
// view of the day, where you are while following it (Grant, 2026-12-15): this page is for after.
// A session past midnight counts as two days.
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
import { byExercise, dayTitle, formatMinutes, workoutStats } from "../lib/workout";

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
</style>
