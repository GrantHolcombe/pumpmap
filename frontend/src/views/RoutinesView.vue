<script setup lang="ts">
import BackButton from "../components/BackButton.vue";
// Saved workouts. "Start" begins a run of the routine (lib/start-routine.ts). Making them is
// Pro; one added from a shared link is free to start.
import { computed, onMounted, ref } from "vue";
import { track } from "../lib/loading";
import { api, type Routine } from "../lib/api";
import { askPro, hasPro } from "../lib/pro";
import { session } from "../lib/session";
import { useStartRoutine } from "../lib/start-routine";
import { routineLine } from "../lib/superset";

const { start, starting, startError } = useStartRoutine();
const routines = ref<Routine[]>([]);
const loading = ref(true);
const error = ref("");

onMounted(async () => {
  try {
    routines.value = await track(api.routines());
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    loading.value = false;
  }
});

const pro = computed(() => hasPro(session.user));
</script>

<template>
  <main>
    <header class="topbar">
      <BackButton label="Back to exercises" />
      <h1>Routines</h1>
    </header>

    <p v-if="error || startError" class="error" role="alert">{{ error || startError }}</p>
    <p v-if="loading" class="muted">Loading…</p>

    <template v-else>
      <ul v-if="routines.length" class="routines">
        <li v-for="r in routines" :key="r.id" class="card routine">
          <div class="info">
            <strong>{{ r.name }}</strong>
            <small class="muted">{{ routineLine(r.exercises) || "No exercises" }}</small>
          </div>
          <div class="actions">
            <RouterLink :to="`/routines/${r.id}`" class="btn btn-ghost">{{ pro ? "Edit" : "View" }}</RouterLink>
            <button
              type="button"
              class="btn btn-primary"
              :disabled="starting !== null || !r.exercises.length"
              @click="start(r)"
            >
              {{ starting === r.id ? "Starting…" : "Start" }}
            </button>
          </div>
        </li>
      </ul>
      <p v-else class="muted">
        A routine is a workout you do often: its exercises in order. Start it at the gym and log
        each one as you go.
      </p>
      <RouterLink v-if="pro" to="/routines/new" class="btn btn-block new">+ New routine</RouterLink>
      <button v-else type="button" class="btn btn-block new" @click="askPro('Routines')">+ New routine</button>
    </template>
  </main>
</template>

<style scoped>
.routines {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 10px;
}
.routine {
  display: grid;
  gap: 10px;
  padding: 14px;
}
.info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.info small {
  font-size: 0.85rem;
  overflow-wrap: anywhere;
}
.actions {
  display: grid;
  grid-template-columns: 1fr 2fr;
  gap: 8px;
}
.new {
  margin-top: 16px;
}
</style>
