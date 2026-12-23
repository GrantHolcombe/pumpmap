<script setup lang="ts">
import BackButton from "../components/BackButton.vue";
import { computed, onMounted, ref, watch } from "vue";
import ConfirmDialog from "../components/ConfirmDialog.vue";
import DateField from "../components/DateField.vue";
import ExerciseSteps from "../components/ExerciseSteps.vue";
import EditEntryDialog, { type EntryPatch } from "../components/EditEntryDialog.vue";
import ExerciseFormDialog from "../components/ExerciseFormDialog.vue";
import PrCelebration from "../components/PrCelebration.vue";
import RestAlertHint from "../components/RestAlertHint.vue";
import RestTimer from "../components/RestTimer.vue";
import SetsEditor from "../components/SetsEditor.vue";
import Stepper from "../components/Stepper.vue";
import WeightPills from "../components/WeightPills.vue";
import { quickWeights } from "../lib/weights";
import { useRoute, useRouter } from "vue-router";
import { track } from "../lib/loading";
import { api, ApiError, type Exercise, type ExerciseFields, type Workout } from "../lib/api";
import { nextStep, roundOver, routineSteps, stepLink, workoutDay } from "../lib/workout";
import {
  enqueue,
  isRetryable,
  newClientId,
  outbox,
  pendingEntries,
  pendingForRun,
  remove,
} from "../lib/outbox";
import { rest } from "../lib/rest";
import {
  amountLabel,
  AMOUNT_FIELD,
  AMOUNT_LIMITS,
  amountOf,
  atDay,
  CARDIO,
  cardioDistanceOf,
  cardioDistanceUnit,
  cardioSeconds,
  compareCardio,
  compareToLast,
  convert,
  convertCardioDistance,
  convertDistance,
  dayKey,
  describeDiff,
  entryBefore,
  formatDay,
  formatEntry,
  formatPace,
  liftMetrics,
  makeSet,
  MAX_CARDIO_DISTANCE,
  measureOf,
  setExtras,
  mergeById,
  personalRecords,
  prLabel,
  relativeDay,
  setsOf,
  summarizeSets,
  today,
  validCardioDistance,
  validCardioTime,
  validSets,
  weightStep,
  weightLabel,
  workingSets,
  wouldSetRecords,
  DEFAULT_AMOUNT,
  type QuickValues,
  type SetValues,
  type LogEntry,
  type PRKind,
} from "../lib/lifting";
import { askPro, hasPro, needsPro } from "../lib/pro";
import { session } from "../lib/session";
import PlatesDialog from "../components/PlatesDialog.vue";
import { useExperiment } from "../lib/experiments";
import { formatPlates, loadBar, usesPlates, withWarmups, workingWeight } from "../lib/plates";
import { liftWithLoad, useWeighIns, withLoad } from "../lib/body-weight";

const props = defineProps<{ id: number }>();
const router = useRouter();
const route = useRoute();

// Following a routine (?workout=12, a run of it): logs join the run, and a banner shows the
// routine (a link back to its progress on Home's view of that day), what's next, and once it's
// done, the day's summary.
const workoutId = computed(() => Number(route.query.workout) || null);
const workout = ref<Workout>();
async function loadWorkout() {
  if (!workoutId.value) return;
  try {
    workout.value = await api.workout(workoutId.value);
  } catch {
    // Offline: logging still works; the banner just waits.
  }
}
const runDay = computed(() => (workout.value ? workoutDay(workout.value) : null));
const steps = computed(() => {
  const w = workout.value;
  if (!w) return [];
  return routineSteps(w.routine_exercises, [...w.entries, ...pendingForRun(session.user?.id, w.id)]);
});
const nextInWorkout = computed(() => nextStep(steps.value));
const nextLink = computed(() =>
  nextInWorkout.value ? stepLink(workoutId.value!, runDay.value, nextInWorkout.value) : "",
);

// Logging a round of a superset (&superset=1): the form is one set, which joins this exercise's
// entry for the superset (Grant, 2026-12-22: one entry that grows, not one per round), and Next
// takes turns. Not for cardio, which has no sets.
const superset = computed(() =>
  workoutId.value && !cardio.value ? Number(route.query.superset) || null : null,
);
const step = computed(() =>
  steps.value.find((s) => s.exercise.id === props.id && s.superset === superset.value),
);
/** Next is somewhere other than here. The same exercise can also be in the routine on its own. */
const nextElsewhere = computed(() => {
  const n = nextInWorkout.value;
  return n && (n.exercise.id !== props.id || n.superset !== superset.value) ? n : undefined;
});
const roundText = computed(() => {
  const s = step.value;
  if (!s || s.superset === null) return "";
  // Once logged, it's the round just done; before that, the one coming up.
  const round = Math.min(s.rounds, Math.max(1, s.logged + (confirmed.value ? 0 : 1)));
  return `${s.label}, round ${round} of ${s.rounds}`;
});
// Rest comes after the round, not between its exercises. A timer already running always shows.
const restHere = computed(
  () => superset.value === null || rest.endsAt !== null || roundOver(steps.value, superset.value),
);
const lastInRound = computed(() => steps.value.filter((s) => s.superset === superset.value).at(-1));

const exercise = ref<Exercise>();
const logs = ref<LogEntry[]>([]);
const error = ref("");
const saving = ref(false);
const toast = ref("");
// A new PR gets the full-screen celebration instead of a toast (components/PrCelebration.vue).
const celebration = ref<{ records: string; lift: string; note?: string } | null>(null);
const unit = computed(() => session.user?.unit ?? "lb");

// Quick: one weight x reps, done for every set. Per set: each set has its own weight and reps.
// A new exercise opens in the mode chosen in Settings; with history, last time's mode wins.
// A hold (Plank) counts seconds instead of reps and a carry (Farmer's Carry) a distance: `amount`
// is whichever the exercise measures.
const mode = ref<"quick" | "sets">(session.user?.log_mode ?? "quick");
const measure = computed(() => measureOf(exercise.value));
const weight = ref(0);
const amount = ref(DEFAULT_AMOUNT.reps);
const sets = ref(3);
const limits = computed(() => AMOUNT_LIMITS[measure.value]);
/** The quick form as an entry's fields: weight, sets and the amount. */
const quick = (): QuickValues => ({
  weight: weight.value,
  sets: sets.value,
  [AMOUNT_FIELD[measure.value]]: amount.value,
});
const setRows = ref<SetValues[]>([]);
// Cardio exercises log a time, in minutes and seconds on the form, and optionally a distance (NaN when empty).
const cardio = computed(() => exercise.value?.muscle_group === CARDIO);
const minutes = ref(30);
const seconds = ref(0);
const distance = ref(NaN);

const round = (n: number) => Math.round(n * 100) / 100;

function switchMode(next: "quick" | "sets") {
  if (next === mode.value) return;
  if (next === "sets") {
    // Start with the quick numbers as that many identical sets, ready to adjust.
    setRows.value = setsOf({ unit: unit.value, reps: null, ...quick() });
  } else if (setRows.value.length) {
    const top = summarizeSets(setRows.value);
    weight.value = top.weight;
    sets.value = top.sets;
    amount.value = amountOf(top);
  }
  mode.value = next;
  pillSet.value = null;
}

// After a log the form folds into a confirmation card ("Log another", "Change", Back to Home),
// so it's obvious it saved; the new row also flashes in History. (The card won a beta trial
// against clearing the form or keeping it with a big "Logged ✓", Grant 2026-12-15.)
const confirmed = ref<LogEntry | null>(null); // the entry just logged
const justLogged = ref<number | null>(null); // the History row to highlight

let flashTimer: number | undefined;
function afterLogged(entry: LogEntry) {
  justLogged.value = entry.id;
  clearTimeout(flashTimer);
  flashTimer = window.setTimeout(() => (justLogged.value = null), 2200);
  confirmed.value = entry;
}

/** "Log another": the last entry's numbers back in the form. */
function logAnother() {
  confirmed.value = null;
  prefill();
}

// Quick-pick weights (lib/weights.ts). In per-set mode they fill every set
// until you choose one (tap its number or its weight), then just that set. They used to fill the
// last-focused set or else the bottom one, with nothing showing which.
const pillWeights = computed(() =>
  exercise.value ? quickWeights(exercise.value, unit.value, logs.value) : [],
);
const pillSet = ref<number | null>(null);
const pillTarget = computed(() =>
  pillSet.value !== null && pillSet.value < setRows.value.length ? pillSet.value : null,
);
// "Every set" skips warm-ups (their weights ramp up on purpose), unless every set is one.
const hasWarmups = computed(() => setRows.value.some((s) => s.kind === "warmup"));
const fillsRow = (s: SetValues) =>
  s.kind !== "warmup" || setRows.value.every((x) => x.kind === "warmup");
// Pressed: the chosen set's weight, or with every set, the weight they all share.
const pillCurrent = computed(() => {
  if (pillTarget.value !== null) return setRows.value[pillTarget.value]?.weight ?? NaN;
  const rows = setRows.value.filter(fillsRow);
  const first = rows[0]?.weight ?? NaN;
  return rows.every((s) => s.weight === first) ? first : NaN;
});
function pickWeight(w: number) {
  if (mode.value === "sets") {
    const i = pillTarget.value;
    setRows.value = setRows.value.map((s, n) =>
      (i === null ? fillsRow(s) : n === i) ? { ...s, weight: w } : s,
    );
  } else {
    weight.value = w;
  }
}

// Plate calculator (Pro; lib/plates.ts, PlatesDialog.vue) on straight-bar barbell exercises.
// Experiment plates-display: the plates per side live under the weight, or a Plates button.
// Free accounts see it too, and tapping it opens the upgrade dialog.
const platesShown = computed(() => !cardio.value && measure.value === "reps" && usesPlates(exercise.value));
const platesDisplay = useExperiment("plates-display");
const warmupMode = useExperiment("warmup-sets");
const pro = computed(() => hasPro(session.user));
// The weight to load: the quick weight, or the chosen set, else the heaviest working set.
const platesWeight = computed(() => {
  if (mode.value === "quick") return weight.value;
  if (pillTarget.value !== null) return setRows.value[pillTarget.value]?.weight ?? 0;
  return workingWeight(setRows.value);
});
const workingFor = computed(() => (mode.value === "quick" ? weight.value : workingWeight(setRows.value)));
const platesText = computed(() => {
  const l = loadBar(platesWeight.value, unit.value, session.user?.bar);
  if (l.belowBar) return "Lighter than the bar";
  if (!l.perSide.length) return "Empty bar";
  return `${formatPlates(l.perSide)} per side${l.exact ? "" : " (closest)"}`;
});
const platesOpen = ref(false);
function openPlates() {
  if (!pro.value) return askPro("Plate calculator and warm-up sets");
  platesOpen.value = true;
}
/** Warm-ups go first as Warm-up sets, replacing any already there; quick switches to per set. */
function addWarmups(warmups: SetValues[]) {
  if (mode.value === "quick") switchMode("sets");
  setRows.value = withWarmups(setRows.value, warmups);
  pillSet.value = null;
}

const formValid = computed(() =>
  cardio.value
    ? validCardioTime(minutes.value, seconds.value) && validCardioDistance(distance.value)
    : mode.value === "sets"
      ? validSets(setRows.value, measure.value)
      : validSets([makeSet(weight.value, measure.value, amount.value)], measure.value),
);
// The day this entry is for. Stays put after logging, so backfilling a past workout is quick;
// a page reload starts from today again.
const logDay = ref(today());
const isToday = computed(() => logDay.value === today());

// Newest first, the order the API returns.
function sortLogs(list: LogEntry[]) {
  return [...list].sort(
    (a, b) => b.performed_at.localeCompare(a.performed_at) || b.id - a.id,
  );
}

// Entries saved on this phone but not yet synced (offline queue) count everywhere: last time,
// records, history. They have negative ids until the server gives them real ones.
const pending = computed(() => pendingEntries(session.user?.id, props.id));
const entries = computed(() => sortLogs([...pending.value, ...logs.value]));
const isPending = (entry: LogEntry) => entry.id < 0;

/** This superset's sets so far: the entry they're in, and any still waiting to sync. */
const growing = computed(() =>
  superset.value === null
    ? []
    : entries.value.filter(
        (e) => e.workout_id === workoutId.value && e.superset === superset.value && e.unit === unit.value,
      ),
);
const setsSoFar = computed(() => [...growing.value].reverse().flatMap((e) => setsOf(e)));
const isGrowing = (e: LogEntry) => growing.value.some((g) => g.id === e.id);

const last = computed(() => entries.value.find((e) => !isGrowing(e)));

// Group the history by day, newest first.
const history = computed(() => {
  const groups: { day: string; label: string; entries: LogEntry[] }[] = [];
  for (const entry of entries.value) {
    const day = dayKey(entry.performed_at);
    let group = groups.at(-1);
    if (!group || group.day !== day) {
      group = { day, label: relativeDay(entry.performed_at), entries: [] };
      groups.push(group);
    }
    group.entries.push(entry);
  }
  return groups;
});

// Which entries set a record when they were logged (worked out from the history, so edits and
// backdated entries are always reflected).
// Bodyweight and assisted exercises count body weight as load (lib/body-weight.ts).
const weighIns = useWeighIns();
const loaded = computed(() => withLoad(entries.value, () => exercise.value, weighIns.value));
const records = computed(() => personalRecords(loaded.value));
const recordText = (kinds: PRKind[]) => kinds.map((k) => prLabel(k, exercise.value)).join(", ");

const cardioFields = () => ({
  duration_seconds: cardioSeconds(minutes.value, seconds.value),
  cardio_distance: cardioDistanceOf(distance.value),
});
const pace = computed(() => {
  const { pace } = liftMetrics(lift.value, unit.value);
  return pace && formValid.value ? formatPace(pace, unit.value) : "";
});

// The lift (or cardio time) on the form, compared with the entries before the day it's being
// logged for.
const formLift = computed(() =>
  cardio.value
    ? { weight: null, unit: unit.value, reps: null, sets: null, ...cardioFields() }
    : {
        unit: unit.value,
        reps: null,
        ...quick(),
        ...(mode.value === "sets" ? { set_details: setRows.value } : {}),
        ...(superset.value === null ? {} : wholeLift([...setsSoFar.value, ...formSets()])),
      },
);
const lift = computed(() =>
  liftWithLoad(
    formLift.value,
    exercise.value,
    weighIns.value,
    isToday.value ? new Date().toISOString() : atDay(logDay.value),
  ),
);
const priorEntries = computed(() => {
  const others = loaded.value.filter((e) => !isGrowing(e));
  if (isToday.value) return others;
  const moment = atDay(logDay.value);
  return others.filter((e) => e.performed_at < moment);
});
const previous = computed(() => {
  const prev = isToday.value ? priorEntries.value[0] : entryBefore(priorEntries.value, atDay(logDay.value));
  if (!prev || superset.value === null) return prev;
  // Partway through a superset: against the same number of sets last time.
  const sets = workingSets(setsOf(prev)).slice(0, workingSets(setsOf(lift.value)).length);
  return sets.length ? { ...prev, reps: null, ...wholeLift(sets) } : prev;
});
// Lifts: est. 1RM and volume against last time. Cardio: farther, then faster, or just longer.
const comparison = computed(() => {
  const prev = previous.value;
  if (!prev) return null;
  if (cardio.value) {
    if (prev.duration_seconds == null) return null; // an old lift entry, before a type change
    return compareCardio(lift.value, prev);
  }
  const c = compareToLast(lift.value, prev);
  return { status: c.status, text: describeDiff(c, unit.value) };
});
const upcomingRecords = computed(() => wouldSetRecords(lift.value, priorEntries.value));
const NUDGE = { beat: "Beats last time", match: "Matches last time", below: "Below last time" };

/** The sets on the form, whichever mode it's in. */
const formSets = () =>
  mode.value === "sets" ? setRows.value : setsOf({ unit: unit.value, reps: null, ...quick() });
const wholeLift = (list: SetValues[]) =>
  list.length ? { ...summarizeSets(list), set_details: list } : { set_details: [] };

/** A superset's form is the round coming up: one set. It follows last time set by set while this
 *  time matches it; after a change (more weight, say), it repeats the set just done. */
function prefillRound() {
  const from = last.value;
  const before = from
    ? workingSets(setsOf(from)).map((s) =>
        makeSet(
          round(convert(s.weight, from.unit, unit.value)),
          measure.value,
          measure.value === "distance"
            ? round(convertDistance(s.distance ?? 0, from.unit, unit.value))
            : amountOf(s),
        ),
      )
    : [];
  const done = workingSets(setsSoFar.value);
  const same = done.every((s, i) => s.weight === before[i]?.weight && amountOf(s) === amountOf(before[i]!));
  const next = (same ? before[done.length] : undefined) ?? done.at(-1);
  weight.value = next?.weight ?? 0;
  amount.value = next ? amountOf(next) : DEFAULT_AMOUNT[measure.value];
  sets.value = 1;
  mode.value = "quick";
}

function prefill() {
  pillSet.value = null;
  if (superset.value !== null) return prefillRound();
  // Start from last time, so matching it is one tap and beating it is two.
  // Last time's mode wins: a per-set last time opens per set with the same sets, a quick one
  // opens quick. With no history, the mode from Settings applies (see `mode` above).
  const prev = last.value;
  if (cardio.value) {
    if (prev?.duration_seconds) {
      minutes.value = Math.floor(prev.duration_seconds / 60);
      seconds.value = prev.duration_seconds % 60;
    }
    distance.value = prev?.cardio_distance
      ? round(convertCardioDistance(prev.cardio_distance, prev.unit, unit.value))
      : NaN;
    return;
  }
  const field = AMOUNT_FIELD[measure.value];
  // A distance stays in the unit it was logged in, like the weight's, converted.
  const amountFrom = (x: SetValues | LogEntry) =>
    measure.value === "distance" ? round(convertDistance(x.distance ?? 0, prev!.unit, unit.value)) : (x[field] ?? 0);
  amount.value = DEFAULT_AMOUNT[measure.value];
  if (prev && prev.weight !== null && prev[field] != null && prev.sets !== null) {
    weight.value = round(convert(prev.weight, prev.unit, unit.value));
    amount.value = amountFrom(prev);
    sets.value = prev.sets;
    if (prev.set_details.length) {
      // Warm-ups repeat from one session to the next, so their type comes along; RPE and notes
      // were that day's and don't.
      setRows.value = prev.set_details.map((x) => ({
        ...makeSet(round(convert(x.weight, prev.unit, unit.value)), measure.value, amountFrom(x)),
        ...(x.kind ? { kind: x.kind } : {}),
      }));
      mode.value = "sets";
      return;
    }
    mode.value = "quick";
  }
  if (mode.value === "sets") {
    // Opening per set with nothing to copy: start with the quick defaults as rows.
    setRows.value = setsOf({ unit: unit.value, reps: null, ...quick() });
  }
}

// Steps missing = an offline copy saved before they existed (ExerciseSteps). Fetch again; on
// failure the note simply stays.
const retryingSteps = ref(false);
async function retrySteps() {
  retryingSteps.value = true;
  try {
    const fresh = await api.exercise(props.id);
    if (exercise.value && fresh.steps) exercise.value = { ...exercise.value, steps: fresh.steps, demo_flag: fresh.demo_flag };
  } catch {
    // still offline
  } finally {
    retryingSteps.value = false;
  }
}

onMounted(async () => {
  try {
    // Only the exercise blocks (loader); history loads behind a form you can already use.
    const [ex, history] = await Promise.all([track(api.exercise(props.id)), api.logs(props.id)]);
    exercise.value = ex;
    // Merge, don't replace: an entry logged while this was loading must stay, exactly once.
    logs.value = sortLogs(mergeById(logs.value, history));
    prefill();
  } catch (e) {
    error.value = (e as Error).message;
  }
  loadWorkout();
});

// A queued entry just synced: reload the history so it shows with its real id.
watch(
  () => outbox.version,
  async () => {
    loadWorkout();
    try {
      logs.value = sortLogs(mergeById(logs.value, await api.logs(props.id)));
    } catch {
      // Still flaky; the queued copy stays visible until the next sync.
    }
  },
);

// The same exercise can be next again, on its own after a superset: same screen, fresh form.
watch(superset, () => {
  confirmed.value = null;
  prefill();
});

async function save() {
  error.value = "";
  saving.value = true;
  // A growing entry keeps the records its earlier rounds set; only new ones get a celebration.
  const already = new Set(growing.value.flatMap((e) => records.value.get(e.id) ?? []));
  const newRecords = (entry: LogEntry) => {
    const set = records.value.get(entry.id)?.filter((k) => !already.has(k));
    return set?.length ? set : undefined;
  };
  try {
    const body = {
      ...(cardio.value
        ? cardioFields()
        : mode.value === "sets" || superset.value !== null
          ? { set_details: formSets().map((x) => ({ ...x })) }
          : quick()),
      // When it was lifted, not when it reaches the server (it may wait in the queue).
      performed_at: isToday.value ? new Date().toISOString() : atDay(logDay.value),
      client_id: newClientId(),
      ...(workoutId.value ? { workout_id: workoutId.value } : {}),
      ...(superset.value !== null ? { superset: superset.value } : {}),
    };
    let entry: LogEntry;
    try {
      // No signal at all: don't wait for a request that can't go anywhere.
      if (!navigator.onLine) throw new ApiError(0, "Offline");
      entry = await api.addLog(props.id, body);
    } catch (e) {
      if (!(e instanceof ApiError) || !isRetryable(e.status) || !session.user) throw e;
      // Keep it on the phone and send it when there's signal (see outbox.ts).
      enqueue({ client_id: body.client_id, user_id: session.user.id, exercise_id: props.id, unit: unit.value, body });
      const queued = pending.value.find((p) => p.client_id === body.client_id);
      const set = queued && newRecords(queued);
      if (set && queued) celebrate(set, queued, "Saved on this phone · syncs when you have signal");
      else showToast("Saved on this phone · syncs when you have signal");
      if (queued) afterLogged(queued);
      return;
    }
    logs.value = sortLogs(mergeById(logs.value, [entry]));
    // Counted right away, so Next is right before the run is fetched again.
    if (workout.value && exercise.value) {
      workout.value.entries = mergeById(workout.value.entries, [{ ...entry, exercise: exercise.value }]);
    }
    loadWorkout();
    const set = newRecords(entry);
    if (set) celebrate(set, entry);
    else showToast(isToday.value ? "Logged" : `Logged for ${formatDay(logDay.value)}`);
    afterLogged(entry);
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    saving.value = false;
  }
}

const pendingDelete = ref<LogEntry | null>(null);
const deleting = ref(false);

async function confirmDelete() {
  const entry = pendingDelete.value;
  if (!entry) return;
  if (isPending(entry)) {
    // Not on the server yet: just take it off the queue.
    remove((entry as LogEntry & { client_id: string }).client_id);
    pendingDelete.value = null;
    showToast("Deleted");
    return;
  }
  error.value = "";
  deleting.value = true;
  try {
    await api.deleteLog(entry.id);
    logs.value = logs.value.filter((l) => l.id !== entry.id);
    loadWorkout();
    showToast("Deleted");
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    deleting.value = false;
    pendingDelete.value = null;
  }
}

const editing = ref<LogEntry | null>(null);
const savingEdit = ref(false);

async function saveEdit(patch: EntryPatch) {
  const entry = editing.value;
  if (!entry) return;
  error.value = "";
  savingEdit.value = true;
  try {
    const updated = await api.updateLog(entry.id, patch);
    logs.value = sortLogs(logs.value.map((l) => (l.id === updated.id ? updated : l)));
    editing.value = null;
    loadWorkout();
    showToast("Saved");
  } catch (e) {
    error.value = (e as Error).message;
    editing.value = null;
  } finally {
    savingEdit.value = false;
  }
}

// Custom exercises only: edit the name/equipment/muscle, or delete it with its history.
const editingExercise = ref(false);
const exerciseBusy = ref(false);
const exerciseError = ref("");
const confirmingExerciseDelete = ref(false);

function openExerciseEdit() {
  exerciseError.value = "";
  editingExercise.value = true;
}

async function saveExercise(fields: ExerciseFields) {
  exerciseError.value = "";
  exerciseBusy.value = true;
  try {
    exercise.value = await api.updateExercise(props.id, fields);
    editingExercise.value = false;
    showToast("Saved");
  } catch (e) {
    if (needsPro(e)) {
      editingExercise.value = false;
      askPro("Editing all your custom exercises");
    } else exerciseError.value = (e as Error).message;
  } finally {
    exerciseBusy.value = false;
  }
}

async function deleteExercise() {
  exerciseBusy.value = true;
  try {
    await api.deleteExercise(props.id);
    router.replace("/");
  } catch (e) {
    error.value = (e as Error).message;
    confirmingExerciseDelete.value = false;
  } finally {
    exerciseBusy.value = false;
  }
}

let toastTimer: number | undefined;
function showToast(message: string) {
  toast.value = message;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toast.value = ""), 1800);
}

function celebrate(kinds: PRKind[], entry: LogEntry, note?: string) {
  toast.value = "";
  celebration.value = { records: recordText(kinds), lift: formatEntry(entry), note };
}

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
</script>

<template>
  <main>
    <header class="topbar">
      <BackButton />
      <h1>{{ exercise?.name ?? "…" }}</h1>
      <button
        v-if="exercise?.custom"
        type="button"
        class="btn btn-ghost"
        aria-label="Edit this custom exercise"
        @click="openExerciseEdit"
      >
        Edit
      </button>
    </header>
    <p v-if="exercise" class="muted sub">
      <template v-if="exercise.custom">Custom · </template>{{ exercise.equipment }} ·
      {{ exercise.muscle_group }}
    </p>
    <p v-if="exercise?.retired" class="muted retired">
      No longer in the exercise list. Your history is kept, and you can still log it here.
    </p>

    <div v-if="workoutId && workout" class="in-workout" aria-live="polite">
      <RouterLink :to="`/?day=${runDay}`" class="workout-link">
        <small class="muted">{{ roundText || "Routine" }}</small>
        <strong>{{ workout.name }}</strong>
      </RouterLink>
      <RouterLink
        v-if="nextElsewhere"
        :to="nextLink"
        class="btn btn-ghost next"
        replace
      >
        Next: {{ nextElsewhere.exercise.name }} ›
      </RouterLink>
      <RouterLink v-else-if="workout.routine_exercises.length && !nextInWorkout" :to="`/day/${runDay}`" class="btn btn-ghost next" replace>
        Done · see the day ›
      </RouterLink>
    </div>

    <ExerciseSteps
      v-if="exercise"
      :exercise-id="exercise.id"
      :flag="exercise.demo_flag"
      :name="exercise.name"
      :steps="exercise.steps"
      :custom="exercise.custom"
      :primary-muscles="exercise.primary_muscles"
      :secondary-muscles="exercise.secondary_muscles"
      :retrying="retryingSteps"
      @retry="retrySteps"
    />

    <section class="card last" aria-live="polite">
      <template v-if="last">
        <span class="muted">Last time · {{ relativeDay(last.performed_at) }}</span>
        <strong>{{ formatEntry(last) }}</strong>
        <small v-for="x in setExtras(last)" :key="x" class="muted set-extra">{{ x }}</small>
      </template>
      <span v-else-if="cardio" class="muted">No logs yet. Log your time, and how far you went if you like.</span>
      <span v-else class="muted">No logs yet. Your first entry sets the baseline.</span>
    </section>

    <section v-if="confirmed" class="card confirm" aria-label="Just logged" aria-live="polite">
      <span class="confirm-check" aria-hidden="true">✓</span>
      <div class="confirm-text">
        <small class="muted">Logged</small>
        <strong>{{ formatEntry(confirmed) }}</strong>
      </div>
      <div class="confirm-actions">
        <!-- In a superset the next exercise comes straight after, so it's the main button. -->
        <RouterLink v-if="superset !== null && nextElsewhere" :to="nextLink" class="btn btn-primary to-next" replace>
          Next: {{ nextElsewhere.exercise.name }}
        </RouterLink>
        <button
          type="button"
          class="btn"
          :class="{ 'btn-primary': superset === null || !nextElsewhere }"
          @click="logAnother"
        >
          Log another
        </button>
        <button
          v-if="!isPending(confirmed)"
          type="button"
          class="btn"
          @click="(editing = confirmed), (confirmed = null)"
        >
          Change
        </button>
      </div>
    </section>

    <form v-show="!confirmed" class="stack log-form" @submit.prevent="save">
      <template v-if="cardio">
        <div class="pair">
          <Stepper v-model="minutes" label="Minutes" :step="5" :max="1440" />
          <Stepper v-model="seconds" label="Seconds" :step="5" :max="59" />
        </div>
        <Stepper
          v-model="distance"
          :label="`Distance (${cardioDistanceUnit(unit)})`"
          :step="0.5"
          :max="MAX_CARDIO_DISTANCE"
          decimals
          optional
        />
        <p v-if="pace" class="muted pace">Pace <strong>{{ pace }}</strong></p>
      </template>
      <div v-else class="segmented" role="group" aria-label="How to log">
        <button type="button" :aria-pressed="mode === 'quick'" @click="switchMode('quick')">
          Quick
        </button>
        <button type="button" :aria-pressed="mode === 'sets'" @click="switchMode('sets')">
          Per set
        </button>
      </div>
      <template v-if="!cardio && mode === 'quick'">
        <Stepper
          v-model="weight"
          :label="weightLabel(unit, exercise)"
          :step="weightStep(unit)"
          :max="5000"
          decimals
        />
        <WeightPills :values="pillWeights" :current="weight" :unit="unit" @pick="pickWeight" />
        <div class="pair">
          <Stepper
            v-model="amount"
            :label="amountLabel(measure, unit)"
            :step="limits.step"
            :min="limits.min"
            :max="limits.max"
            :decimals="!limits.whole"
          />
          <Stepper v-model="sets" label="Sets" :min="1" :max="100" />
        </div>
      </template>
      <template v-else-if="!cardio">
        <SetsEditor
          v-model="setRows"
          :unit="unit"
          id-prefix="log"
          :measure="measure"
          :chosen="pillTarget"
          :weight-label="weightLabel(unit, exercise)"
          @choose="pillSet = $event"
        />
        <WeightPills
          :values="pillWeights"
          :current="pillCurrent"
          :unit="unit"
          :label="
            pillTarget === null
              ? `Quick-pick weight for every ${hasWarmups ? 'working ' : ''}set`
              : `Quick-pick weight for set ${pillTarget + 1}`
          "
          @pick="pickWeight"
        />
        <p v-if="pillWeights.length && setRows.length > 1" class="muted pill-hint">
          {{
            pillTarget === null
              ? `Fills every ${hasWarmups ? "working " : ""}set. Tap a set number to fill just that set.`
              : `Fills set ${pillTarget + 1}. Tap ${pillTarget + 1} again for every set.`
          }}
        </p>
      </template>
      <template v-if="platesShown">
        <button
          v-if="platesDisplay === 'line'"
          type="button"
          class="plates-line"
          :aria-label="pro ? `Plates: ${platesText}. Open the plate calculator` : 'Plate calculator (Pro)'"
          @click="openPlates"
        >
          <span class="muted">Plates</span>
          <strong v-if="pro">{{ platesText }}</strong>
          <span v-else class="muted">Per side and warm-ups · Pro</span>
          <span class="muted" aria-hidden="true">›</span>
        </button>
        <button v-else type="button" class="btn btn-block" @click="openPlates">
          Plates and warm-ups<span v-if="!pro" class="muted"> · Pro</span>
        </button>
      </template>
      <div
        v-if="comparison && formValid"
        class="nudge"
        :class="upcomingRecords.length ? 'pr' : comparison.status"
        aria-live="polite"
      >
        <strong>{{ upcomingRecords.length ? "New PR if you log this" : NUDGE[comparison.status] }}</strong>
        <span>{{ comparison.text }}</span>
        <span v-if="upcomingRecords.length">{{ recordText(upcomingRecords) }}</span>
      </div>
      <DateField id="log-day" v-model="logDay" label="Date">
        <button v-if="!isToday" type="button" class="btn btn-ghost" @click="logDay = today()">
          Today
        </button>
      </DateField>
      <button
        class="btn btn-primary btn-block"
        :disabled="saving || !logDay || !formValid"
      >
        {{ saving ? "Saving…" : isToday ? "Log it" : `Log for ${formatDay(logDay)}` }}
      </button>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
    </form>
    <!-- Outside the form, so it stays under the confirmation card: logging a set is when rest starts. -->
    <div v-if="!cardio && restHere" class="rest-slot">
      <RestTimer />
      <RestAlertHint />
    </div>
    <p v-else-if="!cardio && lastInRound" class="muted rest-later">
      Rest after {{ lastInRound.label }}, when the round is done.
    </p>

    <RouterLink
      v-if="logs.length"
      :to="`/exercise/${id}/progress`"
      class="btn btn-block"
      style="margin-top: 12px"
    >
      View progress chart
    </RouterLink>
    <!-- Confirmation card (Grant, 2026-12-04): once a set is logged, one tap home instead of ‹
         twice. Not in a workout: its banner already says where to go next. -->
    <RouterLink
      v-if="confirmed && !workoutId"
      to="/"
      class="btn btn-block"
      style="margin-top: 8px"
    >
      Back to Home
    </RouterLink>

    <template v-if="history.length">
      <h2>History</h2>
      <section v-for="group in history" :key="group.day" class="day">
        <h3 class="muted">{{ group.label }}</h3>
        <ul class="list">
          <li
            v-for="entry in group.entries"
            :key="entry.id"
            class="list-row"
            :class="{ 'just-logged': justLogged === entry.id }"
          >
            <button
              type="button"
              class="grow edit"
              :aria-label="isPending(entry) ? `${formatEntry(entry)}, waiting to sync` : `Edit ${formatEntry(entry)}`"
              :disabled="isPending(entry)"
              @click="editing = entry"
            >
              <span>
                <span v-if="records.get(entry.id)" class="tag">PR</span>{{ formatEntry(entry) }}
              </span>
              <small v-if="isPending(entry)" class="waiting">
                {{ time(entry.performed_at) }} · saved on this phone, waiting to sync
              </small>
              <small v-else-if="records.get(entry.id)">
                {{ time(entry.performed_at) }} · {{ recordText(records.get(entry.id)!) }}
              </small>
              <small v-else>{{ time(entry.performed_at) }} · tap to edit</small>
              <small v-for="x in setExtras(entry)" :key="x" class="set-extra">{{ x }}</small>
            </button>
            <button
              class="btn btn-ghost icon-btn"
              :aria-label="`Delete ${formatEntry(entry)}`"
              @click="pendingDelete = entry"
            >
              ×
            </button>
          </li>
        </ul>
      </section>
    </template>

    <ConfirmDialog
      :open="pendingDelete !== null"
      title="Delete this entry?"
      confirm-label="Delete"
      danger
      :busy="deleting"
      @confirm="confirmDelete"
      @cancel="pendingDelete = null"
    >
      <template v-if="pendingDelete">
        <strong class="entry">{{ formatEntry(pendingDelete) }}</strong>
        <span>{{ relativeDay(pendingDelete.performed_at) }}, {{ time(pendingDelete.performed_at) }}.</span>
        This can't be undone.
      </template>
    </ConfirmDialog>

    <EditEntryDialog
      :entry="editing"
      :exercise="exercise"
      :busy="savingEdit"
      @save="saveEdit"
      @cancel="editing = null"
    />

    <ExerciseFormDialog
      :open="editingExercise && !confirmingExerciseDelete"
      :exercise="exercise ?? null"
      :busy="exerciseBusy"
      :error="exerciseError"
      @save="saveExercise"
      @delete="confirmingExerciseDelete = true"
      @cancel="editingExercise = false"
    />
    <ConfirmDialog
      :open="confirmingExerciseDelete"
      :title="`Delete ${exercise?.name ?? 'this exercise'}?`"
      confirm-label="Delete"
      danger
      :busy="exerciseBusy"
      @confirm="deleteExercise"
      @cancel="confirmingExerciseDelete = false"
    >
      <template v-if="logs.length">
        This also deletes its {{ logs.length }} logged {{ logs.length === 1 ? "entry" : "entries" }}.
      </template>
      This can't be undone.
    </ConfirmDialog>

    <div v-if="toast" class="toast" role="status">
      {{ toast }}
    </div>
    <PrCelebration :celebration="celebration" @close="celebration = null" />
    <PlatesDialog
      v-if="platesShown"
      :open="platesOpen"
      :weight="platesWeight"
      :working="workingFor"
      :unit="unit"
      :can-add="warmupMode === 'add'"
      @add="addWarmups"
      @close="platesOpen = false"
    />
  </main>
</template>

<style scoped>
.pill-hint {
  margin: 6px 0 0;
  font-size: 0.85rem;
}
/* The plate calculator's live line (experiment plates-display "line"): a quiet row under the
   weight, the whole row a button into the calculator. */
.plates-line {
  display: flex;
  align-items: baseline;
  gap: 10px;
  width: 100%;
  min-height: 44px;
  padding: 8px 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: transparent;
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.plates-line strong {
  flex: 1;
  font-variant-numeric: tabular-nums;
}
.plates-line > span:nth-child(2) {
  flex: 1;
}
.sub {
  margin: -8px 0 16px;
}
.confirm {
  margin-top: 16px;
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 12px;
  align-items: center;
  border-color: var(--success);
}
.confirm-check {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--success);
  color: #fff;
  font-size: 1.3rem;
  font-weight: 700;
}
.confirm-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.confirm-text strong {
  font-size: 1.15rem;
  overflow-wrap: anywhere;
}
.confirm-actions {
  grid-column: 1 / -1;
  display: grid;
  grid-template-columns: 2fr 1fr;
  gap: 8px;
}
.to-next {
  grid-column: 1 / -1;
}
.rest-slot {
  margin-top: 12px;
}
.rest-later {
  margin: 12px 0 0;
  text-align: center;
  font-size: 0.9rem;
}
.rest-slot:empty {
  display: none;
}
.just-logged {
  animation: just-logged 2.2s ease-out;
}
@keyframes just-logged {
  from {
    background: color-mix(in srgb, var(--success) 35%, var(--surface));
  }
  to {
    background: var(--surface);
  }
}
@media (prefers-reduced-motion: reduce) {
  .just-logged {
    animation: none;
    outline: 2px solid var(--success);
    outline-offset: -2px;
  }
}
.in-workout {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: -6px 0 12px;
  padding: 6px 6px 6px 14px;
  border-radius: var(--radius);
  border: 1px solid var(--accent);
  background: var(--surface);
}
.workout-link {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  text-decoration: none;
  line-height: 1.2;
}
.workout-link small {
  font-size: 0.75rem;
}
.next {
  color: var(--accent);
  font-size: 0.9rem;
  min-height: 44px;
  padding: 0 10px;
  text-align: right;
}
.retired {
  margin: -8px 0 16px;
  font-size: 0.9rem;
}
.last {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.last strong {
  font-size: 1.25rem;
}
.set-extra {
  display: block;
  overflow-wrap: anywhere;
}
.pace {
  margin: 0;
  text-align: center;
}
.pace strong {
  color: var(--text);
  font-variant-numeric: tabular-nums;
}
.log-form {
  margin-top: 16px;
}
.pair {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}
.nudge {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px 14px;
  border-radius: var(--radius);
  border: 1px solid var(--border);
  background: var(--surface);
  font-size: 0.9rem;
  color: var(--text-muted);
}
.nudge strong {
  color: var(--text);
  font-size: 1rem;
}
.nudge.beat strong {
  color: var(--success);
}
.nudge.pr {
  border-color: var(--accent);
}
.nudge.pr strong {
  color: var(--accent);
}
.entry {
  display: block;
  color: var(--text);
  font-size: 1.1rem;
  margin-bottom: 2px;
}
.edit {
  all: unset;
  cursor: pointer;
  flex: 1;
  min-width: 0;
  min-height: 44px;
  display: flex;
  flex-direction: column;
  justify-content: center;
}
.edit:disabled {
  cursor: default;
}
.waiting {
  color: var(--accent);
}
.edit:focus-visible {
  outline: 3px solid var(--accent);
  outline-offset: 2px;
  border-radius: 6px;
}
.day h3 {
  font-size: 0.9rem;
  margin: 12px 0 6px;
}
</style>
