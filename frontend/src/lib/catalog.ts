// The exercise list comes in two parts (docs/PERFORMANCE.md, "Edge-cached catalog"):
//   GET /api/exercises/mine        per user, small: the catalog version, your custom exercises
//                                  and how often you logged each catalog exercise
//   GET /api/catalog/<version>     the same for everyone, cached by Cloudflare and kept offline
//                                  by the service worker; a new version is a new URL
// mergeCatalog puts them back together into the list the app always had.
import type { Exercise } from "./api";

export interface MyExercises {
  /** The version to fetch from /api/catalog/<version>. */
  catalog: string;
  /** This user's own exercises, each with `logged`. */
  custom: Exercise[];
  /** Entries this user logged per catalog exercise, by id (a JSON key, so a string). */
  logged: Record<string, number>;
  /** On how many of the last 90 days each exercise was logged, custom ones too. Missing from an API
   * older than this app (a deploy in progress, a copy kept offline). */
  days?: Record<string, number>;
}

/** Every catalog exercise with this user's `logged` and `days` counts, plus their custom ones, by name. */
export function mergeCatalog(catalog: Exercise[], mine: MyExercises): Exercise[] {
  const list: Exercise[] = catalog.map((e) => ({
    ...e,
    logged: mine.logged[String(e.id)] ?? 0,
  }));
  list.push(...mine.custom.map((e) => ({ ...e })));
  for (const e of list) e.days = mine.days?.[String(e.id)] ?? 0;
  return list.sort(
    (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.id - b.id,
  );
}
