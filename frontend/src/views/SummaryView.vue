<script setup lang="ts">
import BackButton from "../components/BackButton.vue";
// Weekly training summary: days, sets and volume for a week, and sets per muscle group,
// each against the week before, and the days trained, each opening its day summary. Free
// (Grant, 2026-12-10: the summaries and the body map are the app's namesake).
import { computed, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import MuscleGroupRows from "../components/MuscleGroupRows.vue";
import MuscleHeatCard from "../components/MuscleHeatCard.vue";
import SummaryStats from "../components/SummaryStats.vue";
import { track } from "../lib/loading";
import { api } from "../lib/api";
import { dayKey, dayRange, formatDay, shiftDay, today } from "../lib/lifting";
import { session } from "../lib/session";
import { hasPro } from "../lib/pro";
import { useExperiment } from "../lib/experiments";
import { useWeekNeighbors } from "../lib/day-nav";
import { useWeighIns, withLoad } from "../lib/body-weight";
import {
  acuteWindow,
  compact,
  formatWeek,
  groupTrends,
  signed,
  summarizeWeek,
  TREND_HISTORY_DAYS,
  trainedDays,
  weekStart,
  type GroupTrends,
  type SummaryEntry,
  type WeekSummary,
} from "../lib/summary";

const route = useRoute();
const router = useRouter();
const unit = computed(() => session.user?.unit ?? "lb");

// The week lives in the URL (?week=2026-11-23), so going into an exercise and back keeps it.
const thisWeek = computed(() => weekStart(today()));
const week = computed(() => {
  const w = route.query.week;
  return typeof w === "string" && /^\d{4}-\d{2}-\d{2}$/.test(w) && w <= thisWeek.value
    ? weekStart(w)
    : thisWeek.value;
});
const isThisWeek = computed(() => week.value === thisWeek.value);

function openWeek(start: string) {
  router.replace({ query: start >= thisWeek.value ? {} : { week: start } });
}
// The arrows skip weeks with nothing logged, like the day summary's (lib/day-nav.ts).
const neighbors = useWeekNeighbors(week);


const entries = ref<SummaryEntry[]>([]);
const loadedWeek = ref("");
const loading = ref(false);
const error = ref("");

// One request covers the week and the one before it, for the comparisons.
watch(
  week,
  async (start) => {
    loading.value = true;
    error.value = "";
    try {
      const [from] = dayRange(shiftDay(start, -7));
      const [, to] = dayRange(shiftDay(start, 6));
      const rows = await track(api.logsBetween(from, to));
      if (week.value === start) {
        entries.value = rows;
        loadedWeek.value = start;
      }
    } catch (e) {
      error.value = (e as Error).message;
    } finally {
      loading.value = false;
    }
  },
  { immediate: true },
);

// The body map's entries: this week, or for beta testers on "rolling", the last 7 days (the
// request reaches back far enough: it starts the Monday before this week's).
const acuteVariant = useExperiment("acute-window");
const acute = computed(() => acuteWindow(week.value, today(), acuteVariant.value));
const acuteEntries = computed(() => {
  const { from, to } = acute.value;
  return entries.value.filter((e) => {
    const day = dayKey(e.performed_at);
    return day >= from && day < to;
  });
});
// Trends (Pro): needs weeks of earlier logs, so it has its own request, and the summary doesn't wait
// for it. If it fails (offline), the card just shows no trend.
const trends = ref<{ asOf: string; value: GroupTrends } | null>(null);
const pro = computed(() => hasPro(session.user));
watch(
  [() => acute.value.asOf, pro],
  async ([asOf, isPro]) => {
    trends.value = null;
    if (!isPro) return;
    try {
      const rows = await api.logsBetween(dayRange(shiftDay(asOf, 1 - TREND_HISTORY_DAYS))[0], dayRange(asOf)[1]);
      if (acute.value.asOf === asOf) trends.value = { asOf, value: groupTrends(rows, asOf) };
    } catch {
      // No trend.
    }
  },
  { immediate: true },
);
const trend = computed(() => (pro.value ? (trends.value?.value ?? null) : "locked"));
// Volume counts body weight on bodyweight and assisted exercises (lib/body-weight.ts).
const weighIns = useWeighIns();
const summary = computed<WeekSummary | null>(() =>
  loadedWeek.value === week.value
    ? summarizeWeek(withLoad(entries.value, (e) => e.exercise, weighIns.value), week.value, unit.value)
    : null,
);

const stats = computed(() => {
  const s = summary.value;
  if (!s) return [];
  const vol = (n: number) => `${compact(n)} ${unit.value}`;
  return [
    { label: "Days trained", value: String(s.total.days), diff: signed(s.total.days - s.previous.days) },
    { label: "Sets", value: String(s.total.sets), diff: signed(s.total.sets - s.previous.sets) },
    { label: "Volume", value: vol(s.total.volume), diff: signed(s.total.volume - s.previous.volume, compact) },
    {
      label: "Exercises",
      value: String(s.total.exercises.length),
      diff: signed(s.total.exercises.length - s.previous.exercises.length),
    },
  ];
});
const days = computed(() => (summary.value ? trainedDays(entries.value, week.value, unit.value) : []));
const vsLabel = computed(() => (isThisWeek.value ? "vs last week" : "vs week before"));
</script>

<template>
  <main>
    <header class="topbar">
      <BackButton />
      <h1>Training summary</h1>
    </header>

    <div class="week-nav">
      <button
        type="button"
        class="btn icon-btn"
        aria-label="Previous week with logs"
        :disabled="!neighbors?.previous"
        @click="neighbors?.previous && openWeek(neighbors.previous)"
      >
        ‹
      </button>
      <div class="week-label">
        <strong>{{ isThisWeek ? "This week" : formatWeek(week) }}</strong>
        <small class="muted">{{ isThisWeek ? formatWeek(week) : "Mon – Sun" }}</small>
      </div>
      <button
        type="button"
        class="btn icon-btn"
        aria-label="Next week with logs"
        :disabled="!neighbors?.next"
        @click="neighbors?.next && openWeek(neighbors.next)"
      >
        ›
      </button>
    </div>

    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-else-if="!summary" class="muted">Loading…</p>

    <template v-else>
      <SummaryStats label="Week totals" :stats="stats" :vs-label="vsLabel" />

      <!-- This week's entries (or the last 7 days, a Beta choice), weighted toward the most
           recent days as of today (this week) or Sunday (a past week). -->
      <MuscleHeatCard
        :entries="acuteEntries"
        :as-of="acute.asOf"
        :rolling="acute.from !== week"
        :trend="trend"
      />

      <p v-if="!summary.total.sets" class="muted">
        Nothing logged {{ isThisWeek ? "yet this week" : `the week of ${formatWeek(week)}` }}.
      </p>

      <template v-if="days.length">
        <h2>Days</h2>
        <ul class="list">
          <li v-for="d in days" :key="d.day">
            <RouterLink :to="`/day/${d.day}`" class="list-row">
              <span class="grow">
                {{ d.day === today() ? "Today" : formatDay(d.day) }}
                <small><template v-if="d.sets">{{ d.sets }} {{ d.sets === 1 ? "set" : "sets" }} · </template>{{ d.exercises.join(", ") }}</small>
              </span>
              <span aria-hidden="true" class="muted">›</span>
            </RouterLink>
          </li>
        </ul>
      </template>

      <MuscleGroupRows
        :groups="summary.groups"
        :unit="unit"
        :compare="{
          now: isThisWeek ? 'This week' : formatWeek(week),
          before: isThisWeek ? 'Last week' : 'Week before',
          beforeText: isThisWeek ? 'last week' : 'the week before',
        }"
      />
    </template>
  </main>
</template>

<style scoped>
.week-nav {
  display: grid;
  grid-template-columns: var(--tap) 1fr var(--tap);
  align-items: center;
  gap: 8px;
}
.week-nav .btn {
  padding: 0;
}
.week-label {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
}
.week-label small {
  font-size: 0.85rem;
}
</style>
