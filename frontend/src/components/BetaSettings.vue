<script setup lang="ts">
// Settings > Beta: pick a variant of each UI experiment (lib/experiments.ts) and try it at the
// gym. Only shown to beta testers, and only while an experiment is running; choices are saved on
// the account.
import { ref } from "vue";
import { api } from "../lib/api";
import { currentChoices, EXPERIMENTS, resolveVariant, type Experiment } from "../lib/experiments";
import { session, setUser } from "../lib/session";

const busy = ref(false);
const error = ref("");

async function save(choices: Record<string, string>) {
  busy.value = true;
  error.value = "";
  try {
    setUser(await api.setExperiments(choices));
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}

const choose = (id: string, variant: string) =>
  save({ ...currentChoices(session.user?.experiments), [id]: variant });
const current = (e: Experiment) => resolveVariant(e, session.user);
</script>

<template>
  <section v-if="session.user?.beta && EXPERIMENTS.length" class="beta" aria-labelledby="beta-title">
    <h2 id="beta-title">Beta <span class="tag">Testing</span></h2>
    <p class="muted small">
      Try different versions of parts of the app and keep what works best at the gym.
    </p>
    <fieldset v-for="e in EXPERIMENTS" :key="e.id" class="card experiment" :disabled="busy">
      <legend class="name">{{ e.label }}</legend>
      <p class="muted small">{{ e.description }}</p>
      <label v-for="v in e.variants" :key="v.id" class="option">
        <input
          type="radio"
          :name="`exp-${e.id}`"
          :value="v.id"
          :checked="current(e) === v.id"
          @change="choose(e.id, v.id)"
        />
        <span>{{ v.label }}<small v-if="v.id === e.default" class="muted"> (default)</small></span>
      </label>
    </fieldset>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <button type="button" class="btn btn-ghost reset" :disabled="busy" @click="save({})">
      Reset to defaults
    </button>
  </section>
</template>

<style scoped>
.beta h2 {
  display: flex;
  align-items: center;
  gap: 4px;
  /* Titled like the other sections in Settings. */
  font-size: 1rem;
  font-weight: 600;
  color: var(--text);
}
.small {
  font-size: 0.9rem;
}
.experiment {
  margin: 10px 0 0;
  padding: 12px 14px;
  border: 1px solid var(--border);
}
.experiment p {
  margin: 2px 0 6px;
}
.name {
  font-weight: 600;
  padding: 0;
  float: left;
  width: 100%;
}
.name + p {
  clear: both;
}
.option {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 40px;
  cursor: pointer;
}
.option input {
  width: 20px;
  height: 20px;
  accent-color: var(--accent);
  flex: none;
}
.reset {
  color: var(--text-muted);
  min-height: 44px;
  padding: 0 4px;
}
</style>
