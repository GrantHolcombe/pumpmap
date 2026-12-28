<script setup lang="ts">
// Everything you've logged, most used first ("View all" on Home's Your exercises). The equipment
// chip is in the URL, so it's still on after going into an exercise and back.
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import BackButton from "../components/BackButton.vue";
import { api, type Exercise } from "../lib/api";
import { chipsFor, passesChip, yourExercises } from "../lib/exercise-list";
import { track } from "../lib/loading";

const route = useRoute();
const router = useRouter();

const mine = ref<Exercise[]>([]);
const error = ref("");
const loading = ref(true);

onMounted(async () => {
  try {
    mine.value = yourExercises(await track(api.exercises()));
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    loading.value = false;
  }
});

const chips = computed(() => chipsFor(mine.value));
// A chip none of your exercises has (an old link) counts as none chosen.
const chip = computed(() => chips.value.find((c) => c === route.query.equipment) ?? null);
const shown = computed(() => mine.value.filter((e) => passesChip(e, chip.value)));

function toggleChip(type: string) {
  router.replace({ query: chip.value === type ? {} : { equipment: type } });
}
</script>

<template>
  <main>
    <header class="topbar">
      <BackButton />
      <h1>Your exercises</h1>
    </header>

    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-else-if="loading" class="muted">Loading…</p>
    <template v-else-if="mine.length">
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
      <ul class="list" aria-label="Your exercises">
        <li v-for="e in shown" :key="e.id">
          <RouterLink :to="`/exercise/${e.id}`" class="list-row">
            <span class="grow">{{ e.name }}<small><span v-if="e.custom" class="tag">Custom</span>{{ e.equipment }} · {{ e.muscle_group }}</small></span>
            <span aria-hidden="true" class="muted">›</span>
          </RouterLink>
        </li>
      </ul>
    </template>
    <p v-else class="muted">Nothing logged yet.</p>
  </main>
</template>

<style scoped>
.chips {
  margin-bottom: 12px;
}
</style>
