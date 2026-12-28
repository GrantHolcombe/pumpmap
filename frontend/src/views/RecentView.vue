<script setup lang="ts">
// Every exercise you've logged, latest first ("View all" on Home's Recent).
import { onMounted, ref } from "vue";
import BackButton from "../components/BackButton.vue";
import { api, type RecentExercise } from "../lib/api";
import { formatEntry, relativeDay } from "../lib/lifting";
import { track } from "../lib/loading";

const recent = ref<RecentExercise[]>([]);
const error = ref("");
const loading = ref(true);

onMounted(async () => {
  try {
    recent.value = await track(api.recent(1000)); // the API's most: one row per exercise
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    loading.value = false;
  }
});
</script>

<template>
  <main>
    <header class="topbar">
      <BackButton />
      <h1>Recent</h1>
    </header>

    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-else-if="loading" class="muted">Loading…</p>
    <ul v-else-if="recent.length" class="list" aria-label="Recent">
      <li v-for="r in recent" :key="r.exercise.id">
        <RouterLink :to="`/exercise/${r.exercise.id}`" class="list-row">
          <span class="grow">
            {{ r.exercise.name }}
            <small>{{ formatEntry(r.last) }} · {{ relativeDay(r.last.performed_at) }}</small>
          </span>
          <span aria-hidden="true" class="muted">›</span>
        </RouterLink>
      </li>
    </ul>
    <p v-else class="muted">Nothing logged yet.</p>
  </main>
</template>
