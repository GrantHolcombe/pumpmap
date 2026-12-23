<script setup lang="ts">
// A routine shared by link (/r/<token>). Public: anyone sees the routine, nobody sees whose it
// is. "Add to my routines" copies it; signed out, that goes through sign-in first and comes back
// here (lib/share.ts keeps the link meanwhile).
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import BackButton from "../components/BackButton.vue";
import BodyMap from "../components/BodyMap.vue";
import { ApiError, api, type SharedRoutine } from "../lib/api";
import { track } from "../lib/loading";
import { session } from "../lib/session";
import { clearPendingShare, pendingShare, routineHeat, setPendingShare } from "../lib/share";
import { labels, letter } from "../lib/superset";

const props = defineProps<{ token: string }>();
const router = useRouter();

const routine = ref<SharedRoutine | null>(null);
const inactive = ref(false);
const loading = ref(true);
const adding = ref(false);
const error = ref("");
/** The routine they already have from this link. */
const haveId = ref<number | null>(null);

async function load() {
  error.value = "";
  loading.value = true;
  try {
    routine.value = await track(api.sharedRoutine(props.token));
  } catch (e) {
    fail(e);
  } finally {
    loading.value = false;
  }
}

function fail(e: unknown) {
  if (e instanceof ApiError && e.status === 404) inactive.value = true;
  else error.value = (e as Error).message;
}

async function add() {
  if (!session.token) {
    setPendingShare(props.token);
    router.push("/signin");
    return;
  }
  clearPendingShare();
  error.value = "";
  adding.value = true;
  try {
    const { routine: mine, already } = await api.addSharedRoutine(props.token);
    if (already) haveId.value = mine.id;
    else router.replace(`/routines/${mine.id}?added=1`);
  } catch (e) {
    fail(e);
  } finally {
    adding.value = false;
  }
}

onMounted(async () => {
  const justSignedIn = !!session.token && pendingShare() === props.token;
  await load();
  if (justSignedIn && routine.value) add();
});

const heat = computed(() => routineHeat(routine.value?.exercises ?? []));
const numbers = computed(() => labels(routine.value?.exercises ?? []));
const trains = computed(() => Object.values(heat.value).some((n) => n > 0));
</script>

<template>
  <main>
    <header class="topbar">
      <BackButton v-if="session.token" label="Back to exercises" />
      <RouterLink v-else to="/" class="logo" aria-label="PumpMap">
        <img src="/favicon.svg" alt="" width="36" height="36" />
      </RouterLink>
      <h1>{{ inactive ? "This link isn't active" : (routine?.name ?? "Shared routine") }}</h1>
    </header>

    <p v-if="loading" class="muted">Loading…</p>

    <div v-else-if="inactive" class="stack">
      <p class="muted">It may have been turned off, or the address may be missing a piece.</p>
      <template v-if="!session.token">
        <p>PumpMap is a simple lifting log: save your sets, see what to beat next time. It's free.</p>
        <RouterLink to="/signin" class="btn btn-primary btn-block">Get started</RouterLink>
      </template>
      <RouterLink v-else to="/" class="btn btn-block">Go to my log</RouterLink>
    </div>

    <div v-else-if="routine" class="stack">
      <div v-if="haveId" class="card" role="status">
        <p class="have">You already have this routine.</p>
        <RouterLink :to="`/routines/${haveId}`" class="btn btn-primary btn-block">Open it</RouterLink>
      </div>
      <template v-else>
        <button type="button" class="btn btn-primary btn-block" :disabled="adding" @click="add">
          {{ adding ? "Adding…" : "Add to my routines" }}
        </button>
        <p v-if="!session.token" class="muted small">
          You'll sign in with your email first. PumpMap is a free lifting log.
        </p>
      </template>
      <p v-if="error" class="error" role="alert">{{ error }}</p>

      <div v-if="trains" class="map">
        <BodyMap :heat="heat" :shape="session.user?.body_shape ?? 'shoulders'" />
      </div>
      <ol class="list" aria-label="Exercises">
        <li v-for="(e, i) in routine.exercises" :key="i" class="list-row" :class="{ superset: e.superset != null }">
          <span class="num" aria-hidden="true">{{ numbers[i] }}</span>
          <span class="grow">{{ e.name }}<small>{{ e.equipment }} · {{ e.muscle_group }}<template v-if="e.superset != null"> · Superset {{ letter(e.superset) }}, {{ e.rounds }} rounds</template></small></span>
        </li>
      </ol>
    </div>

    <template v-else>
      <p class="error" role="alert">{{ error }}</p>
      <button type="button" class="btn" @click="load">Try again</button>
    </template>
  </main>
</template>

<style scoped>
.superset {
  box-shadow: inset 3px 0 0 var(--accent);
}
.logo {
  display: grid;
  place-items: center;
  min-width: 44px;
  min-height: 44px;
}
.logo img {
  border-radius: 8px;
}
h1 {
  overflow-wrap: anywhere;
}
.small {
  font-size: 0.9rem;
  text-align: center;
}
.have {
  margin: 0 0 12px;
}
.map {
  max-width: 260px;
  margin-inline: auto;
}
.num {
  width: 22px;
  color: var(--text-muted);
  font-weight: 700;
  flex: none;
}
</style>
