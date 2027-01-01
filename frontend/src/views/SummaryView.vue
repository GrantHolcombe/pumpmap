<script setup lang="ts">
// Training summary: a week (its arrows skip weeks with nothing logged), or the recap of a month or
// a year. All Free (Grant, 2026-12-10 and 2026-12-31).
//
// What's shown lives in the URL (?week=2026-11-23, or ?view=month&day=2026-11-30), so going into
// a day or an exercise and back keeps it. Changing the view stays around the same dates.
import { computed } from "vue";
import { useRoute, useRouter } from "vue-router";
import BackButton from "../components/BackButton.vue";
import RecapPanel from "../components/RecapPanel.vue";
import WeekPanel from "../components/WeekPanel.vue";
import { shiftDay, today } from "../lib/lifting";
import { PERIOD_VIEWS, type PeriodView } from "../lib/periods";
import { weekStart } from "../lib/summary";

const route = useRoute();
const router = useRouter();

const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const notAfterToday = (day: string) => (day < today() ? day : today());

const view = computed<PeriodView>(() => {
  const v = route.query.view;
  return v === "month" || v === "year" ? v : "week";
});
/** A day in the period shown; for a past week, its last. */
const day = computed(() => {
  const { week, day } = route.query;
  if (view.value !== "week") return isDay(day) ? notAfterToday(day) : today();
  return isDay(week) ? notAfterToday(shiftDay(weekStart(week), 6)) : today();
});

function show(v: PeriodView, at: string) {
  const past = at < today();
  if (v === "week") {
    const week = weekStart(at);
    router.replace({ query: week < weekStart(today()) ? { week } : {} });
  } else {
    router.replace({ query: { view: v, ...(past ? { day: at } : {}) } });
  }
}
</script>

<template>
  <main>
    <header class="topbar">
      <BackButton />
      <h1>Training summary</h1>
    </header>

    <div class="segmented" role="group" aria-label="Period">
      <button v-for="v in PERIOD_VIEWS" :key="v.value" type="button" :aria-pressed="view === v.value" @click="show(v.value, day)">
        {{ v.label }}
      </button>
    </div>

    <WeekPanel v-if="view === 'week'" class="panel" />
    <RecapPanel v-else class="panel" :view="view" :day="day" @update:day="show(view, $event)" />
  </main>
</template>

<style scoped>
.panel {
  margin-top: 8px;
}
</style>
