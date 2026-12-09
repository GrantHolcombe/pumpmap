<script setup lang="ts">
// Body stats (/body): weight, body fat % and height over time, charted like an exercise's
// progress. Opt-in health data: until the person agrees, this screen is only the consent card
// (BodyStatsConsent.vue), and nothing is fetched or stored. See lib/body-stats.ts.
import { CategoryScale, Chart as ChartJS, Filler, LinearScale, LineElement, PointElement, Tooltip } from "chart.js";
import { computed, ref, watch } from "vue";
import { Line } from "vue-chartjs";
import BackButton from "../components/BackButton.vue";
import BodyStatDialog from "../components/BodyStatDialog.vue";
import BodyStatsConsent from "../components/BodyStatsConsent.vue";
import BodyValueField from "../components/BodyValueField.vue";
import ConfirmDialog from "../components/ConfirmDialog.vue";
import DateField from "../components/DateField.vue";
import { api } from "../lib/api";
import {
  bodyStatsOn,
  checkValue,
  formatChange,
  formatStat,
  inUnit,
  KINDS,
  needsNewConsent,
  ofKind,
  statSeries,
  statSummary,
  unitFor,
  type BodyStat,
  type BodyStatKind,
} from "../lib/body-stats";
import { setBodyStats } from "../lib/body-weight";
import { atDay, formatDay, dayKey, today } from "../lib/lifting";
import { track } from "../lib/loading";
import { session } from "../lib/session";

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Filler);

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
const rows = computed(() => ofKind(stats.value, kind.value).reverse());
const summary = computed(() => statSummary(stats.value, kind.value, unit.value));
const series = computed(() => statSeries(stats.value, kind.value, unit.value));
// Height hardly changes, so it gets the latest value and the list, not a chart.
const charted = computed(() => kind.value !== "height" && series.value.length > 1);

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
const shortDay = (d: string) =>
  new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });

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
  const u = unit.value;
  return {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      tooltip: { callbacks: { label: (ctx: { parsed: { y: number | null } }) => formatStat(ctx.parsed.y ?? 0, u) } },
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

      <template v-if="summary">
        <div class="stats">
          <div class="card">
            <span class="muted">Latest</span>
            <strong>{{ formatStat(summary.latest, unit) }}</strong>
          </div>
          <div class="card">
            <span class="muted">Since first</span>
            <strong>{{ formatChange(summary.change, unit) }}</strong>
          </div>
          <div class="card">
            <span class="muted">Entries</span>
            <strong>{{ summary.count }}</strong>
          </div>
        </div>
        <div v-if="charted" class="card chart">
          <Line :data="chartData" :options="chartOptions" :aria-label="`${kind === 'weight' ? 'Weight' : 'Body fat'} chart`" role="img" />
        </div>

        <h2 class="section-title">History</h2>
        <ul class="list">
          <li v-for="s in rows" :key="s.id" class="list-row">
            <button
              type="button"
              class="grow edit"
              :aria-label="`Edit ${formatStat(inUnit(s, unit), unit)} from ${formatDay(dayKey(s.measured_at))}`"
              @click="edit(s)"
            >
              <span>{{ formatStat(inUnit(s, unit), unit) }}</span>
              <small>{{ formatDay(dayKey(s.measured_at)) }} · tap to edit</small>
            </button>
            <button
              type="button"
              class="btn btn-ghost icon-btn"
              :aria-label="`Delete ${formatStat(inUnit(s, unit), unit)} from ${formatDay(dayKey(s.measured_at))}`"
              @click="pendingDelete = s"
            >
              ×
            </button>
          </li>
        </ul>
      </template>
      <p v-else-if="loaded" class="muted">Nothing yet. Add your first one above.</p>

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
        on {{ formatDay(dayKey(pendingDelete.measured_at)) }}. This can't be undone.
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
  margin-bottom: 16px;
}
.section-title {
  font-size: 1rem;
  margin: 16px 0 8px;
}
.edit {
  all: unset;
  cursor: pointer;
  flex: 1;
  min-width: 0;
  min-height: 44px;
  display: flex;
  flex-direction: column;
  justify-content: center;
}
.edit:focus-visible {
  outline: 3px solid var(--accent);
  outline-offset: 2px;
  border-radius: 6px;
}
.small {
  font-size: 0.9rem;
}
.footnote {
  margin-top: 20px;
}
</style>
