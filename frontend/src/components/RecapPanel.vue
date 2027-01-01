<script setup lang="ts">
// The training summary's Month and Year tabs: a recap of the period against the one before.
// Totals, new records, most-used exercises and the muscles trained. The API adds it all up
// (lib/recap.ts). A period that isn't over says "so far" and compares with the same days of the one
// before (Grant, 2026-12-31).
import { computed, ref, watch } from "vue";
import { api } from "../lib/api";
import { convert, formatDuration, today, type PRKind } from "../lib/lifting";
import { track } from "../lib/loading";
import { formatPeriod, periodOf, type PeriodView } from "../lib/periods";
import { beforeLabel, recapGroups, recapRange, recordLabel, setWork, used, type Recap } from "../lib/recap";
import { session } from "../lib/session";
import { compact, signed } from "../lib/summary";
import MuscleGroupRows from "./MuscleGroupRows.vue";
import MuscleHeatCard from "./MuscleHeatCard.vue";
import PeriodPicker from "./PeriodPicker.vue";
import SummaryStats from "./SummaryStats.vue";

const props = defineProps<{ view: Exclude<PeriodView, "week"> }>();
const day = defineModel<string>("day", { required: true });

const unit = computed(() => session.user?.unit ?? "lb");
const now = today();
const period = computed(() => periodOf(props.view, day.value));
const range = computed(() => recapRange(period.value, now));
const key = computed(() => `${props.view} ${period.value.start}`);

const loaded = ref<{ key: string; recap: Recap } | null>(null);
const error = ref("");
const firstDay = ref<string | null>(null);
const allRecords = ref(false); // or just the first few
watch(
  key,
  async (k) => {
    error.value = "";
    allRecords.value = false;
    try {
      const recap = await track(api.recap(range.value));
      if (key.value !== k) return; // a slower, older answer
      loaded.value = { key: k, recap };
      firstDay.value = recap.first_day;
    } catch (e) {
      if (key.value === k) error.value = (e as Error).message;
    }
  },
  { immediate: true },
);
const recap = computed(() => (loaded.value?.key === key.value ? loaded.value.recap : null));

const current = computed(() => now <= period.value.end);
const name = computed(() => formatPeriod(period.value, now));
const thisPeriod = computed(() => `this ${props.view}`);
const before = computed(() => beforeLabel(range.value, props.view));
/** "in November 2026", or "from Nov 1 – 10". */
const inBefore = computed(() => `${range.value.soFar ? "from" : "in"} ${before.value}`);
const comparable = computed(() => !!recap.value?.before.days);

const stats = computed(() => {
  if (!recap.value) return [];
  const { total: t, before: b } = recap.value;
  const volume = (kg: number) => convert(kg, "kg", unit.value);
  const count = (label: string, field: "days" | "sets" | "exercises" | "records") => ({
    label,
    value: t[field].toLocaleString(),
    diff: signed(t[field] - b[field], (n) => n.toLocaleString()),
  });
  // Only cardio: its time, rather than no sets and no volume.
  const work =
    !t.sets && t.cardio_seconds
      ? [
          {
            label: "Cardio",
            value: formatDuration(t.cardio_seconds),
            diff: signed(t.cardio_seconds - b.cardio_seconds, formatDuration),
          },
          count("Exercises", "exercises"),
        ]
      : [
          count("Sets", "sets"),
          {
            label: "Volume",
            value: `${compact(volume(t.volume_kg))} ${unit.value}`,
            diff: signed(volume(t.volume_kg - b.volume_kg), compact),
          },
        ];
  return [count("Days trained", "days"), ...work, count("New records", "records")];
});

const TOP = 5;
const exercises = computed(() => (recap.value ? used(recap.value) : []));
const mostUsed = computed(() => exercises.value.slice(0, TOP));
const amount = (e: (typeof exercises.value)[number]) => {
  const { days, sets, cardio_seconds } = e.total;
  const work = sets ? `${sets} ${sets === 1 ? "set" : "sets"}` : cardio_seconds ? formatDuration(cardio_seconds) : "";
  return [`${days} ${days === 1 ? "day" : "days"}`, work].filter(Boolean).join(" · ");
};

// One row per exercise, with the best of each record it set.
const records = computed(() =>
  exercises.value
    .filter((e) => Object.keys(e.records).length)
    .map((e) => ({
      exercise: e.exercise,
      text: (Object.entries(e.records) as [PRKind, number][])
        .map(([kind, value]) => recordLabel(kind, value, e.exercise, unit.value))
        .join(" · "),
    })),
);
const shownRecords = computed(() => (allRecords.value ? records.value : records.value.slice(0, TOP)));
</script>

<template>
  <div>
    <PeriodPicker steps-only :view="view" v-model:day="day" :first="firstDay ?? day" :now="now" />

    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-else-if="!recap" class="muted">Loading…</p>

    <p v-else-if="!recap.total.days" class="muted">
      Nothing logged {{ current ? `yet ${thisPeriod}` : `in ${name}` }}.
      <template v-if="comparable">
        You trained {{ recap.before.days }} {{ recap.before.days === 1 ? "day" : "days" }} {{ inBefore }}.
      </template>
    </p>

    <template v-else>
      <p v-if="range.soFar || !comparable" class="muted scope">
        <template v-if="range.soFar">So far. </template>
        <template v-if="!comparable">Nothing logged {{ inBefore }} to compare with.</template>
        <template v-else>Compared with the same days: {{ before }}.</template>
      </p>
      <SummaryStats
        :label="view === 'month' ? 'Month totals' : 'Year totals'"
        :stats="stats"
        :vs-label="comparable ? `vs ${before}` : undefined"
      />

      <template v-if="records.length">
        <h2>New records</h2>
        <ul class="list" aria-label="New records">
          <li v-for="r in shownRecords" :key="r.exercise.id">
            <RouterLink :to="`/exercise/${r.exercise.id}`" class="list-row">
              <span class="grow">{{ r.exercise.name }}<small>{{ r.text }}</small></span>
              <span aria-hidden="true" class="muted">›</span>
            </RouterLink>
          </li>
        </ul>
        <button v-if="records.length > TOP" type="button" class="btn btn-block more" @click="allRecords = !allRecords">
          {{ allRecords ? "Show fewer" : `Show all ${records.length}` }}
        </button>
      </template>

      <h2>Most used</h2>
      <ol class="list" aria-label="Most used">
        <li v-for="e in mostUsed" :key="e.exercise.id">
          <RouterLink :to="`/exercise/${e.exercise.id}`" class="list-row">
            <span class="grow">{{ e.exercise.name }}<small>{{ amount(e) }}</small></span>
            <span aria-hidden="true" class="muted">›</span>
          </RouterLink>
        </li>
      </ol>

      <MuscleHeatCard :totals="setWork(recap)" :period="current ? thisPeriod : `in ${name}`" />

      <MuscleGroupRows
        :groups="recapGroups(recap, unit)"
        :unit="unit"
        :compare="comparable ? { now: current ? `This ${view}` : name, before, beforeText: inBefore } : undefined"
      />
    </template>
  </div>
</template>

<style scoped>
.scope {
  margin: 0;
  text-align: center;
  font-size: 0.9rem;
}
.more {
  margin-top: 8px;
}
</style>
