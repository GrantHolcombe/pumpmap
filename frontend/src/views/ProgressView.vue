<script setup lang="ts">
import BackButton from "../components/BackButton.vue";
import {
  CategoryScale,
  Chart as ChartJS,
  Filler,
  LinearScale,
  LineElement,
  PointElement,
  Tooltip,
} from "chart.js";
import { computed, onMounted, ref } from "vue";
import { Line } from "vue-chartjs";
import { track } from "../lib/loading";
import { api, type Exercise } from "../lib/api";
import {
  CARDIO,
  CARDIO_METRICS,
  CARRY_METRICS,
  dailySeries,
  distanceUnit,
  formatDistance,
  formatDuration,
  formatWeight,
  HOLD_METRICS,
  measureOf,
  METRICS,
  type LogEntry,
  type Metric,
} from "../lib/lifting";
import { askPro, hasPro } from "../lib/pro";
import { session } from "../lib/session";
import { useWeighIns, withLoad } from "../lib/body-weight";

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Filler);

const props = defineProps<{ id: number }>();

const exercise = ref<Exercise>();
const logs = ref<LogEntry[]>([]);
const metric = ref<Metric>("top");
const error = ref("");
const unit = computed(() => session.user?.unit ?? "lb");

onMounted(async () => {
  try {
    [exercise.value, logs.value] = await track(Promise.all([api.exercise(props.id), api.logs(props.id)]));
    metric.value = metrics.value[0]!.value;
  } catch (e) {
    error.value = (e as Error).message;
  }
});

// Cardio charts minutes per day; holds their longest hold or weight; carries their weight or
// longest carry; lifts a weight metric.
const cardio = computed(() => exercise.value?.muscle_group === CARDIO);
const measure = computed(() => measureOf(exercise.value));
const metrics = computed(() =>
  cardio.value
    ? CARDIO_METRICS
    : measure.value === "time"
      ? HOLD_METRICS
      : measure.value === "distance"
        ? CARRY_METRICS
        : METRICS,
);
function format(value: number): string {
  if (metric.value === "minutes") return formatDuration(value * 60);
  if (metric.value === "hold") return formatDuration(value);
  if (metric.value === "distance") return formatDistance(value, unit.value);
  return formatWeight(value, unit.value);
}
// The hint's "in lb" (or yd for a carry's distance); times need none.
const hintUnit = computed(() =>
  metric.value === "minutes" || metric.value === "hold"
    ? ""
    : `, in ${metric.value === "distance" ? distanceUnit(unit.value) : unit.value}`,
);

// Bodyweight and assisted exercises chart the load moved, using each day's weigh-in.
const weighIns = useWeighIns();
const series = computed(() =>
  dailySeries(withLoad(logs.value, () => exercise.value, weighIns.value), metric.value, unit.value),
);
const best = computed(() => Math.max(0, ...series.value.map((p) => p.value)));
const change = computed(() => {
  const s = series.value;
  return s.length > 1 ? s.at(-1)!.value - s[0]!.value : 0;
});
// Top weight (and cardio time) is free; the other metrics are Pro.
const pro = computed(() => hasPro(session.user));
const isProMetric = (m: Metric) => m === "e1rm" || m === "volume";
function chooseMetric(m: Metric) {
  if (isProMetric(m) && !pro.value) askPro("Est. 1RM and volume charts");
  else metric.value = m;
}
const metricInfo = computed(() => metrics.value.find((m) => m.value === metric.value) ?? metrics.value[0]!);

function shortDay(day: string) {
  return new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function cssVar(name: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

const chartData = computed(() => {
  const accent = cssVar("--accent");
  return {
    labels: series.value.map((p) => shortDay(p.day)),
    datasets: [
      {
        data: series.value.map((p) => p.value),
        borderColor: accent,
        backgroundColor: `${accent}33`,
        pointBackgroundColor: accent,
        pointRadius: 4,
        pointHoverRadius: 6,
        borderWidth: 3,
        tension: 0.25,
        fill: true,
      },
    ],
  };
});

const chartOptions = computed(() => {
  const muted = cssVar("--text-muted");
  const grid = cssVar("--border");
  return {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      tooltip: {
        callbacks: { label: (ctx: { parsed: { y: number | null } }) => format(ctx.parsed.y ?? 0) },
      },
    },
    scales: {
      x: { ticks: { color: muted, maxRotation: 0, autoSkipPadding: 12 }, grid: { display: false } },
      y: { ticks: { color: muted }, grid: { color: grid } },
    },
  };
});
</script>

<template>
  <main>
    <header class="topbar">
      <BackButton label="Back to logging" />
      <h1>{{ exercise?.name ?? "…" }}</h1>
    </header>

    <div v-if="metrics.length > 1" class="segmented" role="group" aria-label="Chart metric">
      <button v-for="m in metrics" :key="m.value" :aria-pressed="metric === m.value" @click="chooseMetric(m.value)">
        {{ m.label }}<span v-if="!pro && isProMetric(m.value)" class="pro-mark"> · Pro</span>
      </button>
    </div>
    <p class="muted hint">{{ metricInfo.hint }}{{ hintUnit }}.</p>

    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-else-if="!series.length" class="muted">Log this exercise to start a chart.</p>
    <template v-else>
      <div class="stats">
        <div class="card">
          <span class="muted">Best</span>
          <strong>{{ format(best) }}</strong>
        </div>
        <div class="card">
          <span class="muted">Since first log</span>
          <strong :class="{ up: change > 0 }">{{ change > 0 ? "+" : change < 0 ? "−" : "" }}{{ format(Math.abs(change)) }}</strong>
        </div>
        <div class="card">
          <span class="muted">Sessions</span>
          <strong>{{ series.length }}</strong>
        </div>
      </div>
      <div class="card chart">
        <Line :data="chartData" :options="chartOptions" aria-label="Progress chart" role="img" />
      </div>
    </template>
  </main>
</template>

<style scoped>
.pro-mark {
  font-size: 0.75rem;
  font-weight: 500;
  opacity: 0.8;
}
.hint {
  font-size: 0.9rem;
  margin: 8px 0 16px;
}
.stats {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  margin-bottom: 12px;
}
.stats .card {
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.stats span {
  font-size: 0.8rem;
}
.stats strong {
  font-size: 1.05rem;
  overflow-wrap: anywhere;
}
.up {
  color: var(--success);
}
.chart {
  height: 320px;
  padding: 12px 8px;
}
</style>
