<script lang="ts">
// Which sections are open, per list, for the rest of the visit (survives going into an exercise
// and Back, which remounts the screen; a reload starts closed).
const openSections = new Map<string, Set<string>>();
</script>

<script setup lang="ts" generic="T extends ListExercise">
// Exercises in collapsed muscle-group sections, "Legs (26)": Browse all, and the Favorites and
// Recent screens. The `row` slot draws one exercise; rows are only rendered while their section
// is open.
import { ref } from "vue";
import type { ListExercise, Section } from "../lib/exercise-list";

const props = defineProps<{
  sections: Section<T>[];
  /** Remembers open sections per list for the visit. */
  listKey: string;
}>();
defineSlots<{ row(props: { exercise: T }): unknown }>();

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
</script>

<template>
  <ul class="list sections">
    <li v-for="s in sections" :key="s.group">
      <details :open="open.has(s.group)" @toggle="toggled(s.group, $event)">
        <summary class="list-row section-row">
          <span class="grow">{{ s.group }} <span class="muted">({{ s.exercises.length }})</span></span>
          <span aria-hidden="true" class="muted caret">›</span>
        </summary>
        <ul v-if="open.has(s.group)" class="sub" :aria-label="s.group">
          <li v-for="e in s.exercises" :key="e.id"><slot name="row" :exercise="e" /></li>
        </ul>
      </details>
    </li>
  </ul>
</template>

<style scoped>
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
@media (prefers-reduced-motion: reduce) {
  .caret {
    transition: none;
  }
}
</style>
