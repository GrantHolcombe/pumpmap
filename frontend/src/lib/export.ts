// Settings > Download my log: the API's export (GET /api/me/export, JSON) turned into a CSV on
// the phone, one row per set, with dates and times in the phone's time zone (daylight saving
// included), so it opens straight into a spreadsheet.

export interface ExportedEntry {
  performed_at: string;
  exercise: string;
  equipment: string;
  muscle_group: string;
  primary_muscles?: string[];
  secondary_muscles?: string[];
  workout: string | null;
  unit: "lb" | "kg";
  weight: number | null;
  reps: number | null;
  /** A hold's seconds or a carry's distance (per set), instead of reps; or how far cardio went. */
  seconds?: number | null;
  distance?: number | null;
  distance_unit?: "m" | "yd" | "km" | "mi" | null;
  sets: number | null;
  duration_seconds: number | null;
  set_details: {
    weight: number;
    reps?: number | null;
    seconds?: number | null;
    distance?: number | null;
    kind?: "warmup" | "drop" | "failure" | null;
    rpe?: number | null;
    note?: string | null;
  }[];
}

export interface AccountExport {
  exported_at: string;
  account: { email: string; created_at: string; unit: string; body_shape: string; plan: string };
  /** What's kept about each passkey (not its key). */
  passkeys: { name: string; created_at: string; last_used_at: string | null }[];
  /** Devices with the locked-phone rest alert on. */
  rest_alert_devices?: { turned_on_at: string }[];
  /** Beta testers' "This animation needs review". */
  demo_flags?: {
    exercise: string;
    note: string | null;
    view: string;
    app_version: string;
    flagged_at: string;
    resolved_at: string | null;
  }[];
  /** "Request a demo" on exercises without one. */
  demo_requests?: { exercise: string; requested_at: string }[];
  custom_exercises: {
    name: string;
    equipment: string;
    muscle_group: string;
    primary_muscles?: string[];
    secondary_muscles?: string[];
    measure?: string;
    imported_from?: string | null;
  }[];
  routines: {
    name: string;
    exercises: string[];
    from_shared_link: boolean;
    shared_links: { created_at: string; turned_off_at: string | null; times_added: number }[];
  }[];
  entries: ExportedEntry[];
  /** Health data, only while body stats are on (null when off). */
  body_stats: {
    consented_at: string;
    consent_version: number;
    measurements: ExportedBodyStat[];
  } | null;
}

export interface ExportedBodyStat {
  measured_at: string;
  kind: "weight" | "body_fat" | "height";
  value: number;
  unit: string;
}

export const CSV_HEADER = [
  "Date",
  "Time",
  "Exercise",
  "Muscle group",
  "Equipment",
  "Workout",
  "Set",
  "Weight",
  "Unit",
  "Reps",
  "Duration (seconds)",
  // Added with set types (2026-12-15), at the end so older spreadsheets keep their columns.
  "Set type",
  "RPE",
  "Note",
  // Holds and carries (2026-12-15; cardio's distance too, 2026-12-23), at the end for the same reason.
  "Hold (seconds)",
  "Distance",
  "Distance unit",
];

const KIND_NAMES = { warmup: "Warm-up", drop: "Drop set", failure: "To failure" };

type Cell = string | number | null;

/** One CSV field. Quotes what needs it, and stops a spreadsheet from running a custom exercise
 *  or workout name that starts like a formula (=, +, -, @). */
export function csvField(value: Cell): string {
  if (value === null) return "";
  let text = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Date (YYYY-MM-DD) and 24-hour time (HH:MM) in a time zone. */
export function localParts(iso: string, timeZone?: string): [string, string] {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date(iso))
      .map((p) => [p.type, p.value]),
  );
  return [`${parts.year}-${parts.month}-${parts.day}`, `${parts.hour}:${parts.minute}`];
}

/** The rows for one entry: a row per set (a quick 3×8 is three rows), or one row for cardio. */
export function entryRows(entry: ExportedEntry, timeZone?: string): Cell[][] {
  const [date, time] = localParts(entry.performed_at, timeZone);
  const start = [date, time, entry.exercise, entry.muscle_group, entry.equipment, entry.workout];
  if (entry.duration_seconds !== null) {
    const distance = [entry.distance ?? null, entry.distance_unit ?? null];
    return [[...start, null, null, null, null, entry.duration_seconds, null, null, null, null, ...distance]];
  }
  const sets = entry.set_details.length
    ? entry.set_details
    : Array.from({ length: entry.sets ?? 1 }, () => ({
        weight: entry.weight ?? 0,
        reps: entry.reps,
        seconds: entry.seconds,
        distance: entry.distance,
      }));
  // Carries: meters with kg, yards with lb (the API says which; older exports don't have it).
  const distanceUnit = entry.distance_unit ?? (entry.unit === "kg" ? "m" : "yd");
  return sets.map((set: ExportedEntry["set_details"][number], i) => [
    ...start,
    i + 1,
    set.weight,
    entry.unit,
    set.reps ?? null,
    null,
    set.kind ? KIND_NAMES[set.kind] : null,
    set.rpe ?? null,
    set.note ?? null,
    set.seconds ?? null,
    set.distance ?? null,
    set.distance != null ? distanceUnit : null,
  ]);
}

/** CRLF and a byte-order mark, so Excel reads it as UTF-8 (accents in exercise names). */
function toCsv(rows: Cell[][]): string {
  return "﻿" + rows.map((row) => row.map(csvField).join(",")).join("\r\n") + "\r\n";
}

export function logCsv(entries: ExportedEntry[], timeZone?: string): string {
  return toCsv([CSV_HEADER, ...entries.flatMap((e) => entryRows(e, timeZone))]);
}

export function exportFileName(now = new Date(), what = "log"): string {
  return `pumpmap-${what}-${localParts(now.toISOString())[0]}.csv`;
}

export const BODY_CSV_HEADER = ["Date", "Time", "Measurement", "Value", "Unit"];
const BODY_LABELS = { weight: "Weight", body_fat: "Body fat", height: "Height" };

/** Settings > Download body stats: one row per measurement, in the unit it was entered in. */
export function bodyStatsCsv(stats: ExportedBodyStat[], timeZone?: string): string {
  return toCsv([
    BODY_CSV_HEADER,
    ...stats.map((s) => [...localParts(s.measured_at, timeZone), BODY_LABELS[s.kind], s.value, s.unit]),
  ]);
}

/** Hands the file to the person: the share sheet on a phone (Save to Files, AirDrop, email),
 *  a normal download elsewhere. Blob downloads don't work in an installed iPhone app. */
export async function saveFile(name: string, text: string, preferShare: boolean): Promise<void> {
  const file = new File([text], name, { type: "text/csv" });
  if (preferShare && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (e) {
      if ((e as Error).name === "AbortError") return; // closed the share sheet
    }
  }
  const url = URL.createObjectURL(file);
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
