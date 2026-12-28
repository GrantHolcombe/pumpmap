<script setup lang="ts">
// Bring a log over from Strong, Hevy or FitNotes. The file is read on the phone; nothing is sent
// until "Import", after a look at what it holds and what each exercise becomes.
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from "vue";
import BackButton from "../components/BackButton.vue";
import ConfirmDialog from "../components/ConfirmDialog.vue";
import ImportMatchDialog from "../components/ImportMatchDialog.vue";
import { api, type Exercise, type ImportStatus } from "../lib/api";
import { ImportFileError, parseFile, SOURCE_NAMES, type ParsedFile } from "../lib/import-file";
import { exercisesIn, matcher, type FileExercise } from "../lib/import-match";
import { firstChoices, MAX_ENTRIES, planImport, sendImport, tooBig, watchImport, type Choice } from "../lib/import-run";
import type { Unit } from "../lib/lifting";
import { track } from "../lib/loading";
import { session } from "../lib/session";

const MAX_BYTES = 20 * 1024 * 1024;

const error = ref("");
const imports = ref<ImportStatus[]>([]);
const loading = ref(true);
let left = false;
onBeforeUnmount(() => (left = true));

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const day = (when: string) =>
  new Date(when.includes("T") ? when : `${when}T12:00:00`).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

async function loadImports() {
  imports.value = await api.imports();
}
onMounted(async () => {
  try {
    await track(loadImports());
    // Left while one was being saved: pick up its progress again.
    const saving = imports.value.find((i) => i.status === "saving");
    if (saving) void follow(saving);
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    loading.value = false;
  }
});

// ---- The file ----
const reading = ref(false);
const file = shallowRef<ParsedFile | null>(null);
const found = shallowRef<FileExercise[]>([]);
const exercises = shallowRef<Exercise[]>([]);
const choices = ref(new Map<string, Choice>());
const askedUnit = ref<Unit | null>(null);

async function pick(event: Event) {
  const input = event.target as HTMLInputElement;
  const chosen = input.files?.[0];
  if (!chosen) return;
  error.value = "";
  done.value = null;
  reading.value = true;
  try {
    if (chosen.size > MAX_BYTES) throw new ImportFileError("That file is too big to be a workout export.");
    const [text, list] = await Promise.all([chosen.text(), api.exercises()]);
    const parsed = parseFile(text);
    exercises.value = list;
    found.value = exercisesIn(parsed);
    choices.value = firstChoices(found.value, matcher(list), list, parsed.source);
    askedUnit.value = null;
    file.value = parsed;
    window.scrollTo(0, 0);
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    reading.value = false;
    // So picking the same file again counts as a change.
    input.value = "";
  }
}

// ---- The preview ----
const unit = computed<Unit>(() => askedUnit.value ?? session.user?.unit ?? "lb");
const plan = computed(() => (file.value ? planImport(file.value, choices.value, unit.value) : null));
const workouts = computed(() => new Set(file.value?.entries.map((e) => e.when)).size);
const span = computed(() => {
  const all = file.value!.entries;
  const [first, last] = [day(all[0]!.when), day(all.at(-1)!.when)];
  return first === last ? first : `${first} to ${last}`;
});
const units = computed(() => {
  const all = new Set(file.value!.entries.flatMap((e) => e.sets.map((s) => s.unit ?? unit.value)));
  return [...all].map((u) => (u === "lb" ? "pounds" : "kilograms")).join(" and ");
});
const unitMissing = computed(() => file.value?.needsUnit === true && askedUnit.value === null);
const lostSets = computed(() => [...(plan.value?.lost.values() ?? [])].reduce((a, b) => a + b, 0));

const of = (type: Choice["type"]) => found.value.filter((x) => choices.value.get(x.name)?.type === type);
const sections = computed(() =>
  [
    {
      type: "custom" as const,
      title: "Not in our list yet",
      hint: "These come in as your own exercises, so nothing is lost. We'll look at adding them for everyone. Tap one if you know it by another name.",
    },
    { type: "match" as const, title: "Matched", hint: "Tap one to change it." },
    { type: "skip" as const, title: "Left out", hint: "" },
  ]
    .map((s) => ({ ...s, items: of(s.type) }))
    .filter((s) => s.items.length),
);
function becomes(x: FileExercise): string {
  const c = choices.value.get(x.name);
  if (c?.type === "match") return c.exercise.name;
  if (c?.type === "custom") return `${c.fields.equipment} · ${c.fields.muscle_group}`;
  return "Won't be imported";
}

const editing = ref<FileExercise | null>(null);
function choose(choice: Choice) {
  choices.value.set(editing.value!.name, choice);
  editing.value = null;
}

// ---- Saving ----
const progress = ref<{ label: string; part: number } | null>(null);
const done = ref<ImportStatus | null>(null);

async function follow(imp: ImportStatus) {
  const show = (i: ImportStatus) =>
    (progress.value = { label: `Saving ${i.saved.toLocaleString()} of ${i.total.toLocaleString()}…`, part: 0.5 + i.saved / i.total / 2 });
  show(imp);
  try {
    const end = await watchImport(api, imp, show, () => left);
    if (end.status !== "done") return;
    done.value = end;
    await loadImports();
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    progress.value = null;
  }
}

async function start() {
  const sending = plan.value!;
  error.value = "";
  progress.value = { label: "Sending…", part: 0 };
  try {
    const imp = await sendImport(api, file.value!.source, sending, (sent) => {
      progress.value = { label: "Sending…", part: sent / sending.entries.length / 2 };
    });
    file.value = null;
    window.scrollTo(0, 0);
    await follow(imp);
  } catch (e) {
    error.value = (e as Error).message;
    progress.value = null;
  }
}

// ---- Undo ----
const undoing = ref<ImportStatus | null>(null);
const undoBusy = ref(false);
async function undo() {
  const imp = undoing.value!;
  undoBusy.value = true;
  error.value = "";
  try {
    await api.undoImport(imp.id);
    if (done.value?.id === imp.id) done.value = null;
    imports.value = imports.value.filter((i) => i.id !== imp.id);
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    undoBusy.value = false;
    undoing.value = null;
  }
}
// Fresh numbers, so the dialog's count of edited entries is right.
async function askUndo(imp: ImportStatus) {
  error.value = "";
  try {
    undoing.value = await api.importStatus(imp.id);
  } catch (e) {
    error.value = (e as Error).message;
  }
}
</script>

<template>
  <main>
    <header class="topbar">
      <BackButton label="Back to settings" />
      <h1>Import history</h1>
    </header>

    <p v-if="error" class="error" role="alert">{{ error }}</p>

    <section v-if="progress" class="card saving" aria-live="polite">
      <strong>{{ progress.label }}</strong>
      <progress :value="progress.part" max="1" aria-label="Import progress"></progress>
      <p class="muted small">
        {{ progress.part < 0.5 ? "Keep this open until everything is sent." : "You can leave; it carries on by itself." }}
      </p>
    </section>

    <template v-else-if="file && plan">
      <section class="stack">
        <div class="card">
          <strong>{{ SOURCE_NAMES[file.source] }}: {{ plural(workouts, "workout") }}</strong>
          <p class="muted facts">
            {{ span }}<br />
            {{ plural(plan.sets, "set") }} of {{ plural(plan.exercises.length, "exercise") }}<template v-if="!unitMissing">, in {{ units }}</template>
          </p>
          <p v-if="lostSets" class="muted small">
            {{ plural(lostSets, "set") }} can't be imported: no reps or time, or dated in the future.
          </p>
          <p v-if="file.unreadable" class="muted small">
            {{ plural(file.unreadable, "row") }} had no date or exercise we could read.
          </p>
        </div>

        <div v-if="file.needsUnit">
          <span id="import-unit" class="label section-title">Which unit is this log in?</span>
          <div class="segmented" role="group" aria-labelledby="import-unit">
            <button type="button" :aria-pressed="askedUnit === 'lb'" @click="askedUnit = 'lb'">Pounds (lb)</button>
            <button type="button" :aria-pressed="askedUnit === 'kg'" @click="askedUnit = 'kg'">Kilograms (kg)</button>
          </div>
          <p class="muted small">This file doesn't say. Pick the unit Strong was set to.</p>
        </div>

        <div v-for="s in sections" :key="s.type">
          <h2>{{ s.title }} ({{ s.items.length }})</h2>
          <p v-if="s.hint" class="muted small">{{ s.hint }}</p>
          <ul class="list" :aria-label="s.title">
            <li v-for="x in s.items" :key="x.name">
              <button type="button" class="list-row" @click="editing = x">
                <span class="grow">{{ x.name }}<small>{{ becomes(x) }}</small></span>
                <small class="count">{{ plural(x.sets, "set") }}</small>
              </button>
            </li>
          </ul>
        </div>

        <p v-if="tooBig(plan)" class="error" role="alert">
          That's more than {{ MAX_ENTRIES.toLocaleString() }} exercises logged, the most one import can hold.
        </p>
        <div class="bar">
          <button type="button" class="btn" @click="file = null">Cancel</button>
          <button
            type="button"
            class="btn btn-primary"
            :disabled="unitMissing || !plan.entries.length || tooBig(plan)"
            @click="start"
          >
            {{ unitMissing ? "Pick a unit first" : `Import ${plural(plan.sets, "set")}` }}
          </button>
        </div>
      </section>
    </template>

    <section v-else class="stack">
      <div v-if="done" class="card" role="status">
        <strong>{{ done.added ? "Your history is in" : "Nothing new to add" }}</strong>
        <p class="muted facts">
          <template v-if="done.added">Added {{ plural(done.added, "entry", "entries") }}.</template>
          <template v-if="done.saved > done.added">
            {{ plural(done.saved - done.added, "entry was", "entries were") }} already in your log.
          </template>
        </p>
      </div>
      <p v-else>
        Bring your workouts over from Strong, Hevy or FitNotes. Export your data as a CSV file in that app, then
        choose the file here. You'll see what's in it before anything is saved.
      </p>
      <label class="btn btn-block" :class="{ 'btn-primary': !done, busy: reading }">
        {{ reading ? "Reading…" : done ? "Import another file" : "Choose file" }}
        <input type="file" accept=".csv,text/csv,text/comma-separated-values,text/plain" :disabled="reading" @change="pick" />
      </label>
      <p class="muted small"><a href="/help/import-history/">How to export from each app</a></p>

      <div v-if="!loading && imports.length">
        <h2>Past imports</h2>
        <ul class="list" aria-label="Past imports">
          <li v-for="i in imports" :key="i.id" class="list-row">
            <span class="grow">
              {{ SOURCE_NAMES[i.source] }}
              <small>{{ day(i.created_at) }} · {{ i.entries ? plural(i.entries, "entry", "entries") : "nothing new" }}</small>
            </span>
            <button
              v-if="i.entries"
              type="button"
              class="btn btn-ghost"
              :aria-label="`Undo the ${SOURCE_NAMES[i.source]} import from ${day(i.created_at)}`"
              @click="askUndo(i)"
            >
              Undo
            </button>
          </li>
        </ul>
      </div>
    </section>

    <ImportMatchDialog
      :item="editing"
      :choice="editing ? (choices.get(editing.name) ?? null) : null"
      :exercises="exercises"
      @choose="choose"
      @close="editing = null"
    />
    <ConfirmDialog
      :open="undoing !== null"
      title="Undo this import?"
      confirm-label="Undo import"
      danger
      :busy="undoBusy"
      @confirm="undo"
      @cancel="undoing = null"
    >
      <template v-if="undoing">
        This deletes the {{ plural(undoing.entries, "entry", "entries") }} it added<template v-if="undoing.edited">,
        including {{ undoing.edited.toLocaleString() }} you've edited since</template>. Everything you logged in
        PumpMap stays. You can import the file again later.
      </template>
    </ConfirmDialog>
  </main>
</template>

<style scoped>
.small {
  margin: 8px 0 0;
  font-size: 0.9rem;
}
.facts {
  margin: 4px 0 0;
}
h2 {
  margin: 20px 0 0;
  font-size: 1.1rem;
}
h2 + .list,
.small + .list {
  margin-top: 8px;
}
button.list-row {
  border: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.list-row .grow {
  overflow-wrap: anywhere;
}
.count {
  flex: none;
}
.saving progress {
  display: block;
  width: 100%;
  height: 10px;
  margin-top: 12px;
  accent-color: var(--accent);
}
/* The real file input fills its button, so it keeps the keyboard and screen reader. */
label.btn {
  position: relative;
  overflow: hidden;
}
label.btn input {
  position: absolute;
  inset: 0;
  opacity: 0;
  cursor: pointer;
}
label.btn:focus-within {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
label.busy {
  opacity: 0.6;
}
/* In reach however long the list is. */
.bar {
  position: sticky;
  bottom: 0;
  display: grid;
  grid-template-columns: 1fr 2fr;
  gap: 8px;
  padding: 12px 0 var(--edge-bottom);
  background: var(--bg);
}
</style>
