<script setup lang="ts">
// Everything you've logged ("View all" on Home's Favorites): the 5 used most lately in order, then the
// rest in closed muscle groups, so it's never a long scroll. The equipment chip is in the URL, so it's
// still on after going into an exercise and back.
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import BackButton from "../components/BackButton.vue";
import MuscleGroupSections from "../components/MuscleGroupSections.vue";
import { api, type Exercise } from "../lib/api";
import { chipsFor, FAVORITES_SHOWN, passesChip, favorites, sectionsOf } from "../lib/exercise-list";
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
const shown = computed(() => mine.value.filter((e) => passesChip(e, chip.value)));
const top = computed(() => shown.value.slice(0, FAVORITES_SHOWN));
const rest = computed(() => sectionsOf(shown.value.slice(FAVORITES_SHOWN), "given"));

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
      <p v-if="top[0]?.days" class="muted span">Most used in the last 90 days</p>
      <ul class="list" aria-label="Favorites">
        <li v-for="e in top" :key="e.id">
          <RouterLink :to="`/exercise/${e.id}`" class="list-row">
            <span class="grow">{{ e.name }}<small><span v-if="e.custom" class="tag">Custom</span>{{ e.equipment }} · {{ e.muscle_group }}</small></span>
            <span aria-hidden="true" class="muted">›</span>
          </RouterLink>
        </li>
      </ul>
      <template v-if="rest.length">
        <h2>More you've logged</h2>
        <MuscleGroupSections :sections="rest" list-key="favorites" aria-label="More you've logged">
          <template #row="{ exercise: e }">
            <RouterLink :to="`/exercise/${e.id}`" class="list-row">
              <span class="grow">{{ e.name }}<small><span v-if="e.custom" class="tag">Custom</span>{{ e.equipment }}</small></span>
              <span aria-hidden="true" class="muted">›</span>
            </RouterLink>
          </template>
        </MuscleGroupSections>
      </template>
    </template>
    <p v-else class="muted">Nothing logged yet.</p>
  </main>
</template>

<style scoped>
.chips {
  margin-bottom: 12px;
}
.span {
  margin: 0 0 8px;
}
</style>
