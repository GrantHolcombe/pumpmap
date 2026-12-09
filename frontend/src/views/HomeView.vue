<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import DateField from "../components/DateField.vue";
import ExerciseFormDialog from "../components/ExerciseFormDialog.vue";
import GroupWorkoutDialog from "../components/GroupWorkoutDialog.vue";
import PasskeyOffer from "../components/PasskeyOffer.vue";
import { track } from "../lib/loading";
import { api, type Exercise, type ExerciseFields, type RecentExercise, type Workout } from "../lib/api";
import { askPro, hasPro, needsPro } from "../lib/pro";
import { session } from "../lib/session";
import { byExercise, splitDay } from "../lib/workout";
import {
  dayRange,
  formatDay,
  formatEntry,
  formatShort,
  matches,
  relativeDay,
  shiftDay,
  today,
  type LogEntry,
} from "../lib/lifting";

const router = useRouter();
const route = useRoute();
const pro = computed(() => hasPro(session.user));
// The filter chip that shows only your own exercises (not an equipment type).
const CUSTOM = "Custom";

const exercises = ref<Exercise[]>([]);
const recent = ref<RecentExercise[]>([]);
const query = ref("");
const equipment = ref<string | null>(null);
const error = ref("");
const loading = ref(true);

onMounted(async () => {
  try {
    [exercises.value, recent.value] = await track(Promise.all([api.exercises(), api.recent()]));
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    loading.value = false;
  }
});

const equipmentTypes = computed(() => {
  const types = [...new Set(exercises.value.map((e) => e.equipment))].sort();
  return exercises.value.some((e) => e.custom) ? [CUSTOM, ...types] : types;
});

const results = computed(() =>
  exercises.value.filter((e) => {
    const filter = equipment.value;
    const passes = !filter || (filter === CUSTOM ? e.custom : e.equipment === filter);
    return passes && matches(query.value, e);
  }),
);

// Day view: the Recent area can show everything logged on one day instead. The day lives in the
// URL (?day=2026-11-20), so going into an exercise and back returns to the same day.
const viewDay = computed(() => {
  const day = route.query.day;
  return typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day) && day <= today() ? day : null;
});
const dayEntries = ref<(LogEntry & { exercise: Exercise })[]>([]);
// The day's workouts (names come from the workouts themselves).
const dayWorkouts = ref<Workout[]>([]);
const dayLoading = ref(false);
const dayError = ref("");

function openDay(day: string | null) {
  router.replace({ query: day ? { day: day > today() ? today() : day } : {} });
}

watch(
  viewDay,
  async (day) => {
    if (!day) return;
    dayLoading.value = true;
    dayError.value = "";
    try {
      const [start, end] = dayRange(day);
      const [entries, workouts] = await track(
        api.logsBetween(start, end).then(async (rows) => {
          const ids = splitDay(rows).workouts.map((w) => w.id);
          return [rows, await Promise.all(ids.map((id) => api.workout(id)))] as const;
        }),
      );
      if (viewDay.value === day) {
        // ignore a slower, older answer
        dayEntries.value = entries;
        dayWorkouts.value = workouts;
      }
    } catch (e) {
      dayError.value = (e as Error).message;
    } finally {
      dayLoading.value = false;
    }
  },
  { immediate: true },
);

// The day in boxes: one per workout (rows only share a box when they're in the same workout),
// then one for entries not in a workout. Every row opens its exercise; a box's heading opens that
// workout's summary, so a row does the same thing grouped or not.
const looseEntries = computed(() => splitDay(dayEntries.value).loose);
const workoutBoxes = computed(() => {
  const names = new Map(dayWorkouts.value.map((w) => [w.id, w.name]));
  return splitDay(dayEntries.value).workouts.map(({ id, entries }) => ({
    id,
    name: names.get(id) ?? "Workout",
    rows: byExercise(entries),
  }));
});

const dayGroups = computed(() => {
  const groups = new Map<number, { exercise: Exercise; entries: LogEntry[] }>();
  for (const entry of looseEntries.value) {
    const group = groups.get(entry.exercise.id) ?? { exercise: entry.exercise, entries: [] };
    group.entries.push(entry);
    groups.set(entry.exercise.id, group);
  }
  return [...groups.values()];
});

// Group some of the day's ungrouped exercises into a workout.
const grouping = ref(false);
const groupBusy = ref(false);
const groupError = ref("");
async function groupWorkout(name: string, entryIds: number[]) {
  groupBusy.value = true;
  groupError.value = "";
  try {
    const workout = await api.createWorkout({ name, entry_ids: entryIds });
    grouping.value = false;
    router.push(`/workout/${workout.id}`);
  } catch (e) {
    groupError.value = (e as Error).message;
  } finally {
    groupBusy.value = false;
  }
}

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

function toggleEquipment(type: string) {
  equipment.value = equipment.value === type ? null : type;
}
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

    <label class="label" for="search">Find an exercise</label>
    <input
      id="search"
      v-model="query"
      class="input"
      type="search"
      placeholder="Bench, squat, cable, legs…"
      autocomplete="off"
      enterkeyhint="search"
    />
    <div class="chips" role="group" aria-label="Filter by equipment" style="margin-top: 10px">
      <button
        v-for="type in equipmentTypes"
        :key="type"
        class="chip"
        :aria-pressed="equipment === type"
        @click="toggleEquipment(type)"
      >
        {{ type }}
      </button>
    </div>
    <button type="button" class="btn btn-ghost add" @click="openCreate">
      + New custom exercise
    </button>

    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-else-if="loading" class="muted">Loading…</p>

    <template v-else-if="!searching && (recent.length || viewDay)">
      <div class="section-head">
        <h2>{{ viewDay ? formatDay(viewDay) : "Recent" }}</h2>
        <span v-if="!viewDay" class="links">
          <RouterLink v-if="pro" to="/summary" class="btn btn-ghost link">This week</RouterLink>
          <button v-else type="button" class="btn btn-ghost link" @click="askPro('The weekly training summary')">
            This week
          </button>
          <button type="button" class="btn btn-ghost link" @click="openDay(today())">View a day</button>
        </span>
        <span v-else class="links">
          <button type="button" class="btn btn-ghost link" @click="openDay(null)">Back to recent</button>
        </span>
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
        <p v-else-if="dayLoading && !dayEntries.length" class="muted">Loading…</p>
        <section v-for="w in workoutBoxes" :key="w.id" class="day-box" :aria-label="`Workout: ${w.name}`">
          <h3 class="box-title">
            <RouterLink :to="`/workout/${w.id}`" class="box-link">
              <span class="tag">Workout</span>{{ w.name }}<span class="chev" aria-hidden="true">›</span>
            </RouterLink>
          </h3>
          <ul class="list">
            <li v-for="row in w.rows" :key="row.exercise.id">
              <RouterLink :to="`/exercise/${row.exercise.id}`" class="list-row">
                <span class="grow">
                  {{ row.exercise.name }}
                  <small>{{ row.entries.map(formatShort).join(", ") }}</small>
                </span>
                <span aria-hidden="true" class="muted">›</span>
              </RouterLink>
            </li>
          </ul>
        </section>
        <h3 v-if="workoutBoxes.length && dayGroups.length" class="box-title">Not in a workout</h3>
        <ul v-if="dayGroups.length" class="list day-list" aria-label="Not in a workout">
          <li v-for="g in dayGroups" :key="g.exercise.id">
            <RouterLink :to="`/exercise/${g.exercise.id}`" class="list-row">
              <span class="grow">
                {{ g.exercise.name }}
                <small>{{ g.entries.map(formatShort).join(", ") }}</small>
              </span>
              <span aria-hidden="true" class="muted">›</span>
            </RouterLink>
          </li>
        </ul>
        <button
          v-if="dayGroups.length"
          type="button"
          class="btn btn-ghost add"
          @click="(groupError = ''), (grouping = true)"
        >
          + Group into a workout
        </button>
        <p v-if="!dayLoading && !dayError && !dayEntries.length" class="muted">
          Nothing logged on {{ formatDay(viewDay) }}.
        </p>
      </template>

      <ul v-else class="list">
        <li v-for="r in recent" :key="r.exercise.id">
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

    <template v-if="!loading && !error">
      <h2>{{ searching ? `${results.length} ${results.length === 1 ? "match" : "matches"}` : "All exercises" }}</h2>
      <ul v-if="results.length" class="list">
        <li v-for="e in results" :key="e.id">
          <RouterLink :to="`/exercise/${e.id}`" class="list-row">
            <span class="grow">
              {{ e.name }}
              <small><span v-if="e.custom" class="tag">Custom</span>{{ e.equipment }} · {{ e.muscle_group }}</small>
            </span>
            <span aria-hidden="true" class="muted">›</span>
          </RouterLink>
        </li>
      </ul>
      <div v-else class="empty">
        <p class="muted">Nothing matches "{{ query }}". Try fewer words, or add it yourself.</p>
        <button v-if="query.trim()" type="button" class="btn btn-block" @click="openCreate">
          Add "{{ query.trim() }}" as a custom exercise
        </button>
      </div>
    </template>

    <GroupWorkoutDialog
      :open="grouping"
      :entries="looseEntries"
      :busy="groupBusy"
      :error="groupError"
      @save="groupWorkout"
      @cancel="grouping = false"
    />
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
.section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}
.section-head h2 {
  margin-bottom: 8px;
}
.link {
  min-height: 44px;
  padding: 0 4px;
  color: var(--accent);
  font-size: 0.95rem;
}
.links {
  display: flex;
  gap: 8px;
}
.day-box {
  margin-top: 12px;
}
.box-link {
  display: inline-flex;
  align-items: center;
  min-height: 36px;
  color: var(--accent);
  text-decoration: none;
}
.chev {
  margin-left: 6px;
}
.box-title {
  font-size: 0.9rem;
  color: var(--text-muted);
  margin: 12px 0 6px;
  font-weight: 600;
}
.day-list {
  margin-top: 12px;
}
.add {
  margin-top: 4px;
  padding: 0 4px;
  min-height: 44px;
  color: var(--accent);
}
.empty p {
  margin: 0 0 10px;
}
</style>
