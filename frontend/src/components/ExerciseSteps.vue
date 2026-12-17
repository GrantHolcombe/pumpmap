<script setup lang="ts">
// How to do an exercise (catalog/steps.json via GET /api/exercises/{id}). Collapsed, so the
// log form stays the first thing on the screen. Exercises with pose data (lib/demos.ts) show
// the demo figure above the steps; the figure only runs while the section is open.
// The API always sends steps ([] for custom exercises), so none at all means this copy came
// from the phone's offline cache, saved before steps existed: say so and offer to retry.
import { computed, ref } from "vue";
import { DEMOS } from "../lib/demos";
import type { BodyShape } from "../lib/session";
import ExerciseDemo from "./ExerciseDemo.vue";

const props = defineProps<{
  name: string;
  steps?: string[];
  custom: boolean;
  shape?: BodyShape;
  retrying?: boolean;
}>();
defineEmits<{ retry: [] }>();

const demo = computed(() => (props.custom ? undefined : DEMOS[props.name]));
const open = ref(false);
</script>

<template>
  <p v-if="!steps && !custom" class="card missing" role="status">
    <span class="muted">
      Steps didn't load (no connection). Try again when you're online; then they're saved for
      offline too.
    </span>
    <button type="button" class="btn btn-ghost" :disabled="retrying" @click="$emit('retry')">
      {{ retrying ? "Trying…" : "Try again" }}
    </button>
  </p>
  <details
    v-else-if="steps?.length"
    class="card steps"
    @toggle="open = ($event.target as HTMLDetailsElement).open"
  >
    <summary>
      <span class="grow">How to do it</span>
      <span aria-hidden="true" class="muted caret">›</span>
    </summary>
    <ExerciseDemo v-if="demo && open" :demo="demo" :shape="shape ?? 'shoulders'" />
    <ol>
      <li v-for="(step, i) in steps" :key="i">{{ step }}</li>
    </ol>
  </details>
</template>

<style scoped>
.steps {
  margin: 0 0 16px;
  padding: 0;
}
.missing {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 0 0 16px;
  font-size: 0.9rem;
}
.missing .btn {
  flex: none;
}
summary {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 16px;
  min-height: 44px;
  box-sizing: border-box;
  cursor: pointer;
  list-style: none;
  font-weight: 600;
}
summary::-webkit-details-marker {
  display: none;
}
summary:focus-visible {
  outline: 3px solid var(--accent);
  outline-offset: -3px;
  border-radius: inherit;
}
.grow {
  flex: 1;
}
.caret {
  transition: transform 0.15s;
}
details[open] > summary .caret {
  transform: rotate(90deg);
}
ol {
  margin: 0;
  padding: 0 16px 14px 36px;
  line-height: 1.45;
}
li + li {
  margin-top: 8px;
}
@media (prefers-reduced-motion: reduce) {
  .caret {
    transition: none;
  }
}
</style>
