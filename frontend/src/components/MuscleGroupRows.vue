<script setup lang="ts">
// "Sets by muscle group" for a summary (week or workout): one row per group with its sets, a
// bar, and its volume and exercises. With `compare`, a thin bar and a +/- show the previous
// period (the week before) on the same scale. The numbers are always written out; the bars are
// decoration.
import { computed } from "vue";
import { CARDIO, formatDuration, type Unit } from "../lib/lifting";
import { compact, signed, type GroupRow } from "../lib/summary";

// Cardio is listed by time instead (it has no sets), without bars, and only when logged.
const props = defineProps<{
  groups: GroupRow[];
  unit: Unit;
  /** Legend words for the two bars, and how to say the previous period ("last week"). */
  compare?: { now: string; before: string; beforeText: string };
}>();

const maxSets = computed(() =>
  Math.max(1, ...props.groups.flatMap((g) => [g.sets, props.compare ? g.previous.sets : 0])),
);
const pct = (sets: number) => `${(sets / maxSets.value) * 100}%`;
// A month or a year can have dozens: name the first few.
const named = (list: string[]) =>
  list.length > 5 ? `${list.slice(0, 4).join(", ")} and ${list.length - 4} more` : list.join(", ");
const plural = (n: number) => `${n} ${n === 1 ? "set" : "sets"}`;
const lifts = computed(() => props.groups.filter((g) => g.group !== CARDIO));
const cardio = computed(() => props.groups.find((g) => g.group === CARDIO));
const minutesDiff = (g: GroupRow) =>
  signed(Math.round((g.cardioSeconds - g.previous.cardioSeconds) / 60), (n) => `${n} min`);
</script>

<template>
  <h2>Sets by muscle group</h2>
  <ul class="list groups" aria-label="Sets by muscle group">
    <li v-for="g in lifts" :key="g.group" class="group" :class="{ idle: !g.sets }">
      <div class="group-head">
        <span class="name">{{ g.group }}</span>
        <span class="count">
          <template v-if="g.sets">{{ plural(g.sets) }}</template>
          <template v-else>Not trained</template>
          <small v-if="compare && signed(g.sets - g.previous.sets)" :class="{ up: g.sets > g.previous.sets }">
            {{ signed(g.sets - g.previous.sets) }}
          </small>
        </span>
      </div>
      <div v-if="g.sets || (compare && g.previous.sets)" class="bars" aria-hidden="true">
        <span class="bar now" :style="{ width: pct(g.sets) }" />
        <span v-if="compare" class="bar before" :style="{ width: pct(g.previous.sets) }" />
      </div>
      <small v-if="g.sets" class="detail">{{ compact(g.volume) }} {{ unit }} · {{ named(g.exercises) }}</small>
      <small v-else-if="compare && g.previous.sets" class="detail">
        {{ plural(g.previous.sets) }} {{ compare.beforeText }}
      </small>
    </li>
    <li v-if="cardio" class="group" :class="{ idle: !cardio.cardioSeconds }">
      <div class="group-head">
        <span class="name">Cardio</span>
        <span class="count">
          <template v-if="cardio.cardioSeconds">{{ formatDuration(cardio.cardioSeconds) }}</template>
          <template v-else>None</template>
          <small v-if="compare && minutesDiff(cardio)" :class="{ up: cardio.cardioSeconds > cardio.previous.cardioSeconds }">
            {{ minutesDiff(cardio) }}
          </small>
        </span>
      </div>
      <small v-if="cardio.cardioSeconds" class="detail">{{ named(cardio.exercises) }}</small>
      <small v-else-if="compare && cardio.previous.cardioSeconds" class="detail">
        {{ formatDuration(cardio.previous.cardioSeconds) }} {{ compare.beforeText }}
      </small>
    </li>
  </ul>
  <p v-if="compare" class="legend muted">
    <span class="key now" aria-hidden="true" /> {{ compare.now }}
    <span class="key before" aria-hidden="true" /> {{ compare.before }}
  </p>
  <p class="note muted">
    Volume is weight × reps over every set, in {{ unit }}. Bodyweight and assisted sets count your
    body weight once you've logged it in Body stats.
  </p>
</template>

<style scoped>
.group {
  padding: 12px 16px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.group-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 8px;
}
.name {
  font-weight: 600;
}
.count {
  display: flex;
  gap: 8px;
  align-items: baseline;
  font-variant-numeric: tabular-nums;
}
.count small {
  color: var(--text-muted);
  font-size: 0.8rem;
}
.count small.up {
  color: var(--success);
}
.idle .name,
.idle .count {
  color: var(--text-muted);
}
.bars {
  display: grid;
  gap: 3px;
}
.bar {
  display: block;
  height: 8px;
  min-width: 0;
  border-radius: 4px;
}
.bar.now {
  background: var(--accent);
}
.bar.before {
  height: 4px;
  background: var(--border);
}
.detail {
  color: var(--text-muted);
  font-size: 0.85rem;
  overflow-wrap: anywhere;
}
.legend {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 0.85rem;
  margin: 10px 0 0;
}
.key {
  display: inline-block;
  width: 14px;
  border-radius: 3px;
}
.key.now {
  height: 8px;
  background: var(--accent);
}
.key.before {
  height: 4px;
  margin-left: 10px;
  background: var(--border);
}
.note {
  font-size: 0.85rem;
}
</style>
