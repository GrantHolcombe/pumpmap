<script setup lang="ts">
// Everything you've logged, by muscle group, most used first in each ("View all" on Home's Favorites). The equipment
// chip is in the URL, so it's still on after going into an exercise and back.
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import BackButton from "../components/BackButton.vue";
import MuscleGroupSections from "../components/MuscleGroupSections.vue";
import { api, type Exercise } from "../lib/api";
import { chipsFor, passesChip, favorites, sectionsOf } from "../lib/exercise-list";
import { track } from "../lib/loading";

const route = useRoute();
const router = useRouter();

const mine = ref<Exercise[]>([]);
const error = ref("");
const loading = ref(true);

onMounted(async () => {
  try {
    mine.value = favorites(await track(api.exercises()));
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    loading.value = false;
  }
});

const chips = computed(() => chipsFor(mine.value));
// A chip none of your favorites has (an old link) counts as none chosen.
const chip = computed(() => chips.value.find((c) => c === route.query.equipment) ?? null);
const sections = computed(() => sectionsOf(mine.value.filter((e) => passesChip(e, chip.value)), "given"));

function toggleChip(type: string) {
  router.replace({ query: chip.value === type ? {} : { equipment: type } });
}
</script>

<template>
  <main>
    <header class="topbar">
      <BackButton />
      <h1>Favorites</h1>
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
      <MuscleGroupSections :sections="sections" list-key="favorites" aria-label="Favorites">
        <template #row="{ exercise: e }">
          <RouterLink :to="`/exercise/${e.id}`" class="list-row">
            <span class="grow">{{ e.name }}<small><span v-if="e.custom" class="tag">Custom</span>{{ e.equipment }}</small></span>
            <span aria-hidden="true" class="muted">›</span>
          </RouterLink>
        </template>
      </MuscleGroupSections>
    </template>
    <p v-else class="muted">Nothing logged yet.</p>
  </main>
</template>

<style scoped>
.chips {
  margin-bottom: 12px;
}
</style>
