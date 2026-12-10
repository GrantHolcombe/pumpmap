<script setup lang="ts">
import BackButton from "../components/BackButton.vue";
// Saved workouts. "Start" begins a run of the routine and opens today's summary, ready to log
// each exercise in order. Pro in the plan; ungated until billing (ROADMAP.md).
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { track } from "../lib/loading";
import { api, type Routine } from "../lib/api";
import { askPro, hasPro, needsPro } from "../lib/pro";
import { session } from "../lib/session";
import { workoutDay } from "../lib/workout";

const router = useRouter();
const routines = ref<Routine[]>([]);
const loading = ref(true);
const error = ref("");
const starting = ref<number | null>(null);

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

async function start(routine: Routine) {
  if (!pro.value) return askPro("Routines");
  starting.value = routine.id;
  error.value = "";
  try {
    const run = await api.startRoutine(routine.id);
    router.push(`/day/${workoutDay(run)}`);
  } catch (e) {
    if (needsPro(e)) askPro("Routines");
    else error.value = (e as Error).message;
  } finally {
    starting.value = null;
  }
}
</script>

<template>
  <main>
    <header class="topbar">
      <BackButton label="Back to exercises" />
      <h1>Routines</h1>
    </header>

    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-if="loading" class="muted">Loading…</p>

    <template v-else>
      <ul v-if="routines.length" class="routines">
        <li v-for="r in routines" :key="r.id" class="card routine">
          <div class="info">
            <strong>{{ r.name }}</strong>
            <small class="muted">{{ r.exercises.map((e) => e.name).join(" · ") || "No exercises" }}</small>
          </div>
          <div class="actions">
            <RouterLink :to="`/routines/${r.id}`" class="btn btn-ghost">Edit</RouterLink>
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
