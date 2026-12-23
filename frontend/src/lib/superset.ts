// Supersets: neighbours in a routine done in turns, a set of each per round (Grant, 2026-12-22).
// Pure helpers for the routine editor and for the labels everywhere a routine is listed. Which
// one is next while running a routine is in workout.ts.
import { CARDIO } from "./lifting";

export const DEFAULT_ROUNDS = 3;
export const MAX_ROUNDS = 20;

/** An exercise's place in a superset. Null or missing: done on its own. */
export interface Grouped {
  superset?: number | null;
  rounds?: number | null;
}
type Item = Grouped & { id: number; muscle_group: string };

const alone = { superset: null, rounds: null };
const inSame = (a: Grouped | undefined, b: Grouped | undefined) =>
  a?.superset != null && a.superset === b?.superset;

/** The superset around an index, or just that exercise: [first, last]. */
function unitAt(items: Grouped[], index: number): [number, number] {
  let first = index;
  let last = index;
  while (inSame(items[first - 1], items[index])) first--;
  while (inSame(items[last + 1], items[index])) last++;
  return [first, last];
}

/** Supersets renumbered from 1 in order; one left with a single exercise stops being one. */
function tidy<T extends Grouped>(items: T[]): T[] {
  let number = 0;
  return items.map((item, i) => {
    if (item.superset == null) return item;
    const [first, last] = unitAt(items, i);
    if (first === last) return { ...item, ...alone };
    if (i === first) number++;
    return { ...item, superset: number };
  });
}

/** Can this exercise and the next be in one superset? Not cardio (logged as one time, not sets),
 *  and not the same exercise twice. */
export function canLink(items: Item[], index: number): boolean {
  if (index < 0 || index >= items.length - 1 || inSame(items[index], items[index + 1])) return false;
  const all = items.slice(unitAt(items, index)[0], unitAt(items, index + 1)[1] + 1);
  return all.every((e) => e.muscle_group !== CARDIO) && new Set(all.map((e) => e.id)).size === all.length;
}

export const isLinked = (items: Grouped[], index: number) => inSame(items[index], items[index + 1]);

/** Joins an exercise (and its superset) with the next (and its superset). */
export function link<T extends Item>(items: T[], index: number): T[] {
  if (!canLink(items, index)) return items;
  const [first] = unitAt(items, index);
  const [, last] = unitAt(items, index + 1);
  const rounds = items[index]!.rounds ?? items[index + 1]!.rounds ?? DEFAULT_ROUNDS;
  // 0 isn't a number tidy() gives, so it can't run into a neighbouring superset.
  return tidy(items.map((e, i) => (i >= first && i <= last ? { ...e, superset: 0, rounds } : e)));
}

/** Splits a superset between an exercise and the next. */
export function unlink<T extends Grouped>(items: T[], index: number): T[] {
  if (!isLinked(items, index)) return items;
  const [, last] = unitAt(items, index);
  return tidy(items.map((e, i) => (i > index && i <= last ? { ...e, superset: 0 } : e)));
}

export function setRounds<T extends Grouped>(items: T[], superset: number, rounds: number): T[] {
  const n = Math.min(MAX_ROUNDS, Math.max(1, Math.round(rounds)));
  return items.map((e) => (e.superset === superset ? { ...e, rounds: n } : e));
}

/** One place up or down. Inside its superset it trades places; at the edge it leaves the
 *  superset; and it goes past a whole superset, never into the middle of one. */
export function move<T extends Grouped>(items: T[], index: number, by: -1 | 1): T[] {
  const to = index + by;
  if (to < 0 || to >= items.length) return items;
  const list = [...items];
  if (inSame(items[index], items[to])) {
    [list[index], list[to]] = [list[to]!, list[index]!];
    return list;
  }
  const [first, last] = unitAt(items, to);
  const [item] = list.splice(index, 1);
  list.splice(by === 1 ? last : first, 0, { ...item!, ...alone });
  return tidy(list);
}

export const removeAt = <T extends Grouped>(items: T[], index: number): T[] =>
  tidy(items.filter((_, i) => i !== index));

/** What the API takes: where each superset starts (from 1), how many exercises, how many rounds. */
export function supersetsOf(items: Grouped[]): { first: number; size: number; rounds: number }[] {
  return items.flatMap((item, i) => {
    const [first, last] = unitAt(items, i);
    if (item.superset == null || i !== first) return [];
    return [{ first: first + 1, size: last - first + 1, rounds: item.rounds ?? DEFAULT_ROUNDS }];
  });
}

/** How training programs number them: 1, 2 for exercises on their own, A1, A2 in a superset. */
export function labels(items: Grouped[]): string[] {
  let number = 0;
  return items.map((item, i) => {
    if (item.superset == null) return String(++number);
    const [first] = unitAt(items, i);
    return `${letter(item.superset)}${i - first + 1}`;
  });
}
export const letter = (superset: number) => String.fromCharCode(64 + superset);

/** "Back Squat · Bench Press + Barbell Row". */
export function routineLine(items: (Grouped & { name: string })[]): string {
  return items.map((e, i) => (i ? (isLinked(items, i - 1) ? " + " : " · ") : "") + e.name).join("");
}
