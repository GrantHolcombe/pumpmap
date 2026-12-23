<script setup lang="ts">
// A routine's share links: make one, copy or send it, see how often it's been added, turn it off.
// Making a link is Pro; a lapsed Pro still gets here to turn off the ones they have.
import { ref, watch } from "vue";
import AppModal from "./AppModal.vue";
import { api, type RoutineShare } from "../lib/api";
import { askPro, hasPro, needsPro } from "../lib/pro";
import { session } from "../lib/session";
import { shareUrl } from "../lib/share";

const props = defineProps<{ open: boolean; routineId: number; name: string }>();
const emit = defineEmits<{ close: [] }>();

const links = ref<RoutineShare[]>([]);
const loading = ref(false);
const busy = ref(false);
const error = ref("");
/** The link just copied, and the one whose "Turn off" was tapped once. */
const copied = ref<number | null>(null);
const confirming = ref<number | null>(null);
const canShare = typeof navigator !== "undefined" && !!navigator.share;

watch(
  () => props.open,
  async (open) => {
    if (!open) return;
    links.value = [];
    error.value = "";
    copied.value = confirming.value = null;
    loading.value = true;
    try {
      links.value = await api.routineShares(props.routineId);
    } catch (e) {
      error.value = (e as Error).message;
    } finally {
      loading.value = false;
    }
  },
  { immediate: true },
);

async function create() {
  error.value = "";
  busy.value = true;
  try {
    links.value = [await api.createRoutineShare(props.routineId), ...links.value];
  } catch (e) {
    if (needsPro(e)) {
      emit("close");
      askPro("Sharing a routine");
    } else error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}

async function copy(link: RoutineShare) {
  error.value = "";
  try {
    await navigator.clipboard.writeText(shareUrl(link.token));
    copied.value = link.id;
  } catch {
    error.value = "Couldn't copy. Press and hold the link to copy it.";
  }
}

async function send(link: RoutineShare) {
  try {
    await navigator.share({ title: `${props.name} on PumpMap`, url: shareUrl(link.token) });
  } catch (e) {
    if ((e as Error).name !== "AbortError") await copy(link); // closing the sheet is fine
  }
}

async function turnOff(link: RoutineShare) {
  error.value = "";
  busy.value = true;
  try {
    await api.revokeRoutineShare(link.id);
    links.value = links.value.filter((l) => l.id !== link.id);
    confirming.value = null;
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}

const added = (n: number) => (n === 0 ? "Not added yet" : n === 1 ? "Added once" : `Added ${n} times`);
</script>

<template>
  <AppModal :open="open" title="Share routine" :busy="busy" @close="emit('close')">
    <p class="intro">
      Anyone with the link can see this routine's name and exercises and add their own copy, free.
      Your name and email aren't shown. The link follows the changes you save.
    </p>
    <p v-if="loading">Loading…</p>
    <ul v-else class="links">
      <li v-for="l in links" :key="l.id">
        <span class="url">{{ shareUrl(l.token) }}</span>
        <small>{{ added(l.copies) }}</small>
        <template v-if="confirming === l.id">
          <p class="confirm">Turn this link off? It stops working for good, within a minute. Copies people added stay theirs.</p>
          <div class="row">
            <button type="button" class="btn" :disabled="busy" @click="confirming = null">Keep it</button>
            <button type="button" class="btn btn-danger" :disabled="busy" @click="turnOff(l)">Turn off</button>
          </div>
        </template>
        <template v-else>
          <div class="row">
            <button type="button" class="btn" :class="{ 'btn-primary': !canShare }" @click="copy(l)">
              {{ copied === l.id ? "Copied ✓" : "Copy link" }}
            </button>
            <button v-if="canShare" type="button" class="btn btn-primary" @click="send(l)">Send…</button>
          </div>
          <button type="button" class="btn btn-ghost off" @click="confirming = l.id">Turn off link</button>
        </template>
      </li>
    </ul>
    <p class="sr-only" role="status">{{ copied ? "Link copied" : "" }}</p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <template #actions>
      <button type="button" class="btn" :disabled="busy" @click="emit('close')">Close</button>
      <button
        v-if="hasPro(session.user)"
        type="button"
        class="btn"
        :class="{ 'btn-primary': !links.length }"
        :disabled="busy || loading"
        @click="create"
      >
        {{ links.length ? "New link" : "Create link" }}
      </button>
    </template>
  </AppModal>
</template>

<style scoped>
.intro {
  margin: 0;
}
.links {
  list-style: none;
  margin: 0;
  padding: 0;
}
.links li {
  margin-top: 12px;
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
}
.url {
  display: block;
  color: var(--text);
  overflow-wrap: anywhere;
  user-select: all;
  -webkit-user-select: all;
}
.confirm {
  margin: 8px 0 0;
}
.row {
  display: grid;
  grid-auto-columns: 1fr;
  grid-auto-flow: column;
  gap: 8px;
  margin-top: 8px;
}
.row .btn {
  padding: 0 8px;
}
.off {
  color: var(--danger);
  min-height: 44px;
  width: 100%;
  margin-top: 4px;
}
</style>
