<script setup lang="ts">
// Body stats (/body): weight, body fat % and height, a week, month or year at a time. Height
// hardly changes, so its tab charts BMI and always lists every height. Opt-in health data: until the person agrees, this screen is only the consent card
// (BodyStatsConsent.vue), and nothing is fetched or stored. See lib/body-stats.ts.
import { Chart as ChartJS, Filler, LinearScale, LineElement, PointElement, Tooltip } from "chart.js";
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { Line } from "vue-chartjs";
import BackButton from "../components/BackButton.vue";
import BodyStatDialog from "../components/BodyStatDialog.vue";
import BodyStatRow from "../components/BodyStatRow.vue";
import BodyStatsConsent from "../components/BodyStatsConsent.vue";
import BodyValueField from "../components/BodyValueField.vue";
import ConfirmDialog from "../components/ConfirmDialog.vue";
import DateField from "../components/DateField.vue";
import PeriodPicker from "../components/PeriodPicker.vue";
import { api } from "../lib/api";
import {
  bmiSeries,
  bodyStatsOn,
  changeOver,
  checkValue,
  formatBmi,
  formatChange,
  formatStat,
  inUnit,
  KINDS,
  needsNewConsent,
  ofKind,
  statSeries,
  unitFor,
  type BodyStat,
  type BodyStatKind,
} from "../lib/body-stats";
import { setBodyStats } from "../lib/body-weight";
import { atDay, formatDay, dayKey, today } from "../lib/lifting";
import { track } from "../lib/loading";
import {
  formatPeriod,
  groupByMonth,
  inPeriod,
  periodAxis,
  periodOf,
  plotPoints,
  type PeriodView,
} from "../lib/periods";
import { session } from "../lib/session";

ChartJS.register(LinearScale, PointElement, LineElement, Tooltip, Filler);

const on = computed(() => bodyStatsOn(session.user));
const again = computed(() => needsNewConsent(session.user));

const stats = ref<BodyStat[]>([]);
const loaded = ref(false);
// Other screens use the weigh-ins for bodyweight and assisted volume; keep them in step.
watch(stats, (list) => loaded.value && setBodyStats(list));
const error = ref("");
const toast = ref("");
let toastTimer: number | undefined;
function showToast(text: string) {
  toast.value = text;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toast.value = ""), 2000);
}

// Loads once body stats are on, including straight after agreeing on this screen.
watch(
  on,
  async (isOn) => {
    if (!isOn || loaded.value) return;
    try {
      stats.value = await track(api.bodyStats());
      loaded.value = true;
    } catch (e) {
      error.value = (e as Error).message;
    }
  },
  { immediate: true },
);

const kind = ref<BodyStatKind>("weight");
const unit = computed(() => unitFor(kind.value, session.user?.unit ?? "lb"));
const isHeight = computed(() => kind.value === "height");

// Today, kept right when the app is reopened on a later day.
const now = ref(today());
const refreshNow = () => {
  if (document.visibilityState !== "visible" || now.value === today()) return;
  if (shownDay.value === now.value) shownDay.value = today();
  now.value = today();
};
document.addEventListener("visibilitychange", refreshNow);
onBeforeUnmount(() => document.removeEventListener("visibilitychange", refreshNow));

// The period on screen, shared by all three tabs.
const view = ref<PeriodView>("month");
const shownDay = ref(now.value);
const period = computed(() => periodOf(view.value, shownDay.value));
const isCurrent = computed(() => inPeriod(period.value, now.value));
const periodName = computed(() => (isCurrent.value ? `This ${view.value}` : formatPeriod(period.value, now.value)));

/** Brings a day just saved into view, so the measurement doesn't seem to vanish. */
function showDay(d: string) {
  if (!isHeight.value && !inPeriod(period.value, d)) shownDay.value = d;
}

// What the tab charts: its own measurements, or BMI on the Height tab.
const all = computed(() => ofKind(stats.value, kind.value));
const latest = computed(() => all.value.at(-1));
const charted = computed(() =>
  isHeight.value ? bmiSeries(stats.value) : statSeries(stats.value, kind.value, unit.value),
);
const points = computed(() => plotPoints(charted.value, period.value));
const chartName = computed(() => (isHeight.value ? "BMI" : KINDS.find((k) => k.value === kind.value)!.label));
const format = (v: number) => (isHeight.value ? formatBmi(v) : formatStat(v, unit.value));

// The change counts every measurement in the period, like Entries; BMI has one a day.
const inView = computed(() => all.value.filter((s) => inPeriod(period.value, dayKey(s.measured_at))));
const change = computed(() => {
  const values = isHeight.value
    ? charted.value.filter((p) => inPeriod(period.value, p.day)).map((p) => p.value)
    : inView.value.map((s) => inUnit(s, unit.value));
  const diff = changeOver(values);
  return diff === null ? "–" : formatChange(diff, isHeight.value ? "" : unit.value);
});

const bmiNeeds = computed(() => {
  const has = (k: BodyStatKind) => stats.value.some((s) => s.kind === k);
  if (has("height")) return has("weight") ? "" : "Add your weight on the Weight tab to see your BMI.";
  return has("weight")
    ? "Add your height above to see your BMI."
    : "Add your height above, and your weight on the Weight tab, to see your BMI.";
});

// History, newest first: the period's measurements, or every height.
const rows = computed(() => [...(isHeight.value ? all.value : inView.value)].reverse());
// A year's are folded under their months, each with the average its chart point shows.
const months = computed(() =>
  isHeight.value || view.value !== "year"
    ? null
    : groupByMonth(rows.value, (s) => dayKey(s.measured_at)).map(({ month, items }) => ({
        month,
        items,
        average: points.value.find((p) => p.day.startsWith(month))?.value ?? 0,
      })),
);
const monthName = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { month: "long" });

/** "Mon, Dec 28", with the year when it isn't this one. */
function dayLabel(d: string) {
  const year = d.slice(0, 4);
  return year === now.value.slice(0, 4) ? formatDay(d) : `${formatDay(d)}, ${year}`;
}

// Adding a measurement: today by default, or a past day.
const value = ref(NaN);
const day = ref(today());
const saving = ref(false);
const formError = ref("");
watch(kind, () => {
  value.value = NaN;
  formError.value = "";
});

async function add() {
  formError.value = checkValue(kind.value, value.value, unit.value);
  if (formError.value) return;
  saving.value = true;
  try {
    const stat = await api.addBodyStat({
      kind: kind.value,
      value: Math.round(value.value * 100) / 100,
      unit: unit.value,
      ...(day.value === today() ? {} : { measured_at: atDay(day.value) }),
    });
    stats.value = [...stats.value, stat];
    value.value = NaN;
    showDay(dayKey(stat.measured_at));
    showToast("Saved");
  } catch (e) {
    formError.value = (e as Error).message;
  } finally {
    saving.value = false;
  }
}

const editing = ref<BodyStat | null>(null);
const editBusy = ref(false);
const editError = ref("");
function edit(stat: BodyStat) {
  editError.value = "";
  editing.value = stat;
}
async function saveEdit(body: { value: number; unit: BodyStat["unit"]; measured_at: string }) {
  const stat = editing.value!;
  editBusy.value = true;
  editError.value = "";
  try {
    const saved = await api.updateBodyStat(stat.id, body);
    stats.value = stats.value.map((s) => (s.id === saved.id ? saved : s));
    editing.value = null;
    showDay(dayKey(saved.measured_at));
    showToast("Saved");
  } catch (e) {
    editError.value = (e as Error).message;
  } finally {
    editBusy.value = false;
  }
}

const pendingDelete = ref<BodyStat | null>(null);
const deleting = ref(false);
async function confirmDelete() {
  const stat = pendingDelete.value!;
  deleting.value = true;
  error.value = "";
  try {
    await api.deleteBodyStat(stat.id);
    stats.value = stats.value.filter((s) => s.id !== stat.id);
    showToast("Deleted");
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    deleting.value = false;
    pendingDelete.value = null;
  }
}

function cssVar(name: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

const chartData = computed(() => {
  const accent = cssVar("--accent");
  return {
    datasets: [
      {
        data: points.value.map((p) => ({ x: p.x, y: p.value })),
        borderColor: accent,
        backgroundColor: `${accent}33`,
        pointBackgroundColor: accent,
        pointRadius: 4,
        pointHoverRadius: 6,
        borderWidth: 3,
        cubicInterpolationMode: "monotone" as const, // no bumps between unevenly spaced points
        fill: true,
      },
    ],
  };
});
const chartOptions = computed(() => {
  const muted = cssVar("--text-muted");
  const grid = cssVar("--border");
  const { last, ticks } = periodAxis(period.value);
  const shown = points.value;
  const yearly = view.value === "year";
  return {
    responsive: true,
    maintainAspectRatio: false,
    // Touch anywhere above or below a point for its detail, and slide sideways between points.
    interaction: { mode: "index" as const, intersect: false },
    plugins: {
      tooltip: {
        callbacks: {
          title: (items: { dataIndex: number }[]) => {
            const point = shown[items[0]?.dataIndex ?? -1];
            if (!point) return "";
            return yearly ? `${monthName(point.day)} average` : dayLabel(point.day);
          },
          label: (ctx: { parsed: { y: number | null } }) => format(ctx.parsed.y ?? 0),
        },
      },
    },
    scales: {
      // Placed by date, with a little room so the first and last points aren't cut off.
      x: {
        type: "linear" as const,
        min: -last * 0.03,
        max: last * 1.03,
        afterBuildTicks: (axis: { ticks: { value: number }[] }) => {
          axis.ticks = ticks.map((t) => ({ value: t.x }));
        },
        ticks: {
          color: muted,
          maxRotation: 0,
          autoSkip: false,
          callback: (v: string | number) => ticks.find((t) => t.x === Number(v))?.label ?? "",
        },
        grid: { display: false },
      },
      y: { ticks: { color: muted }, grid: { color: grid } },
    },
  };
});
</script>

<template>
  <main>
    <header class="topbar">
      <BackButton />
      <h1>Body stats</h1>
    </header>

    <BodyStatsConsent v-if="!on" :again="again" />

    <template v-else>
      <div class="segmented" role="group" aria-label="Measurement">
        <button v-for="k in KINDS" :key="k.value" type="button" :aria-pressed="kind === k.value" @click="kind = k.value">
          {{ k.label }}
        </button>
      </div>

      <form class="card add" @submit.prevent="add">
        <BodyValueField :key="`${kind}-${unit}`" id="body-value" v-model="value" :kind="kind" :unit="unit" />
        <DateField id="body-day" v-model="day" label="Day" />
        <p v-if="formError" class="error" role="alert">{{ formError }}</p>
        <button type="submit" class="btn btn-primary btn-block" :disabled="saving">
          {{ saving ? "Saving…" : day === today() ? "Save" : `Save for ${formatDay(day)}` }}
        </button>
        <button v-if="day !== today()" type="button" class="btn btn-ghost" @click="day = today()">Today</button>
      </form>

      <p v-if="error" class="error" role="alert">{{ error }}</p>

      <template v-if="loaded">
        <p v-if="isHeight && bmiNeeds" class="muted">{{ bmiNeeds }}</p>
        <p v-else-if="!charted.length" class="muted">Nothing yet. Add your first one above.</p>

        <template v-else>
          <PeriodPicker v-model:view="view" v-model:day="shownDay" :first="charted[0]!.day" :now="now" />
          <div class="stats">
            <div v-if="latest" class="card">
              <span class="muted">{{ isHeight ? "Height" : "Latest" }}</span>
              <strong>{{ formatStat(inUnit(latest, unit), unit) }}</strong>
              <small class="muted">{{ dayLabel(dayKey(latest.measured_at)) }}</small>
            </div>
            <div v-if="isHeight" class="card">
              <span class="muted">Latest BMI</span>
              <strong>{{ formatBmi(charted.at(-1)!.value) }}</strong>
              <small class="muted">{{ dayLabel(charted.at(-1)!.day) }}</small>
            </div>
            <div class="card">
              <span class="muted">{{ isHeight ? "BMI change" : "Change" }}</span>
              <strong>{{ change }}</strong>
              <small class="muted">{{ periodName }}</small>
            </div>
            <div v-if="!isHeight" class="card">
              <span class="muted">Entries</span>
              <strong>{{ inView.length }}</strong>
              <small class="muted">{{ periodName }}</small>
            </div>
          </div>
          <template v-if="points.length">
            <div class="card chart">
              <Line :data="chartData" :options="chartOptions" :aria-label="`${chartName} chart`" role="img" />
            </div>
            <p v-if="view === 'year'" class="muted small hint">Each point is a month's average.</p>
          </template>
          <p v-else class="muted">
            {{ isHeight ? "No weigh-ins" : "Nothing logged" }}
            {{ isCurrent ? `yet this ${view}` : `in ${view === "week" ? "the week of " : ""}${formatPeriod(period, now)}` }}.
          </p>
          <p v-if="isHeight" class="muted small hint">
            BMI is worked out from your weight and height. It can't tell muscle from fat, so it often reads high for
            people who lift.
          </p>
        </template>

        <h2 v-if="rows.length" class="section-title">{{ isHeight ? "All heights" : "History" }}</h2>
        <ul v-if="months?.length" class="list" aria-label="Months">
          <li v-for="m in months" :key="m.month">
            <details>
              <summary class="list-row month">
                <span class="grow">
                  {{ monthName(`${m.month}-01`) }} <span class="muted">({{ m.items.length }})</span>
                </span>
                <span class="muted">avg {{ format(m.average) }}</span>
                <span aria-hidden="true" class="muted caret">›</span>
              </summary>
              <ul class="sub">
                <BodyStatRow
                  v-for="s in m.items"
                  :key="s.id"
                  :value="formatStat(inUnit(s, unit), unit)"
                  :day="dayLabel(dayKey(s.measured_at))"
                  @edit="edit(s)"
                  @delete="pendingDelete = s"
                />
              </ul>
            </details>
          </li>
        </ul>
        <ul v-else-if="rows.length" class="list">
          <BodyStatRow
            v-for="s in rows"
            :key="s.id"
            :value="formatStat(inUnit(s, unit), unit)"
            :day="dayLabel(dayKey(s.measured_at))"
            @edit="edit(s)"
            @delete="pendingDelete = s"
          />
        </ul>
      </template>

      <p class="muted small footnote">
        Only you can see these. Turning body stats off in Settings deletes them.
        <a href="/help/body-stats/">How it works</a>
      </p>
    </template>

    <BodyStatDialog
      :stat="editing"
      :unit="unit"
      :busy="editBusy"
      :error="editError"
      @save="saveEdit"
      @close="editing = null"
    />
    <ConfirmDialog
      :open="pendingDelete !== null"
      title="Delete this measurement?"
      confirm-label="Delete"
      danger
      :busy="deleting"
      @confirm="confirmDelete"
      @cancel="pendingDelete = null"
    >
      <template v-if="pendingDelete">
        <strong>{{ formatStat(inUnit(pendingDelete, unit), unit) }}</strong>
        on {{ dayLabel(dayKey(pendingDelete.measured_at)) }}. This can't be undone.
      </template>
    </ConfirmDialog>
    <p v-if="toast" class="toast" role="status">{{ toast }}</p>
  </main>
</template>

<style scoped>
.segmented {
  margin-bottom: 12px;
}
.add {
  display: grid;
  gap: 12px;
  margin-bottom: 16px;
}
.add .error {
  margin: 0;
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
.chart {
  height: 260px;
  padding: 12px 8px;
  margin-bottom: 12px;
  /* Holding and sliding reads the chart; without this, iPhones start selecting text and magnify. */
  -webkit-user-select: none;
  user-select: none;
  -webkit-touch-callout: none;
}
.stats small {
  font-size: 0.75rem;
}
.hint {
  margin: 0 0 12px;
}
.month {
  cursor: pointer;
  list-style: none;
  font-weight: 600;
}
.month::-webkit-details-marker {
  display: none;
}
.month:focus-visible {
  outline: 3px solid var(--accent);
  outline-offset: -3px;
}
.month .muted {
  font-weight: 400;
}
.caret {
  transition: transform 0.15s;
}
details[open] > .month .caret {
  transform: rotate(90deg);
}
.sub {
  list-style: none;
  margin: 0;
  padding: 0;
  border-top: 1px solid var(--border);
  background: var(--surface-2);
}
@media (prefers-reduced-motion: reduce) {
  .caret {
    transition: none;
  }
}
.section-title {
  font-size: 1rem;
  margin: 16px 0 8px;
}
.small {
  font-size: 0.9rem;
}
.footnote {
  margin-top: 20px;
}
</style>
