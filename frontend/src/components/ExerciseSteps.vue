<script setup lang="ts">
// How to do an exercise (catalog/steps.json via GET /api/exercises/{id}). Collapsed, so the
// log form stays the first thing on the screen. Exercises with pose data (lib/demos.ts) offer
// the demo (a 3D mannequin) under the steps, which are meant to be read first: it loads only
// when someone taps "Show the demo" (Grant, 2026-12-17), and stops (freeing the GPU) on "Hide
// the demo" or when the section closes. Without a demo they can ask for one (DemoRequest.vue).
// The API always sends steps ([] for custom exercises), so none at all means this copy came
// from the phone's offline cache, saved before steps existed: say so and offer to retry.
import { computed, ref } from "vue";
import type { DemoFlag, Muscle } from "../lib/api";
import { DEMOS, canRequestDemo } from "../lib/demos";
import DemoRequest from "./DemoRequest.vue";
import ExerciseDemo from "./ExerciseDemo.vue";

const props = defineProps<{
  exerciseId: number;
  /** Beta testers: their flag on the demo (DemoFlag.vue). */
  flag?: DemoFlag | null;
  /** Whether they asked for a demo; missing in copies saved offline before it existed. */
  requested?: boolean | null;
  name: string;
  steps?: string[];
  custom: boolean;
  retrying?: boolean;
  /** Shown on the demo's body (lib/muscle-map.ts). */
  primaryMuscles?: Muscle[];
  secondaryMuscles?: Muscle[];
}>();
defineEmits<{ retry: [] }>();

const demo = computed(() => (props.custom ? undefined : DEMOS[props.name]));
const requestable = computed(() => !props.custom && props.requested != null && canRequestDemo(props.name));
const open = ref(false);
const showDemo = ref(false);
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
    <ol>
      <li v-for="(step, i) in steps" :key="i">{{ step }}</li>
    </ol>
    <div v-if="demo && open" class="demo">
      <template v-if="showDemo">
        <ExerciseDemo
          :demo="demo"
          :exercise-id="exerciseId"
          :flag="flag"
          :muscles="{ primary: primaryMuscles ?? [], secondary: secondaryMuscles ?? [] }"
        />
        <button type="button" class="btn btn-block hide" @click="showDemo = false">
          Hide the demo
        </button>
      </template>
      <button v-else type="button" class="btn btn-block" @click="showDemo = true">
        Show the demo
      </button>
    </div>
    <DemoRequest
      v-else-if="requestable"
      :key="exerciseId"
      class="ask"
      :exercise-id="exerciseId"
      :requested="requested!"
    />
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
.demo {
  padding: 0 16px 16px;
}
/* The buttons match the demo and its views bar (ExerciseDemo.vue): the same width, centred. */
.demo > .btn {
  display: flex;
  max-width: 240px;
  margin-inline: auto;
}
.ask {
  padding: 0 16px 16px;
}
.hide {
  margin-top: 8px;
}
@media (prefers-reduced-motion: reduce) {
  .demo > .btn {
    max-width: 360px; /* the start and end side by side */
  }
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
