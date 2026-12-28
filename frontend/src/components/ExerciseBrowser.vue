<script lang="ts">
// Which sections are open, per list, for the rest of the visit (survives going into an exercise
// and Back, which remounts the screen; a reload starts closed).
const openSections = new Map<string, Set<string>>();
// Lists where "Show all" was tapped, kept the same way.
const shownAll = new Set<string>();
</script>

<script setup lang="ts">
// The one exercise list (Home and the routine editor): search and equipment chips; while
// searching, one flat ranked list of hits; otherwise Your exercises (logged before, most used
// first; the top 5, then "View all" on its own screen or "Show all" in place) and every exercise in
// collapsed muscle-group sections. Rows are links to the exercise (mode "link") or buttons that
// emit `pick` (mode "pick"). Logic lives in lib/exercise-list.ts.
//
// Slots: the default sits under the chips; `recent` between Your exercises and Browse all (or
// above both with `recentFirst`); `create` beside the Browse all and search headings; `empty` when
// a search finds nothing.
import { computed, nextTick, ref } from "vue";
import type { Exercise } from "../lib/api";
import {
  chipsFor,
  oursFirst,
  passesChip,
  rankSearch,
  sectionsOf,
  YOUR_EXERCISES_SHOWN,
  yourExercises,
} from "../lib/exercise-list";

const props = withDefaults(
  defineProps<{
    exercises: Exercise[];
    mode: "link" | "pick";
    /** Remembers open sections per list for the visit. */
    listKey: string;
    inputId: string;
    label: string;
    placeholder?: string;
    /** The screen with all of Your exercises. Without it, "Show all" opens the rest in place. */
    viewAll?: string;
    recentFirst?: boolean;
  }>(),
  { placeholder: "Bench, squat, cable, legs…", viewAll: undefined },
);
const emit = defineEmits<{ pick: [exercise: Exercise] }>();
const query = defineModel<string>("query", { default: "" });
const chip = defineModel<string | null>("chip", { default: null });

// A search can match most of the catalog ("a"); show the best ones and ask for more letters.
const MAX_HITS = 50;

const chips = computed(() => chipsFor(props.exercises));
const filtered = computed(() => props.exercises.filter((e) => passesChip(e, chip.value)));
const searching = computed(() => query.value.trim() !== "");
const hits = computed(() => (searching.value ? rankSearch(query.value, filtered.value, [oursFirst]) : []));
const mine = computed(() => yourExercises(filtered.value));
const sections = computed(() => sectionsOf(filtered.value));

const expanded = ref(shownAll.has(props.listKey));
const mineShown = computed(() => (expanded.value ? mine.value : mine.value.slice(0, YOUR_EXERCISES_SHOWN)));
// The full screen opens on the same chip, so it holds the number "View all" promised.
const viewAllLink = computed(() =>
  props.viewAll && chip.value ? { path: props.viewAll, query: { equipment: chip.value } } : props.viewAll,
);
const mineList = ref<HTMLUListElement>();

async function showAll() {
  const firstNew = mineShown.value.length;
  shownAll.add(props.listKey);
  expanded.value = true;
  await nextTick();
  // The button is gone: carry on from the first exercise it revealed, not the top of the page.
  mineList.value?.children[firstNew]?.querySelector<HTMLElement>("a, button")?.focus({ preventScroll: true });
}

if (!openSections.has(props.listKey)) openSections.set(props.listKey, new Set());
const open = ref(new Set(openSections.get(props.listKey)));

function toggled(group: string, event: Event) {
  const isOpen = (event.target as HTMLDetailsElement).open;
  if (isOpen === open.value.has(group)) return;
  const next = new Set(open.value);
  if (isOpen) next.add(group);
  else next.delete(group);
  open.value = next;
  openSections.set(props.listKey, next);
}

function toggleChip(type: string) {
  chip.value = chip.value === type ? null : type;
}

function enter() {
  if (props.mode === "pick" && hits.value[0]) emit("pick", hits.value[0]);
}
</script>

<template>
  <label class="label" :for="inputId">{{ label }}</label>
  <input
    :id="inputId"
    v-model="query"
    class="input"
    type="search"
    :placeholder="placeholder"
    autocomplete="off"
    enterkeyhint="search"
    @keydown.enter.prevent="enter"
  />
  <div class="chips" role="group" aria-label="Filter by equipment">
    <button
      v-for="type in chips"
      :key="type"
      type="button"
      class="chip"
      :aria-pressed="chip === type"
      @click="toggleChip(type)"
    >
      {{ type }}
    </button>
  </div>

  <slot />

  <!-- Nothing below until the list has loaded (the screen shows Loading… or the error). -->
  <template v-if="!exercises.length" />
  <template v-else-if="searching">
    <div class="section-head">
      <h2>{{ hits.length }} {{ hits.length === 1 ? "match" : "matches" }}</h2>
      <slot v-if="hits.length" name="create" />
    </div>
    <template v-if="hits.length">
      <ul class="list" aria-label="Search results">
        <li v-for="e in hits.slice(0, MAX_HITS)" :key="e.id">
          <RouterLink v-if="mode === 'link'" :to="`/exercise/${e.id}`" class="list-row">
            <span class="grow">{{ e.name }}<small><span v-if="e.custom" class="tag">Custom</span>{{ e.equipment }} · {{ e.muscle_group }}</small></span>
            <span aria-hidden="true" class="muted">›</span>
          </RouterLink>
          <button v-else type="button" class="list-row pick" @click="emit('pick', e)">
            <span class="grow">{{ e.name }}<small><span v-if="e.custom" class="tag">Custom</span>{{ e.equipment }} · {{ e.muscle_group }}</small></span>
            <span class="plus" aria-hidden="true">+</span>
          </button>
        </li>
      </ul>
      <p v-if="hits.length > MAX_HITS" class="muted more">
        Showing the best {{ MAX_HITS }}. Type more to narrow it down.
      </p>
    </template>
    <slot v-else name="empty" />
  </template>

  <template v-else>
    <slot v-if="recentFirst" name="recent" />

    <template v-if="mine.length">
      <div class="section-head">
        <h2>Your exercises</h2>
        <RouterLink
          v-if="viewAllLink && mine.length > YOUR_EXERCISES_SHOWN"
          :to="viewAllLink"
          class="btn btn-ghost section-link"
          :aria-label="`View all ${mine.length} of your exercises`"
        >
          View all {{ mine.length }}
        </RouterLink>
      </div>
      <ul ref="mineList" class="list" aria-label="Your exercises">
        <li v-for="e in mineShown" :key="e.id">
          <RouterLink v-if="mode === 'link'" :to="`/exercise/${e.id}`" class="list-row">
            <span class="grow">{{ e.name }}<small><span v-if="e.custom" class="tag">Custom</span>{{ e.equipment }} · {{ e.muscle_group }}</small></span>
            <span aria-hidden="true" class="muted">›</span>
          </RouterLink>
          <button v-else type="button" class="list-row pick" @click="emit('pick', e)">
            <span class="grow">{{ e.name }}<small><span v-if="e.custom" class="tag">Custom</span>{{ e.equipment }} · {{ e.muscle_group }}</small></span>
            <span class="plus" aria-hidden="true">+</span>
          </button>
        </li>
      </ul>
      <button
        v-if="!viewAll && mineShown.length < mine.length"
        type="button"
        class="btn btn-ghost btn-block"
        @click="showAll"
      >
        Show all {{ mine.length }}
      </button>
    </template>

    <slot v-if="!recentFirst" name="recent" />

    <div class="section-head">
      <h2>{{ mine.length ? "Browse all" : "All exercises" }}</h2>
      <slot name="create" />
    </div>
    <ul v-if="sections.length" class="list sections">
      <li v-for="s in sections" :key="s.group">
        <details :open="open.has(s.group)" @toggle="toggled(s.group, $event)">
          <summary class="list-row section-row">
            <span class="grow">{{ s.group }} <span class="muted">({{ s.exercises.length }})</span></span>
            <span aria-hidden="true" class="muted caret">›</span>
          </summary>
          <ul v-if="open.has(s.group)" class="sub" :aria-label="s.group">
            <li v-for="e in s.exercises" :key="e.id">
              <RouterLink v-if="mode === 'link'" :to="`/exercise/${e.id}`" class="list-row">
                <span class="grow">{{ e.name }}<small><span v-if="e.custom" class="tag">Custom</span>{{ e.equipment }}</small></span>
                <span aria-hidden="true" class="muted">›</span>
              </RouterLink>
              <button v-else type="button" class="list-row pick" @click="emit('pick', e)">
                <span class="grow">{{ e.name }}<small><span v-if="e.custom" class="tag">Custom</span>{{ e.equipment }}</small></span>
                <span class="plus" aria-hidden="true">+</span>
              </button>
            </li>
          </ul>
        </details>
      </li>
    </ul>
    <p v-else class="muted">No exercises use {{ chip }}.</p>
  </template>
</template>

<style scoped>
.chips {
  margin-top: 10px;
}
.more {
  margin: 8px 0 0;
}
.section-row {
  cursor: pointer;
  list-style: none;
  font-weight: 600;
}
.section-row::-webkit-details-marker {
  display: none;
}
.section-row:focus-visible {
  outline: 3px solid var(--accent);
  outline-offset: -3px;
}
.section-row .muted {
  font-weight: 400;
}
.caret {
  transition: transform 0.15s;
}
details[open] > .section-row .caret {
  transform: rotate(90deg);
}
.sub {
  list-style: none;
  margin: 0;
  padding: 0;
  border-top: 1px solid var(--border);
  background: var(--surface-2);
}
.pick {
  all: unset;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: var(--tap);
  padding: 10px 16px;
  cursor: pointer;
}
.pick:focus-visible {
  outline: 3px solid var(--accent);
  outline-offset: -3px;
}
.plus {
  color: var(--accent);
  font-size: 1.4rem;
  font-weight: 600;
}
@media (prefers-reduced-motion: reduce) {
  .caret {
    transition: none;
  }
}
</style>
