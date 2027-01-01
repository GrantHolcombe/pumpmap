<script setup lang="ts">
// "Acute load": the body outline shaded by how much each muscle group did, with the same
// numbers as a list for anyone who can't rely on the colors. Free (Grant, 2026-12-10: the app
// is named after it).
//
// The page picks the entries: a day summary passes that day's, the week summary the last 7 days
// (or, for a past week, that week's; lib/summary.ts acuteWindow). The map shades each muscle
// region by its sets relative to the most-trained region (lib/summary.ts regionHeat); a set counts
// fully toward its exercise's primary muscles and half toward its secondary ones (lib/muscles.ts).
// The list keeps the six groups (lib/summary.ts muscleLoad), each naming its trained muscles. The week also passes `asOf`
// (today, or a past week's Sunday) so recent sets count more (an exponential decay, x0.75 per day
// before; lib/summary.ts freshness); the list still shows plain set counts and the last day
// trained. The week can pass `trend` too: each group's last 7 days against its own usual (Pro;
// lib/summary.ts groupTrends), in words, or "locked" on Free. `rolling`: the entries are the last
// 7 days up to today (the current week), rather than a past week.
//
// A monthly or yearly recap passes `totals` instead of entries: each exercise's sets for the whole
// period, named by `period` ("this month"). Nothing is weighted by day, so it isn't called load.
import { computed, ref } from "vue";
import BodyMap from "./BodyMap.vue";
import { today } from "../lib/lifting";
import { session } from "../lib/session";
import { askPro } from "../lib/pro";
import { heatOf, loadLabel, loadOf, muscleLoad, regionHeat, setCount, type SetWork, TREND_LABELS, trendOf, type GroupTrends, type SummaryEntry, type Trend } from "../lib/summary";

// Show or hide the body map (the list always shows); remembered on this device.
const SHOW_KEY = "pumpmap.heatmap";
function readShown() {
  try {
    return localStorage.getItem(SHOW_KEY) !== "hidden";
  } catch {
    return true;
  }
}
const shown = ref(readShown());
function toggle() {
  shown.value = !shown.value;
  try {
    localStorage.setItem(SHOW_KEY, shown.value ? "shown" : "hidden");
  } catch {
    // Storage blocked: it just won't be remembered.
  }
}

const props = defineProps<{
  entries?: SummaryEntry[];
  asOf?: string;
  rolling?: boolean;
  trend?: GroupTrends | "locked" | null;
  totals?: SetWork[];
  period?: string;
}>();

const ARROWS: Record<Trend, string> = { "well-below": "↓↓", below: "↓", about: "=", above: "↑", "well-above": "↑↑" };
const trends = computed(() => (props.trend && props.trend !== "locked" ? props.trend : null));
function trendFor(group: keyof GroupTrends["ratios"]): Trend | null {
  const ratio = trends.value?.ratios[group];
  return ratio === undefined ? null : trendOf(ratio);
}

const load = computed(() => (props.totals ? loadOf(props.totals) : muscleLoad(props.entries ?? [], props.asOf)));
/** "today" or "last Tue", for "6 sets · last Tue". */
function lastLabel(day: string | null) {
  if (!day) return "";
  if (day === today()) return "today";
  return `last ${new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: "short" })}`;
}
const shading = computed(() => (props.totals ? heatOf(props.totals) : regionHeat(props.entries ?? [], props.asOf)));
/** ["Quads 6", "Glutes 2.5"], for groups drawn as more than one region; full body alone shades
 *  them all the same, so it says nothing. */
function musclesOf(h: (typeof load.value)[number]) {
  if (h.viaFullBody || ["Chest", "Shoulders", "Core"].includes(h.group)) return [];
  return h.muscles.map((m) => `${m.label} ${setCount(m.sets)}`);
}
// Most sets first; untrained groups keep body order at the end.
const rows = computed(() => [...load.value].sort((a, b) => b.sets - a.sets));
</script>

<template>
  <section v-if="(totals ?? entries)?.length" class="card heat" aria-labelledby="heat-title">
    <div class="head">
      <h2 id="heat-title">{{ totals ? "Muscles trained" : "Acute load" }}</h2>
      <button
        type="button"
        class="toggle"
        :aria-pressed="shown"
        :aria-label="shown ? 'Hide body map' : 'Show body map'"
        :title="shown ? 'Hide body map' : 'Show body map'"
        @click="toggle"
      >
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <circle cx="12" cy="4.5" r="2.5" />
          <path d="M7 8.5h10a1.5 1.5 0 0 1 1.5 1.7l-.8 5a1 1 0 0 1-1 .8H16l-.6 5.5a1.2 1.2 0 0 1-1.2 1H9.8a1.2 1.2 0 0 1-1.2-1L8 16h-.7a1 1 0 0 1-1-.8l-.8-5A1.5 1.5 0 0 1 7 8.5Z" />
        </svg>
      </button>
    </div>
    <div class="layout" :class="{ 'no-map': !shown }">
      <BodyMap v-if="shown" :heat="shading" :shape="session.user?.body_shape ?? 'shoulders'" />
      <ul class="groups">
        <li v-for="h in rows" :key="h.group" :class="{ idle: h.intensity === 0 }">
          <span class="swatch" :style="{ '--o': h.intensity ? 0.25 + 0.75 * h.intensity : 0 }" aria-hidden="true" />
          <span class="name">{{ h.group }}</span>
          <small>
            {{ loadLabel(h.sets) }}{{ h.viaFullBody ? " (full body)" : ""
            }}<template v-if="asOf && h.lastDay"> · {{ lastLabel(h.lastDay) }}</template>
          </small>
          <!-- Each muscle stays on one line: "Lower back 4.5", never "Lower / back 4.5". -->
          <small v-if="musclesOf(h).length" class="muscles">
            <template v-for="(m, i) in musclesOf(h)" :key="m">{{ i ? " · " : "" }}<span>{{ m }}</span></template>
          </small>
          <small v-if="trendFor(h.group)" class="trend">
            <span aria-hidden="true">{{ ARROWS[trendFor(h.group)!] }}</span> {{ TREND_LABELS[trendFor(h.group)!] }}
          </small>
        </li>
      </ul>
    </div>
    <!-- One line here; the knowledge base (pages/help/acute-load.html) explains the rest. -->
    <p class="note">
      {{
        totals
          ? `Shaded by sets ${period}.`
          : rolling
          ? "Shaded by sets over the last 7 days, weighted toward the most recent."
          : asOf
            ? "Shaded by sets, weighted toward the last few days."
            : "Shaded by sets on this day."
      }}
      <a :href="asOf ? '/help/acute-load/#freshness' : '/help/acute-load/'">How it works</a>
    </p>
    <button v-if="trend === 'locked'" type="button" class="trend-pro" @click="askPro('Muscle group trends')">
      Trend vs your usual · Pro
    </button>
    <p v-else-if="trends" class="note">
      {{
        trends.ready
          ? "Trend: 7 days of sets against your usual 4 weeks."
          : "Trend: building your baseline, about 4 weeks of logs."
      }}
      <a href="/help/acute-load/#trend">About trends</a>
    </p>
  </section>
</template>

<style scoped>
.heat {
  margin-top: 16px;
  padding: 12px 14px;
}
.note {
  margin: 10px 0 0;
  font-size: 0.8rem;
  color: var(--text-muted);
}
.note a {
  color: var(--accent);
  white-space: nowrap;
}
.trend-pro {
  all: unset;
  cursor: pointer;
  display: flex;
  align-items: center;
  min-height: 44px;
  margin-bottom: -8px;
  font-size: 0.8rem;
  color: var(--accent);
}
.trend-pro:focus-visible {
  outline: 3px solid var(--accent);
  border-radius: 6px;
}
.head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
}
.head h2 {
  margin: 0;
  flex: 1;
}
.head {
  margin-bottom: 8px;
}
/* Icon toggle: a small figure, accent when the map shows, muted when hidden. 44 px target. */
.toggle {
  all: unset;
  cursor: pointer;
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  margin: -10px 0;
  color: var(--text-muted);
}
.toggle svg {
  fill: currentColor;
}
.toggle[aria-pressed="true"] {
  color: var(--accent);
}
.toggle:focus-visible {
  outline: 3px solid var(--accent);
  border-radius: 6px;
}
.layout {
  display: grid;
  grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr);
  gap: 12px;
  align-items: center;
}
/* Without the map, the list runs in two columns across the card. */
.no-map {
  grid-template-columns: 1fr;
}
.no-map .groups {
  grid-template-columns: 1fr 1fr;
  column-gap: 12px;
}
.groups {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 6px;
}
.groups li {
  display: grid;
  grid-template-columns: 12px 1fr;
  column-gap: 8px;
  align-items: center;
}
.swatch {
  grid-row: span 2;
  width: 12px;
  height: 12px;
  border-radius: 3px;
  border: 1px solid var(--border);
  background: color-mix(in srgb, var(--accent) calc(var(--o, 0) * 100%), var(--surface-2));
}
.name {
  font-weight: 600;
  font-size: 0.95rem;
  line-height: 1.2;
}
.groups small {
  color: var(--text-muted);
  font-size: 0.8rem;
  line-height: 1.2;
}
.groups .trend,
.groups .muscles {
  grid-column: 2;
}
.muscles span {
  white-space: nowrap;
}
.idle .name {
  color: var(--text-muted);
  font-weight: 400;
}
</style>
