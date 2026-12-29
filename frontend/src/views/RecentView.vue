<script setup lang="ts">
// What you've logged in the last 7 days, by muscle group, latest first in each ("View all" on Home's
// Recent). A week is short, so the groups start open.
import { computed, onMounted, ref } from "vue";
import BackButton from "../components/BackButton.vue";
import MuscleGroupSections from "../components/MuscleGroupSections.vue";
import { api, type RecentExercise } from "../lib/api";
import { sectionsOf } from "../lib/exercise-list";
import { formatEntry, inLastWeek, relativeDay } from "../lib/lifting";
import { track } from "../lib/loading";

const recent = ref<RecentExercise[]>([]);
const error = ref("");
const loading = ref(true);

onMounted(async () => {
  try {
    // The API's most: one row per exercise, so it's never long. Which days count is the phone's call.
    const all = await track(api.recent(1000));
    recent.value = all.filter((r) => inLastWeek(r.last.performed_at));
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    loading.value = false;
  }
});

const sections = computed(() =>
  sectionsOf(recent.value.map((r) => ({ ...r.exercise, last: r.last })), "given"),
);
</script>

<template>
  <main>
    <header class="topbar">
      <BackButton />
      <h1>Recent</h1>
    </header>

    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-else-if="loading" class="muted">Loading…</p>
    <template v-else-if="sections.length">
      <p class="muted span">Last 7 days</p>
      <MuscleGroupSections :sections="sections" list-key="recent" start-open aria-label="Recent">
        <template #row="{ exercise: e }">
          <RouterLink :to="`/exercise/${e.id}`" class="list-row">
            <span class="grow">
              {{ e.name }}
              <small>{{ formatEntry(e.last) }} · {{ relativeDay(e.last.performed_at) }}</small>
            </span>
            <span aria-hidden="true" class="muted">›</span>
          </RouterLink>
        </template>
      </MuscleGroupSections>
    </template>
    <p v-else class="muted">Nothing logged in the last 7 days.</p>
  </main>
</template>

<style scoped>
.span {
  margin: 0 0 8px;
}
</style>
