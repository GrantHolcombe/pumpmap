<script setup lang="ts">
// "This animation needs review" under an exercise's demo, for beta testers only (Grant,
// 2026-12-22; ExerciseDemo.vue shows it while a demo is showing). Ticking saves straight away;
// the note is optional and saves when they leave the field or press Enter. Grant goes through
// the flags with `python -m app.demo_flags`, and resolving one clears the checkbox here.
//
// It needs a connection, unlike logging: a flag that can't be saved unticks itself and says so.
import { ref, useId } from "vue";
import { api, ApiError, type DemoFlag } from "../lib/api";
import type { View } from "../lib/pose3d";

// `flag` comes with the exercise (GET /api/exercises/{id}, only for beta testers) and is updated
// in place rather than with an event: a note saved by tapping "Hide the demo" gets its answer
// after this component is gone, and must still be there when the demo opens again.
const props = defineProps<{ exerciseId: number; flag: DemoFlag; view: View }>();

const id = useId();
const saved = props.flag;
const flagged = ref(saved.flagged);
const note = ref(saved.note ?? "");
const message = ref("");
const failed = ref(false);

// One at a time and in order: tapping the checkbox right after typing sends the note first.
let queue = Promise.resolve();
function send(work: () => Promise<DemoFlag>, done: string, undo: () => void) {
  message.value = "";
  queue = queue.then(async () => {
    try {
      Object.assign(saved, await work());
      failed.value = false;
      message.value = done;
    } catch (e) {
      undo();
      failed.value = true;
      message.value =
        e instanceof ApiError && e.status !== 0
          ? `Not saved. ${e.message}`
          : "Not saved: this needs a connection. Try again when you're online.";
    }
  });
}

const body = () => ({ view: props.view, build: import.meta.env.VITE_BUILD });

function toggle() {
  const undo = () => {
    flagged.value = saved.flagged;
    note.value = saved.note ?? "";
  };
  if (flagged.value) {
    const data = body();
    send(
      async () => {
        const flag = await api.flagDemo(props.exerciseId, data);
        if (!note.value) note.value = flag.note ?? "";
        return flag;
      },
      "Flagged. Thanks!",
      undo,
    );
  } else {
    note.value = "";
    send(
      async () => {
        await api.unflagDemo(props.exerciseId);
        return { flagged: false, note: null };
      },
      "Flag removed.",
      undo,
    );
  }
}

function saveNote() {
  const text = note.value.trim();
  if (!flagged.value || text === (saved.note ?? "")) return;
  const data = { ...body(), note: text || null };
  // What they typed stays in the field, to try again.
  send(() => api.flagDemo(props.exerciseId, data), "Note saved.", () => {});
}
</script>

<template>
  <div class="flag">
    <label class="check">
      <input v-model="flagged" type="checkbox" @change="toggle" />
      <span>This animation needs review</span>
    </label>
    <div v-if="flagged">
      <label class="label" :for="id">What looks wrong? (optional)</label>
      <input
        :id="id"
        v-model="note"
        class="input"
        type="text"
        maxlength="200"
        enterkeyhint="done"
        autocomplete="off"
        placeholder="Left wrist twists at the top"
        @blur="saveNote"
        @keydown.enter="($event.target as HTMLInputElement).blur()"
      />
    </div>
    <p role="status" class="message" :class="failed ? 'error' : 'muted'">{{ message }}</p>
  </div>
</template>

<style scoped>
.flag {
  margin-top: 4px;
  font-size: 0.9rem;
}
.check {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  cursor: pointer;
}
.check input {
  flex: none;
  width: 20px;
  height: 20px;
  margin: 0;
  accent-color: var(--accent);
}
.check input:focus-visible {
  outline: 3px solid var(--accent);
  outline-offset: 2px;
}
.input {
  font-size: 1rem; /* under 16px, iPhones zoom in on the field */
}
.message {
  margin: 6px 0 0;
}
.message:empty {
  margin: 0;
}
</style>
