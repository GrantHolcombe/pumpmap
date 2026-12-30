// The shared exercise list (components/ExerciseBrowser.vue): search ranking, Favorites and
// the collapsed muscle-group sections. Pure functions, so the catalog import can add a ranking tier
// (our own exercises before imported ones), and abbreviations (RDL, OHP) expand before matching.
import { matches } from "./lifting";

export interface ListExercise {
  id: number;
  name: string;
  equipment: string;
  muscle_group: string;
  custom: boolean;
  /** Entries this user has logged against it (GET /api/exercises). */
  logged?: number;
  /** On how many of the last 90 days they logged it. */
  days?: number;
  /** Added by the free-exercise-db import. */
  imported?: boolean;
}

/** Ranking key: our own exercises (and your custom ones) before imported ones on the same match,
 * so "curl" offers Barbell Curl before the dataset's long tail. */
export const oursFirst: RankKey = (e) => (e.imported ? 1 : 0);

/** The filter chip that shows only your own exercises (not an equipment type). */
export const CUSTOM = "Custom";

/** Passes the equipment chip: none chosen, Custom for your own, or that equipment. */
export function passesChip(e: ListExercise, chip: string | null): boolean {
  return !chip || (chip === CUSTOM ? e.custom : e.equipment === chip);
}

/** The chips to offer: Custom first once you have one, then each equipment type A–Z. */
export function chipsFor(exercises: ListExercise[]): string[] {
  const types = [...new Set(exercises.map((e) => e.equipment))].sort();
  return exercises.some((e) => e.custom) ? [CUSTOM, ...types] : types;
}

const norm = (s: string) => s.toLowerCase().replace(/-/g, " ").replace(/\s+/g, " ").trim();

/**
 * Gym shorthand people type for a whole name or an equipment type. A query word that is exactly
 * one of these is also searched as the words it stands for, so "RDL" ranks Romanian Deadlift as an
 * exact match and "db bench" finds Dumbbell Bench Press. Every phrase must still match a catalog
 * name (exercise-list.test.ts checks), so a rename can't quietly break one.
 */
export const ABBREVIATIONS: Record<string, string> = {
  bb: "barbell",
  bp: "bench press",
  bs: "back squat",
  bss: "bulgarian split squat",
  "c&j": "clean and jerk",
  cgbp: "close grip bench press",
  cj: "clean and jerk",
  db: "dumbbell",
  dl: "deadlift",
  fs: "front squat",
  ghd: "glute ham",
  ghr: "glute ham raise",
  hspu: "handstand push up",
  kb: "kettlebell",
  ohp: "overhead press",
  ohs: "overhead squat",
  rdl: "romanian deadlift",
  rfess: "bulgarian split squat",
  sa: "single arm",
  sl: "single leg",
  sldl: "stiff legged deadlift",
  tgu: "turkish get up",
};

/** The query with each abbreviation spelled out, or null when it has none. */
export function expandQuery(query: string): string | null {
  const words = norm(query).split(" ");
  if (!words.some((w) => w in ABBREVIATIONS)) return null;
  return words.map((w) => ABBREVIATIONS[w] ?? w).join(" ");
}

function tierOf(query: string, e: ListExercise): number | null {
  const q = norm(query);
  if (!q) return null;
  const name = norm(e.name);
  if (name === q) return 0;
  if (name.startsWith(q)) return 1;
  if (name.includes(q)) return 2;
  return matches(query, e) ? 3 : null;
}

/**
 * How well a name answers the query: 0 exact, 1 starts with it, 2 contains it, 3 matches some other
 * way (words in any order, equipment, muscle group, aliases), or null for no match. Abbreviations
 * count as the words they stand for; the query as typed still counts too (a custom "My RDL").
 */
export function matchTier(query: string, e: ListExercise): number | null {
  const expanded = expandQuery(query);
  // As typed, an abbreviation counts only as a whole word of the name, so "rdl" skips Hurdle Hop.
  const nameWords = new Set(norm(e.name).split(" "));
  const whole = norm(query)
    .split(" ")
    .every((w) => !(w in ABBREVIATIONS) || nameWords.has(w));
  const typed = whole ? tierOf(query, e) : null;
  const spelled = expanded === null ? null : tierOf(expanded, e);
  if (typed === null) return spelled;
  return spelled === null ? typed : Math.min(typed, spelled);
}

/** An extra ranking key, lower first, applied after the match tier and before "logged". */
export type RankKey = (e: ListExercise) => number;

/**
 * Search ignores sections: one flat list of hits, exact → starts with → contains → other matches.
 * Within a tier: any `extra` keys in order, then ones you've logged (most first), then A–Z.
 */
export function rankSearch<T extends ListExercise>(
  query: string,
  exercises: T[],
  extra: RankKey[] = [],
): T[] {
  const hits: { e: T; keys: number[] }[] = [];
  for (const e of exercises) {
    const tier = matchTier(query, e);
    if (tier === null) continue;
    hits.push({ e, keys: [tier, ...extra.map((k) => k(e)), -(e.logged ?? 0)] });
  }
  return hits
    .sort((a, b) => {
      for (let i = 0; i < a.keys.length; i++) {
        const d = a.keys[i]! - b.keys[i]!;
        if (d) return d;
      }
      return a.e.name.localeCompare(b.e.name);
    })
    .map((h) => h.e);
}

/** Everything you've logged, by days in the last 90 (Grant, 2026-12-30: what you do now, not an old
 * routine or an import), then all-time entries, then A–Z. */
export function favorites<T extends ListExercise>(exercises: T[]): T[] {
  return exercises
    .filter((e) => (e.logged ?? 0) > 0)
    .sort(
      (a, b) =>
        (b.days ?? 0) - (a.days ?? 0) ||
        (b.logged ?? 0) - (a.logged ?? 0) ||
        a.name.localeCompare(b.name),
    );
}

/** How many of Favorites are ever listed in one run, on every screen (Grant, 2026-12-28 and 30: no long
 * ungrouped lists to scroll). Past this they're in muscle groups. */
export const FAVORITES_SHOWN = 5;

export interface Section<T> {
  group: string;
  exercises: T[];
}

// Upper body, then lower, then the rest; Cardio last.
const GROUP_ORDER = ["Chest", "Back", "Shoulders", "Arms", "Legs", "Core", "Full body", "Cardio"];

/** One section per muscle group, in GROUP_ORDER (unknown groups after it, A–Z), each ours first, then
 * imported. With "given", each keeps the order it came in (latest, most used). */
export function sectionsOf<T extends ListExercise>(exercises: T[], order: "browse" | "given" = "browse"): Section<T>[] {
  const groups = new Map<string, T[]>();
  for (const e of exercises) {
    const list = groups.get(e.muscle_group) ?? [];
    list.push(e);
    groups.set(e.muscle_group, list);
  }
  const rank = (g: string) => {
    const i = GROUP_ORDER.indexOf(g);
    return i === -1 ? GROUP_ORDER.length : i;
  };
  return [...groups.entries()]
    .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
    .map(([group, list]) => ({
      group,
      // Our own (and your custom) exercises first, then imported ones, each A–Z (Grant, 2026-12-16),
      // so an open Legs starts at Back Squat, not the dataset's long tail.
      exercises:
        order === "given"
          ? list
          : list.sort((a, b) => oursFirst(a) - oursFirst(b) || a.name.localeCompare(b.name)),
    }));
}
