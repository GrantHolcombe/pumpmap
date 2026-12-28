<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import DateField from "../components/DateField.vue";
import ExerciseBrowser from "../components/ExerciseBrowser.vue";
import ExerciseFormDialog from "../components/ExerciseFormDialog.vue";
import PasskeyOffer from "../components/PasskeyOffer.vue";
import RoutineProgress from "../components/RoutineProgress.vue";
import { track } from "../lib/loading";
import { api, type Exercise, type ExerciseFields, type RecentExercise, type Workout } from "../lib/api";
import { askPro, needsPro } from "../lib/pro";
import { outbox, pendingForRun, waitingFor } from "../lib/outbox";
import { session } from "../lib/session";
import { weekStart } from "../lib/summary";
import { byExercise, nextStep, routineSteps } from "../lib/workout";
import {
  dayKey,
  dayRange,
  formatDay,
  formatEntry,
  formatShort,
  relativeDay,
  shiftDay,
  today,
  type LogEntry,
} from "../lib/lifting";

const router = useRouter();
const route = useRoute();

const exercises = ref<Exercise[]>([]);
const recent = ref<RecentExercise[]>([]);
const query = ref("");
const equipment = ref<string | null>(null);
const error = ref("");
const loading = ref(true);

// Recent shows 5; one more is asked for, to know whether "View all" has anything to add.
const RECENT_SHOWN = 5;
const loadRecent = () => api.recent(RECENT_SHOWN + 1);
async function refreshRecent() {
  try {
    recent.value = await loadRecent();
  } catch {
    // Offline or a hiccup: keep what's shown.
  }
}
// The This week tab: this week's exercises, or the latest from before while the week is still empty,
// so there's always something to tap on a Monday (Grant, 2026-12-28).
const thisWeek = computed(() =>
  recent.value.filter((r) => dayKey(r.last.performed_at) >= weekStart(today())).slice(0, RECENT_SHOWN),
);
const recentRows = computed(() => (thisWeek.value.length ? thisWeek.value : recent.value.slice(0, RECENT_SHOWN)));

onMounted(async () => {
  try {
    [exercises.value, recent.value] = await track(Promise.all([api.exercises(), loadRecent()]));
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    loading.value = false;
  }
});

// Routine runs started today and not finished: Recent leads with a way back to them, so a second
// run isn't started by mistake (Grant, 2026-12-15).
const todayRuns = ref<Workout[]>([]);
async function loadTodayRuns() {
  try {
    const [start, end] = dayRange(today());
    todayRuns.value = await api.workoutsBetween(start, end);
  } catch {
    // Offline or a hiccup: Home works without it.
  }
}
onMounted(loadTodayRuns);
const unfinished = computed(() =>
  todayRuns.value
    .filter((w) => w.routine_exercises.length)
    .map((w) => {
      const steps = routineSteps(w.routine_exercises, [...w.entries, ...pendingForRun(session.user?.id, w.id)]);
      return { run: w, done: steps.filter((s) => s.done).length, total: steps.length, next: nextStep(steps) };
    })
    .filter((r) => r.next),
);

// Day view: the Recent area can show everything logged on one day instead. The day lives in the
// URL (?day=2026-11-20), so going into an exercise and back returns to the same day.
const viewDay = computed(() => {
  const day = route.query.day;
  return typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day) && day <= today() ? day : null;
});
// Opened on a day (starting a routine, or Back from an exercise in one), the day leads and Your
// exercises comes after it, so the routine's Next is on the first screen. Fixed until Home is opened
// again: switching tabs mustn't move the tabs.
const dayFirst = viewDay.value !== null;
const dayEntries = ref<(LogEntry & { exercise: Exercise })[]>([]);
// Routines run that day, with their progress (components/RoutineProgress.vue).
const dayRuns = ref<Workout[]>([]);
const dayLoading = ref(false);
const dayError = ref("");

function openDay(day: string | null) {
  router.replace({ query: day ? { day: day > today() ? today() : day } : {} });
}

async function loadDay(day: string | null) {
  if (!day) return;
  dayLoading.value = true;
  dayError.value = "";
  try {
    const [start, end] = dayRange(day);
    const [entries, runs] = await track(Promise.all([api.logsBetween(start, end), api.workoutsBetween(start, end)]));
    if (viewDay.value !== day) return; // ignore a slower, older answer
    dayEntries.value = entries;
    dayRuns.value = runs.filter((w) => w.routine_exercises.length);
  } catch (e) {
    dayError.value = (e as Error).message;
  } finally {
    dayLoading.value = false;
  }
}
watch(viewDay, loadDay, { immediate: true });

// A run deleted from the day: reload it (its entries may have gone too), Recent and its shortcut.
function runDeleted() {
  loadDay(viewDay.value);
  loadTodayRuns();
  refreshRecent();
}

// Something logged without signal just synced: it has left the queue, so fetch it back.
watch(
  () => outbox.version,
  () => {
    loadDay(viewDay.value);
    loadTodayRuns();
    refreshRecent();
  },
);

// The arrows here step one day at a time, empty days included (Grant, 2026-12-10); only the
// day summary's arrows skip to days with logs.
// The day summary button follows the day picked in the tabs, otherwise it's today's (Grant,
// 2026-12-28: one button, not one for today and one for the day shown). Greyed out until that day
// has something logged, counting entries still waiting to sync.
const summaryDay = computed(() => viewDay.value ?? today());
const summaryLabel = computed(() => {
  if (summaryDay.value === today()) return "Today's summary";
  const date = new Date(`${summaryDay.value}T12:00:00`);
  return `${date.toLocaleDateString(undefined, { month: "short", day: "numeric" })} summary`;
});
const canSummarize = computed(() => {
  const onDay = (at: string) => dayKey(at) === summaryDay.value;
  return (
    recent.value.some((r) => onDay(r.last.performed_at)) ||
    waitingFor(session.user?.id).some((i) => onDay(i.body.performed_at)) ||
    (viewDay.value !== null && !dayLoading.value && !dayError.value && dayEntries.value.length > 0)
  );
});

// One row per exercise, in the order first done.
const dayRows = computed(() => byExercise(dayEntries.value));

const creating = ref(false);
const saving = ref(false);
const formError = ref("");

function openCreate() {
  formError.value = "";
  creating.value = true;
}

async function create(fields: ExerciseFields) {
  formError.value = "";
  saving.value = true;
  try {
    const exercise = await api.createExercise(fields);
    creating.value = false;
    router.push(`/exercise/${exercise.id}`);
  } catch (e) {
    if (needsPro(e)) {
      creating.value = false;
      askPro("Unlimited custom exercises");
    } else formError.value = (e as Error).message;
  } finally {
    saving.value = false;
  }
}

const searching = computed(() => query.value.trim() !== "" || equipment.value !== null);
</script>

<template>
  <main>
    <header class="topbar">
      <img src="/favicon.svg" alt="" width="36" height="36" class="logo" />
      <h1>PumpMap</h1>
      <RouterLink to="/routines" class="btn btn-ghost icon-btn" aria-label="Routines">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
          <path d="M9 6h11M9 12h11M9 18h11" />
          <path d="M4 6h.01M4 12h.01M4 18h.01" stroke-width="3" />
        </svg>
      </RouterLink>
      <RouterLink to="/body" class="btn btn-ghost icon-btn" aria-label="Body stats">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="4" />
          <path d="M8 9.5a5 5 0 0 1 8 0" />
          <path d="M12 9.5l1.5-2" />
        </svg>
      </RouterLink>
      <RouterLink to="/settings" class="btn btn-ghost icon-btn" aria-label="Settings">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
        </svg>
      </RouterLink>
    </header>

    <PasskeyOffer />

    <ExerciseBrowser
      v-model:query="query"
      v-model:chip="equipment"
      :exercises="exercises"
      mode="link"
      list-key="home"
      input-id="search"
      label="Find an exercise"
      view-all="/exercises"
      :recent-first="dayFirst"
    >
      <nav class="summaries" aria-label="Summaries">
        <RouterLink to="/summary" class="btn">Weekly summary</RouterLink>
        <RouterLink v-if="canSummarize" :to="`/day/${summaryDay}`" class="btn">{{ summaryLabel }}</RouterLink>
        <button v-else type="button" class="btn" disabled>{{ summaryLabel }}</button>
      </nav>

      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <p v-else-if="loading" class="muted">Loading…</p>

      <template #create>
        <button type="button" class="btn btn-ghost section-link" @click="openCreate">
          + New custom exercise
        </button>
      </template>

      <template v-if="!searching && (recent.length || viewDay || unfinished.length)" #recent>
        <div class="section-head">
          <h2>Recent</h2>
          <RouterLink
            v-if="!viewDay && recent.length > recentRows.length"
            to="/recent"
            class="btn btn-ghost section-link"
            aria-label="View all recent exercises"
          >
            View all
          </RouterLink>
        </div>
        <div class="segmented tabs" role="group" aria-label="Show">
          <button type="button" :aria-pressed="!viewDay" @click="openDay(null)">This week</button>
          <button type="button" :aria-pressed="!!viewDay" @click="viewDay || openDay(today())">
            {{ viewDay && viewDay !== today() ? formatDay(viewDay) : "Today" }}
          </button>
        </div>

        <template v-if="viewDay">
          <DateField
            id="view-day"
            :model-value="viewDay"
            label="Day to show"
            hide-label
            @update:model-value="openDay"
          >
            <button
              type="button"
              class="btn icon-btn"
              aria-label="Previous day"
              @click="openDay(shiftDay(viewDay, -1))"
            >
              ‹
            </button>
            <button
              type="button"
              class="btn icon-btn"
              aria-label="Next day"
              :disabled="viewDay >= today()"
              @click="openDay(shiftDay(viewDay, 1))"
            >
              ›
            </button>
          </DateField>
          <p v-if="dayError" class="error" role="alert">{{ dayError }}</p>
          <p v-else-if="dayLoading && !dayEntries.length && !dayRuns.length" class="muted">Loading…</p>
          <!-- Following a routine: its exercises in order, with what's next. -->
          <div v-if="dayRuns.length" class="day-runs">
            <RoutineProgress v-for="w in dayRuns" :key="w.id" :run="w" :day="viewDay" @deleted="runDeleted" />
          </div>
          <template v-if="dayRows.length">
            <ul class="list day-list" :aria-label="`Logged on ${formatDay(viewDay)}`">
              <li v-for="g in dayRows" :key="g.exercise.id">
                <RouterLink :to="`/exercise/${g.exercise.id}`" class="list-row">
                  <span class="grow">
                    {{ g.exercise.name }}
                    <small>{{ g.entries.map(formatShort).join(", ") }}</small>
                  </span>
                  <span aria-hidden="true" class="muted">›</span>
                </RouterLink>
              </li>
            </ul>
          </template>
          <p v-if="!dayLoading && !dayError && !dayEntries.length && dayRuns.length" class="muted">
            Nothing logged yet. Start with the first exercise above.
          </p>
          <p v-else-if="!dayLoading && !dayError && !dayEntries.length" class="muted">
            Nothing logged on {{ formatDay(viewDay) }}.
          </p>
        </template>

        <template v-else>
          <RouterLink
            v-for="u in unfinished"
            :key="u.run.id"
            :to="`/?day=${today()}`"
            class="card continue"
            :aria-label="`Continue ${u.run.name}: ${u.done} of ${u.total} done, next ${u.next!.exercise.name}`"
          >
            <span class="grow">
              <small class="muted">Continue today's routine</small>
              <strong>{{ u.run.name }}</strong>
              <small class="muted">{{ u.done }} of {{ u.total }} · next {{ u.next!.exercise.name }}</small>
            </span>
            <span aria-hidden="true" class="muted">›</span>
          </RouterLink>
        </template>
        <p v-if="!viewDay && recent.length && !thisWeek.length" class="muted week-note">
          Nothing logged yet this week. Before that:
        </p>
        <ul v-if="!viewDay && recent.length" class="list" aria-label="Recent">
          <li v-for="r in recentRows" :key="r.exercise.id">
            <RouterLink :to="`/exercise/${r.exercise.id}`" class="list-row">
              <span class="grow">
                {{ r.exercise.name }}
                <small>{{ formatEntry(r.last) }} · {{ relativeDay(r.last.performed_at) }}</small>
              </span>
              <span aria-hidden="true" class="muted">›</span>
            </RouterLink>
          </li>
        </ul>
      </template>

      <template #empty>
        <div class="empty">
          <p class="muted">Nothing matches "{{ query }}". Try fewer words, or add it yourself.</p>
          <button type="button" class="btn btn-block" @click="openCreate">
            Add "{{ query.trim() }}" as a custom exercise
          </button>
        </div>
      </template>
    </ExerciseBrowser>

    <ExerciseFormDialog
      :open="creating"
      :initial-name="query"
      :busy="saving"
      :error="formError"
      @save="create"
      @cancel="creating = false"
    />
  </main>
</template>

<style scoped>
.summaries {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin-top: 8px;
}
.tabs {
  margin: 4px 0 12px;
}
.week-note {
  margin: 0 0 8px;
}
.day-list {
  margin-top: 12px;
}
.day-runs {
  margin-top: 12px;
}
.continue {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
  border-color: var(--accent);
  color: inherit;
  text-decoration: none;
}
.continue .grow {
  flex: 1;
  display: grid;
  gap: 2px;
}
.empty p {
  margin: 0 0 10px;
}
</style>
