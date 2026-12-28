// Reads a log exported from Strong, Hevy or FitNotes. Everything here happens on the phone: it
// knows the time zone (the files don't say), and the file itself is never sent anywhere.
//
// Columns are found by name, never by position, and the separator is detected: Strong alone has
// two layouts. Rows are grouped into one entry per exercise per workout, as PumpMap logs them.
import {
  AMOUNT_FIELD,
  convertCardioDistance,
  convertDistance,
  MAX_CARDIO_DISTANCE,
  validAmount,
  type Measure,
  type SetKind,
  type SetValues,
  type Unit,
} from "./lifting";

export type ImportSource = "strong" | "hevy" | "fitnotes";
export const SOURCE_NAMES: Record<ImportSource, string> = { strong: "Strong", hevy: "Hevy", fitnotes: "FitNotes" };

/** What an exercise's entries hold: its measure, or cardio (one total time). */
export type Kind = Measure | "cardio";

/** What a file can't be read for, in words to show. */
export class ImportFileError extends Error {}

type LengthUnit = "m" | "km" | "yd" | "mi" | "ft";
const METERS: Record<LengthUnit, number> = { m: 1, km: 1000, yd: 0.9144, mi: 1609.344, ft: 0.3048 };

/** A set as the file has it. */
export interface FileSet {
  weight: number;
  /** null: the file doesn't say (Strong's older layout, or a FitNotes row with no weight). */
  unit: Unit | null;
  reps: number;
  seconds: number;
  /** `unit` null: km or miles, whichever goes with the weights. */
  distance: { value: number; unit: LengthUnit | null };
  kind: SetKind | null;
  rpe: number | null;
  note: string | null;
}

export interface FileEntry {
  /** The file's own local time, "2025-06-30T19:56:00", or just the day for FitNotes. */
  when: string;
  name: string;
  sets: FileSet[];
}

export interface ParsedFile {
  source: ImportSource;
  entries: FileEntry[];
  /** The weights' unit has to be asked for. */
  needsUnit: boolean;
  /** Rows left out because their date or exercise couldn't be read. */
  unreadable: number;
  /** FitNotes' category per exercise ("Chest", "Biceps"), if it has them. */
  categories: Map<string, string>;
}

// ---------------------------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------------------------

/** Rows of fields. Quoted fields may hold separators, line breaks and doubled quotes. */
export function parseCsv(text: string): string[][] {
  const s = text.replace(/^\uFEFF/, "");
  const header = s.slice(0, s.search(/\r?\n|$/)).replace(/"[^"]*"/g, "");
  const count = (sep: string) => header.split(sep).length;
  const separator = [",", ";", "\t"].reduce((best, sep) => (count(sep) > count(best) ? sep : best));
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const endRow = () => {
    row.push(field);
    field = "";
    if (row.some((f) => f !== "")) rows.push(row);
    row = [];
  };
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (quoted) {
      if (c !== '"') field += c;
      else if (s[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === separator) {
      row.push(field);
      field = "";
    } else if (c === "\n") endRow();
    else if (c !== "\r") field += c;
  }
  endRow();
  return rows;
}

/** "60", "47.5", "47,5" or "1,047.5"; 0 when empty or not a number. */
export function toNumber(text: string | undefined): number {
  let t = (text ?? "").trim();
  if (t.includes(",")) t = t.includes(".") ? t.replace(/,/g, "") : t.replace(",", ".");
  const n = t === "" ? 0 : Number(t);
  return Number.isFinite(n) ? n : 0;
}

/** "0:10:00", "10:00" or plain seconds. */
export function toSeconds(text: string | undefined): number {
  const t = (text ?? "").trim();
  if (!t.includes(":")) return toNumber(t);
  return t.split(":").reduce((total, part) => total * 60 + toNumber(part), 0);
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const pad = (n: number) => String(n).padStart(2, "0");

/** A file's date as "YYYY-MM-DDTHH:MM:SS" (or "YYYY-MM-DD" with no time), or null. Reads
 * "2025-02-24 15:10:32" (Strong, FitNotes) and "30 Jun 2025, 19:56" (Hevy). */
export function readDate(text: string | undefined): string | null {
  const t = (text ?? "").trim();
  let parts: number[];
  let hasTime = true;
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(t);
  const words = /^(\d{1,2}) (\p{L}{3})\p{L}*\.? (\d{4}),? (\d{1,2}):(\d{2})$/u.exec(t);
  if (iso) {
    parts = iso.slice(1, 7).map((p) => Number(p ?? 0));
    hasTime = iso[4] !== undefined;
  } else if (words) {
    const month = MONTHS.indexOf(words[2]!.toLowerCase()) + 1;
    parts = [Number(words[3]), month, Number(words[1]), Number(words[4]), Number(words[5]), 0];
  } else return null;
  const [y, m, d, h, min, s] = parts as [number, number, number, number, number, number];
  // A real calendar day and time (no 31 February, no 25:00).
  const real = new Date(Date.UTC(y, m - 1, d));
  if (y < 1970 || real.getUTCMonth() !== m - 1 || real.getUTCDate() !== d || h > 23 || min > 59 || s > 59) return null;
  const day = `${y}-${pad(m)}-${pad(d)}`;
  return hasTime ? `${day}T${pad(h)}:${pad(min)}:${pad(s)}` : day;
}

/** The moment that was on this phone's clock; noon for a day with no time (now, if that's still to come today). */
export function momentOf(when: string, now = new Date()): Date {
  if (when.includes("T")) return new Date(when);
  const noon = new Date(`${when}T12:00:00`);
  const sameDay = noon.toDateString() === now.toDateString();
  return sameDay && noon > now ? now : noon;
}

// ---------------------------------------------------------------------------------------------
// The three apps
// ---------------------------------------------------------------------------------------------

type Row = Map<string, string>;

function weightUnit(text: string): Unit | null {
  if (/lb|pound/i.test(text)) return "lb";
  return /kg|kilo/i.test(text) ? "kg" : null;
}

function lengthUnit(text: string): LengthUnit | null {
  const t = text.trim().toLowerCase();
  if (/^(km|kilomet)/.test(t)) return "km";
  if (/^mi/.test(t)) return "mi";
  if (/^(yd|yard)/.test(t)) return "yd";
  if (/^(ft|feet|foot)/.test(t)) return "ft";
  return /^m/.test(t) ? "m" : null;
}

const inParens = (header: string) => /\(([^)]*)\)/.exec(header)?.[1] ?? "";

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Hevy keeps kilograms and converts them for an lb export, so 47.5 lb comes out as 47.51.
 * Puts back a hundredth's difference from a quarter of a pound; 61.73 (28 kg) stays. */
function hevyPounds(weight: number): number {
  const quarter = Math.round(weight * 4) / 4;
  return Math.abs(weight - quarter) < 0.015 ? quarter : weight;
}

function rpeOf(text: string | undefined): number | null {
  const n = Math.round(toNumber(text) * 2) / 2;
  return n >= 1 && n <= 10 ? n : null;
}

const noteOf = (text: string | undefined) => (text ?? "").trim().slice(0, 200).trim() || null;

/** One row as (when, name, set), "skip" for a row that isn't a set, or null when it can't be read. */
type ReadRow = (row: Row) => { when: string | null; name: string; set: FileSet; noteOnly?: boolean } | "skip";

const HEVY_KINDS: Record<string, SetKind> = {
  warmup: "warmup",
  warm_up: "warmup",
  dropset: "drop",
  drop_set: "drop",
  drop: "drop",
  failure: "failure",
};
const STRONG_KINDS: Record<string, SetKind> = { W: "warmup", D: "drop", F: "failure" };

function hevy(headers: string[]): ReadRow {
  const weight = headers.find((h) => h.startsWith("weight")) ?? "";
  const distance = headers.find((h) => h.startsWith("distance")) ?? "";
  const unit = weightUnit(weight);
  const length = lengthUnit(distance.replace("distance_", ""));
  return (row) => {
    const w = toNumber(row.get(weight));
    return {
      when: readDate(row.get("start_time")),
      name: row.get("exercise_title") ?? "",
      set: {
        weight: unit === "lb" ? hevyPounds(w) : w,
        unit,
        reps: toNumber(row.get("reps")),
        seconds: toNumber(row.get("duration_seconds")),
        distance: { value: toNumber(row.get(distance)), unit: length },
        kind: HEVY_KINDS[row.get("set_type") ?? ""] ?? null,
        rpe: rpeOf(row.get("rpe")),
        // The exercise's note, repeated on each of its rows; it's kept once, on the first set.
        note: noteOf(row.get("exercise_notes")),
      },
    };
  };
}

function strong(headers: string[]): ReadRow {
  const weight = headers.find((h) => h.startsWith("weight")) ?? "";
  const distance = headers.find((h) => h.startsWith("distance")) ?? "";
  const unit = weightUnit(inParens(weight));
  const length = lengthUnit(inParens(distance));
  return (row) => {
    const order = (row.get("set order") ?? "").trim();
    // Rest timers get rows of their own, in some files nearly half of them.
    if (/^rest/i.test(order)) return "skip";
    return {
      when: readDate(row.get("date")),
      name: row.get("exercise name") ?? "",
      noteOnly: /^note/i.test(order),
      set: {
        weight: toNumber(row.get(weight)),
        unit,
        reps: toNumber(row.get("reps")),
        seconds: toNumber(row.get("seconds")),
        distance: { value: toNumber(row.get(distance)), unit: length },
        kind: STRONG_KINDS[order.toUpperCase()] ?? null,
        rpe: rpeOf(row.get("rpe")),
        note: noteOf(row.get("notes")),
      },
    };
  };
}

function fitnotes(headers: string[]): ReadRow {
  const weight = headers.find((h) => h.startsWith("weight") && h !== "weight unit") ?? "";
  return (row) => ({
    when: readDate(row.get("date")),
    name: row.get("exercise") ?? "",
    set: {
      weight: toNumber(row.get(weight)),
      unit: weightUnit(row.get("weight unit") || inParens(weight)),
      reps: toNumber(row.get("reps")),
      seconds: toSeconds(row.get("time")),
      distance: { value: toNumber(row.get("distance")), unit: lengthUnit(row.get("distance unit") ?? "") },
      kind: null,
      rpe: null,
      note: noteOf(row.get("comment")),
    },
  });
}

function detect(headers: string[]): ImportSource | null {
  const has = (...names: string[]) => names.every((n) => headers.includes(n));
  if (has("exercise_title", "start_time", "set_index")) return "hevy";
  if (has("exercise name", "set order", "date")) return "strong";
  if (has("exercise", "date", "category", "reps")) return "fitnotes";
  return null;
}

/** Reads an exported file. Throws ImportFileError, in words to show, when it isn't one. */
export function parseFile(text: string): ParsedFile {
  const [head, ...body] = parseCsv(text);
  const headers = (head ?? []).map((h) => h.trim().toLowerCase());
  const source = detect(headers);
  if (!source) {
    throw new ImportFileError("That doesn't look like a workout export from Strong, Hevy or FitNotes. Pick the CSV file the app made.");
  }
  const read = { strong, hevy, fitnotes }[source](headers);
  const entries = new Map<string, FileEntry>();
  const categories = new Map<string, string>();
  let unreadable = 0;
  for (const fields of body) {
    const row: Row = new Map(headers.map((h, i) => [h, fields[i] ?? ""]));
    const got = read(row);
    if (got === "skip") continue;
    const name = got.name.replace(/\s+/g, " ").trim();
    if (!got.when || !name) {
      unreadable++;
      continue;
    }
    if (row.get("category")) categories.set(name, row.get("category")!);
    const key = `${got.when}|${name}`;
    const entry = entries.get(key) ?? { when: got.when, name, sets: [] };
    entries.set(key, entry);
    if (got.noteOnly) {
      // Strong's row for an exercise's note: it goes on the first set.
      if (entry.sets[0]) entry.sets[0].note ??= got.set.note;
      continue;
    }
    if (source === "hevy" && entry.sets.length) got.set.note = null;
    entry.sets.push(got.set);
  }
  const found = [...entries.values()].filter((e) => e.sets.length);
  if (!found.length) throw new ImportFileError("There are no workouts in that file.");
  // Oldest first, so what's saved so far is always a complete stretch of history.
  found.sort((a, b) => (a.when < b.when ? -1 : a.when > b.when ? 1 : 0));
  const needsUnit = source === "strong" && found.some((e) => e.sets.some((s) => s.unit === null));
  return { source, entries: found, needsUnit, unreadable, categories };
}

// ---------------------------------------------------------------------------------------------
// Entries to send
// ---------------------------------------------------------------------------------------------

/** What an exercise in the file becomes: its place in the list sent along, and what it logs. */
export interface Target {
  index: number;
  kind: Kind;
  assisted?: boolean;
}

/** POST /api/imports/{id}/rows, one entry (schemas.py ImportEntry). */
export type ImportEntry = { key: string; exercise: number; unit: Unit; performed_at: string } & (
  | { set_details: SetValues[] }
  | ({ weight: number; sets: number } & { reps?: number; seconds?: number; distance?: number })
  | { duration_seconds: number; cardio_distance?: number }
);

export interface Built {
  entries: ImportEntry[];
  sets: number;
  /** Sets that can't be kept, per exercise name in the file: no reps, out of range, or still to come. */
  lost: Map<string, number>;
}

const MAX_SETS = 100;

/** Meters, given the unit the weights are in when the file has no length unit. */
const metersOf = (d: FileSet["distance"], unit: Unit) =>
  d.value * METERS[d.unit ?? (unit === "kg" ? "km" : "mi")];

/** A set as PumpMap logs it for this kind of exercise, or null when it has nothing to keep. */
export function toSet(s: FileSet, kind: Measure, unit: Unit, assisted = false): SetValues | null {
  // Some apps write an assist as a negative weight.
  const weight = round2(assisted ? Math.abs(s.weight) : s.weight);
  const amount =
    kind === "reps"
      ? s.reps
      : kind === "time"
        ? Math.round(s.seconds)
        : round2(convertDistance(metersOf(s.distance, unit), "kg", unit));
  if (!(weight >= 0 && weight <= 5000) || !validAmount(kind, amount)) return null;
  const set: SetValues = { weight, [AMOUNT_FIELD[kind]]: amount };
  if (s.kind) set.kind = s.kind;
  if (s.rpe !== null) set.rpe = s.rpe;
  if (s.note) set.note = s.note;
  return set;
}

/** Identical sets with nothing else to say are a quick entry, as if logged that way here. */
function lift(sets: SetValues[], kind: Measure) {
  const [first] = sets as [SetValues];
  const field = AMOUNT_FIELD[kind];
  const plain = sets.every(
    (s) => !s.kind && s.rpe == null && !s.note && s.weight === first.weight && s[field] === first[field],
  );
  return plain ? { weight: first.weight, [field]: first[field]!, sets: sets.length } : { set_details: sets };
}

function cardio(sets: FileSet[], unit: Unit) {
  const seconds = Math.round(sets.reduce((sum, s) => sum + s.seconds, 0));
  const km = sets.reduce((sum, s) => sum + metersOf(s.distance, unit), 0) / 1000;
  const distance = round2(convertCardioDistance(km, "kg", unit));
  return {
    duration_seconds: seconds,
    ...(distance > 0 && distance <= MAX_CARDIO_DISTANCE ? { cardio_distance: distance } : {}),
  };
}

/**
 * The file as entries to send. `unit` is the answer to "lb or kg?" (or the person's own unit),
 * used where the file doesn't say. Exercises without a target are left out.
 *
 * `key` names an entry within its app and must never change for the same workout: the API makes
 * the entry's id from it, which is why importing a file twice adds nothing.
 */
export function buildEntries(file: ParsedFile, targets: Map<string, Target>, unit: Unit, now = new Date()): Built {
  const built: Built = { entries: [], sets: 0, lost: new Map() };
  for (const e of file.entries) {
    const target = targets.get(e.name);
    if (!target) continue;
    const at = momentOf(e.when, now);
    const lose = (n: number) => n && built.lost.set(e.name, (built.lost.get(e.name) ?? 0) + n);
    if (at > now) {
      lose(e.sets.length);
      continue;
    }
    let part = 0;
    const add = (body: ReturnType<typeof lift> | ReturnType<typeof cardio>, sets: number, u: Unit) => {
      built.entries.push({
        key: `${e.when}|${e.name.slice(0, 200)}|${part++}`,
        exercise: target.index,
        unit: u,
        performed_at: at.toISOString(),
        ...body,
      } as ImportEntry);
      built.sets += sets;
    };
    // An entry has one unit. FitNotes can switch from one row to the next.
    for (const u of new Set(e.sets.map((s) => s.unit ?? unit))) {
      const all = e.sets.filter((s) => (s.unit ?? unit) === u);
      if (target.kind === "cardio") {
        const timed = all.filter((s) => s.seconds >= 1);
        lose(all.length - timed.length);
        const body = cardio(timed, u);
        if (body.duration_seconds > 86_400) lose(timed.length);
        else if (timed.length) add(body, timed.length, u);
        continue;
      }
      const kind = target.kind;
      const kept = all.map((s) => toSet(s, kind, u, target.assisted)).filter((s) => s !== null);
      lose(all.length - kept.length);
      for (let i = 0; i < kept.length; i += MAX_SETS) {
        const some = kept.slice(i, i + MAX_SETS);
        add(lift(some, kind), some.length, u);
      }
    }
  }
  return built;
}
