<script setup lang="ts">
// "Request a demo" under the steps of an exercise that has none (Grant, 2026-12-24;
// ExerciseSteps.vue decides when it shows). One tap asks, once per person per exercise. Grant
// reads the list with `python -m app.demo_requests`. Like DemoFlag.vue it needs a connection.
import { ref } from "vue";
import { api, ApiError } from "../lib/api";

const props = defineProps<{ exerciseId: number; requested: boolean }>();

const asked = ref(props.requested);
const sending = ref(false);
const error = ref("");

async function ask() {
  if (sending.value) return;
  sending.value = true;
  error.value = "";
  try {
    await api.requestDemo(props.exerciseId);
    asked.value = true;
  } catch (e) {
    error.value =
      e instanceof ApiError && e.status !== 0
        ? `Not sent. ${e.message}`
        : "Not sent: this needs a connection. Try again when you're online.";
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <div class="request">
    <!-- aria-disabled, not disabled: a disabled button would drop the keyboard's place. -->
    <button v-if="!asked" type="button" class="btn btn-block" :aria-disabled="sending" @click="ask">
      {{ sending ? "Sending…" : "Request a demo" }}
    </button>
    <p role="status" class="message" :class="error ? 'error' : 'muted'">
      {{ asked ? "Demo requested. Thanks!" : error }}
    </p>
  </div>
</template>

<style scoped>
/* The same width as "Show the demo" (ExerciseSteps.vue), which it stands in for. */
.request {
  box-sizing: content-box; /* ExerciseSteps.vue adds padding, which isn't part of the 240 */
  max-width: 240px;
  margin-inline: auto;
}
.message {
  margin: 8px 0 0;
  font-size: 0.9rem;
  text-align: center;
}
.message:empty {
  margin: 0;
}
</style>
