// Turns the choices made on the import screen into a request, sends it in pieces and watches it
// being saved (backend/app/routers/imports.py).
import { ApiError, type Exercise, type ExerciseFields, type ImportStatus } from "./api";
import { buildEntries, SOURCE_NAMES, type Built, type ImportEntry, type ImportSource, type ParsedFile, type Target } from "./import-file";
import { customFor, kindOf, type FileExercise } from "./import-match";
import type { Unit } from "./lifting";

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** What one name in the file becomes. */
export type Choice =
  | { type: "match"; exercise: Exercise }
  | { type: "custom"; fields: ExerciseFields }
  | { type: "skip" };

export type ImportExercise = { id: number } | { create: ExerciseFields };

export interface Plan extends Built {
  exercises: ImportExercise[];
}

// The API's limits (schemas.py).
export const MAX_ENTRIES = 20_000;
const MAX_EXERCISES = 1000;
const CHUNK = 500;

/** The first guess for every name: the exercise it means, or a new custom one. */
export function firstChoices(
  found: FileExercise[],
  match: (x: FileExercise) => Exercise | null,
  exercises: Exercise[],
  source: ImportSource,
): Map<string, Choice> {
  const mine = new Set(exercises.filter((e) => e.custom).map((e) => e.name.toLowerCase()));
  return new Map(
    found.map((x): [string, Choice] => {
      const exercise = match(x);
      if (exercise) return [x.name, { type: "match", exercise }];
      const fields = customFor(x);
      // One of theirs already has the name but logs something else (a match would have used it).
      if (mine.has(fields.name.toLowerCase())) fields.name = `${fields.name.slice(0, 68)} (${SOURCE_NAMES[source]})`;
      return [x.name, { type: "custom", fields }];
    }),
  );
}

/** What will be sent. Exercises with nothing to log aren't. */
export function planImport(file: ParsedFile, choices: Map<string, Choice>, unit: Unit, now = new Date()): Plan {
  const all: ImportExercise[] = [];
  const targets = new Map<string, Target>();
  for (const [name, c] of choices) {
    if (c.type === "skip") continue;
    const target = c.type === "match" ? c.exercise : c.fields;
    targets.set(name, { index: all.length, kind: kindOf(target), assisted: target.assisted });
    all.push(c.type === "match" ? { id: c.exercise.id } : { create: c.fields });
  }
  const built = buildEntries(file, targets, unit, now);
  const used = [...new Set(built.entries.map((e) => e.exercise))].sort((a, b) => a - b);
  const place = new Map(used.map((old, i) => [old, i]));
  return {
    ...built,
    entries: built.entries.map((e) => ({ ...e, exercise: place.get(e.exercise)! })),
    exercises: used.map((i) => all[i]!),
  };
}

export const tooBig = (plan: Plan) => plan.entries.length > MAX_ENTRIES || plan.exercises.length > MAX_EXERCISES;

export interface ImportApi {
  createImport(body: { source: ImportSource; total: number; exercises: ImportExercise[] }): Promise<ImportStatus>;
  sendImportRows(id: number, start: number, entries: ImportEntry[]): Promise<void>;
  saveImport(id: number): Promise<ImportStatus>;
  importStatus(id: number): Promise<ImportStatus>;
}

/** Tries again when the signal drops or the server is busy: every one of these is safe to repeat. */
async function steady<T>(work: () => Promise<T>, pause: (ms: number) => Promise<void>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await work();
    } catch (e) {
      const passing = e instanceof ApiError && (e.status === 0 || e.status === 429 || e.status >= 500);
      if (!passing || attempt === 4) throw e;
      await pause(attempt * 1500);
    }
  }
}

/** Sends the entries and asks for them to be saved. `progress` gets how many have been sent. */
export async function sendImport(
  api: ImportApi,
  source: ImportSource,
  plan: Plan,
  progress: (sent: number) => void,
  pause = wait,
): Promise<ImportStatus> {
  const { id } = await api.createImport({ source, total: plan.entries.length, exercises: plan.exercises });
  for (let start = 0; start < plan.entries.length; start += CHUNK) {
    const some = plan.entries.slice(start, start + CHUNK);
    await steady(() => api.sendImportRows(id, start, some), pause);
    progress(start + some.length);
  }
  return steady(() => api.saveImport(id), pause);
}

/** Checks each second until it's saved. With no progress for 15 seconds it asks the API to carry
 * on, in case the background job was lost. Stops quietly once `stopped()`. */
export async function watchImport(
  api: ImportApi,
  imp: ImportStatus,
  progress: (imp: ImportStatus) => void,
  stopped: () => boolean,
  pause = wait,
): Promise<ImportStatus> {
  let quiet = 0;
  while (imp.status === "saving" && !stopped()) {
    await pause(1000);
    const next = await steady(() => (quiet >= 15 ? api.saveImport(imp.id) : api.importStatus(imp.id)), pause);
    quiet = next.saved > imp.saved || quiet >= 15 ? 0 : quiet + 1;
    imp = next;
    progress(imp);
  }
  return imp;
}
