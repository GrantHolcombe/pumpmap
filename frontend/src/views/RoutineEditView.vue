<script setup lang="ts">
import BackButton from "../components/BackButton.vue";
// Make or edit a routine: a name and exercises in order (↑ ↓ to reorder, × to remove, search
// to add; the same exercise may appear twice). Share and Delete live here too. Without Pro it's
// read-only: one added from a shared link can still be started, any can be deleted.
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import ConfirmDialog from "../components/ConfirmDialog.vue";
import ShareRoutineDialog from "../components/ShareRoutineDialog.vue";
import { track } from "../lib/loading";
import { api, type Exercise, type Routine } from "../lib/api";
import { askPro, hasPro, needsPro } from "../lib/pro";
import { session } from "../lib/session";
import { useStartRoutine } from "../lib/start-routine";
import { matches } from "../lib/lifting";

const props = defineProps<{ id: number | null }>();
const router = useRouter();

// Just added from a shared link (SharedRoutineView).
const added = useRoute().query.added === "1";
const saved = ref<Routine | null>(null);
const pro = computed(() => hasPro(session.user));
const readOnly = computed(() => !!props.id && !pro.value);
const { start, starting, startError } = useStartRoutine();

const name = ref("");
const items = ref<Exercise[]>([]);
const catalog = ref<Exercise[]>([]);
const query = ref("");
const error = ref("");
const loading = ref(true);
const saving = ref(false);
const MAX = 50;

onMounted(async () => {
  try {
    const [all, routine] = await track(Promise.all([
      api.exercises(),
      props.id ? api.routine(props.id) : Promise.resolve(null),
    ]));
    catalog.value = all;
    if (routine) {
      saved.value = routine;
      name.value = routine.name;
      items.value = routine.exercises;
    }
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    loading.value = false;
  }
});

const results = computed(() =>
  query.value.trim() ? catalog.value.filter((e) => matches(query.value, e)).slice(0, 8) : [],
);

function add(exercise: Exercise) {
  if (items.value.length < MAX) items.value = [...items.value, exercise];
  query.value = "";
}
function move(index: number, by: -1 | 1) {
  const list = [...items.value];
  const [item] = list.splice(index, 1);
  list.splice(index + by, 0, item!);
  items.value = list;
}
function removeAt(index: number) {
  items.value = items.value.filter((_, i) => i !== index);
}

const valid = computed(() => name.value.trim() !== "" && items.value.length > 0);

async function save() {
  error.value = "";
  saving.value = true;
  const body = { name: name.value.trim(), exercise_ids: items.value.map((e) => e.id) };
  try {
    if (props.id) await api.updateRoutine(props.id, body);
    else await api.createRoutine(body);
    router.replace("/routines");
  } catch (e) {
    if (needsPro(e)) askPro("Routines");
    else error.value = (e as Error).message;
  } finally {
    saving.value = false;
  }
}

const sharing = ref(false);
async function share() {
  if (pro.value) {
    sharing.value = true;
    return;
  }
  // Without Pro, only to turn off links made while they had it.
  error.value = "";
  try {
    if ((await api.routineShares(props.id!)).length) sharing.value = true;
    else askPro("Sharing a routine");
  } catch (e) {
    error.value = (e as Error).message;
  }
}

const confirmingDelete = ref(false);
async function remove() {
  if (!props.id) return;
  saving.value = true;
  try {
    await api.deleteRoutine(props.id);
    router.replace("/routines");
  } catch (e) {
    error.value = (e as Error).message;
    confirmingDelete.value = false;
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <main>
    <header class="topbar">
      <BackButton label="Back to routines" />
      <h1>{{ readOnly ? name || "Routine" : id ? "Edit routine" : "New routine" }}</h1>
    </header>

    <p v-if="loading" class="muted">Loading…</p>
    <div v-if="saved && (added || readOnly)" class="card start">
      <p v-if="added" role="status">Added from a shared link. It's yours now.</p>
      <p v-if="readOnly" class="muted">Editing routines is part of Pro.</p>
      <button
        v-if="saved.received || pro"
        type="button"
        class="btn btn-block"
        :class="{ 'btn-primary': readOnly }"
        :disabled="starting !== null || !saved.exercises.length"
        @click="start(saved)"
      >
        {{ starting !== null ? "Starting…" : "Start routine" }}
      </button>
      <p v-if="startError" class="error" role="alert">{{ startError }}</p>
    </div>
    <form v-if="!loading" class="stack" @submit.prevent="valid && !readOnly && save()">
      <div v-if="!readOnly">
        <label class="label" for="routine-name">Name</label>
        <input
          id="routine-name"
          v-model="name"
          class="input"
          maxlength="60"
          placeholder="Push day, Legs, Full body A…"
          enterkeyhint="done"
        />
      </div>

      <div>
        <span class="label">Exercises, in order</span>
        <ol v-if="items.length" class="list items">
          <li v-for="(e, i) in items" :key="`${i}-${e.id}`" class="list-row">
            <span class="num" aria-hidden="true">{{ i + 1 }}</span>
            <span class="grow">{{ e.name }}<small>{{ e.equipment }} · {{ e.muscle_group }}</small></span>
            <template v-if="!readOnly">
              <button type="button" class="btn btn-ghost icon-btn small" :aria-label="`Move ${e.name} up`" :disabled="i === 0" @click="move(i, -1)">↑</button>
              <button type="button" class="btn btn-ghost icon-btn small" :aria-label="`Move ${e.name} down`" :disabled="i === items.length - 1" @click="move(i, 1)">↓</button>
              <button type="button" class="btn btn-ghost icon-btn small" :aria-label="`Remove ${e.name}`" @click="removeAt(i)">×</button>
            </template>
          </li>
        </ol>
        <p v-else class="muted hint">Add the exercises you do, in the order you do them.</p>
      </div>

      <div v-if="!readOnly">
        <label class="label" for="routine-add">Add an exercise</label>
        <input
          id="routine-add"
          v-model="query"
          class="input"
          type="search"
          placeholder="Search: bench, squat, cable…"
          autocomplete="off"
          enterkeyhint="search"
          @keydown.enter.prevent="results[0] && add(results[0])"
        />
        <ul v-if="results.length" class="list results">
          <li v-for="e in results" :key="e.id">
            <button type="button" class="list-row pick" @click="add(e)">
              <span class="grow">{{ e.name }}<small>{{ e.equipment }} · {{ e.muscle_group }}</small></span>
              <span class="plus" aria-hidden="true">+</span>
            </button>
          </li>
        </ul>
      </div>

      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <button v-if="!readOnly" class="btn btn-primary btn-block" :disabled="!valid || saving">
        {{ saving ? "Saving…" : "Save routine" }}
      </button>
      <button v-if="saved" type="button" class="btn btn-block" @click="share">
        Share routine{{ pro ? "" : " · Pro" }}
      </button>
      <button v-if="id" type="button" class="btn btn-ghost danger-link" @click="confirmingDelete = true">
        Delete routine
      </button>
    </form>

    <ShareRoutineDialog
      v-if="saved"
      :open="sharing"
      :routine-id="saved.id"
      :name="saved.name"
      @close="sharing = false"
    />
    <ConfirmDialog
      :open="confirmingDelete"
      :title="`Delete ${name || 'this routine'}?`"
      confirm-label="Delete"
      danger
      :busy="saving"
      @confirm="remove"
      @cancel="confirmingDelete = false"
    >
      Workouts you've done from it keep their entries, and any share links to it stop working. This
      can't be undone.
    </ConfirmDialog>
  </main>
</template>

<style scoped>
.start {
  margin-bottom: 16px;
}
.start p {
  margin: 0 0 12px;
}
.items .list-row {
  gap: 4px;
  padding-right: 4px;
}
.num {
  width: 22px;
  color: var(--text-muted);
  font-weight: 700;
  flex: none;
}
.small {
  min-width: 36px;
  font-size: 1.1rem;
  padding: 0;
}
.hint {
  margin: 0;
}
.results {
  margin-top: 8px;
}
.pick {
  all: unset;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: var(--tap);
  padding: 10px 16px;
  cursor: pointer;
}
.pick:focus-visible {
  outline: 3px solid var(--accent);
  outline-offset: -3px;
}
.plus {
  color: var(--accent);
  font-size: 1.4rem;
  font-weight: 600;
}
.danger-link {
  color: var(--danger);
  min-height: 44px;
}
</style>
