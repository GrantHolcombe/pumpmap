// Quick-pick weights: one-tap buttons under the weight field, scaled to the exercise. Pure, for
// tests. With history, four steps around what you actually lift (two lighter, your last, and one
// past your best); without history, a starting range for the exercise's equipment and muscle
// group. (Scaled won a beta trial against fixed 25 · 50 · 75 · 100 and none, Grant 2026-12-15.)
import { CARDIO, convert, liftMetrics, type LogEntry, type Unit } from "./lifting";

type Kind = { equipment: string; muscle_group: string };

// Starting ranges in lb, before you have history. Rough beginner-to-novice working weights by
// equipment, heavier for legs; a first guess that history replaces after one log. Dumbbells
// and kettlebells are per hand; bodyweight is added weight (belt or vest).
const START_LB: { match: (k: Kind) => boolean; values: number[] }[] = [
  { match: (k) => k.equipment === "Barbell" && k.muscle_group === "Legs", values: [95, 135, 185, 225] },
  { match: (k) => k.equipment === "Barbell", values: [45, 65, 95, 135] },
  { match: (k) => k.equipment === "Machine" && k.muscle_group === "Legs", values: [90, 140, 180, 230] },
  { match: (k) => k.equipment === "Machine", values: [30, 50, 70, 90] },
  { match: (k) => k.equipment === "Cable", values: [20, 30, 40, 50] },
  { match: (k) => k.equipment === "Dumbbell" && k.muscle_group === "Legs", values: [20, 30, 40, 50] },
  { match: (k) => k.equipment === "Dumbbell", values: [10, 15, 20, 25] },
  { match: (k) => k.equipment === "Kettlebell", values: [15, 25, 35, 45] },
  // Wall balls are 14 and 20 lb; slams and throws run lighter to heavier around them.
  { match: (k) => k.equipment === "Medicine Ball", values: [10, 14, 20, 30] },
  { match: (k) => k.equipment === "Bodyweight", values: [0, 10, 25, 45] },
];
// For equipment none of those match.
const FALLBACK_LB = [25, 50, 75, 100];

/** The plate-friendly step: 5 lb or 2.5 kg (2.5 lb / 1 kg under 30 lb / 15 kg, e.g. dumbbells). */
export function weightIncrement(weight: number, unit: Unit): number {
  if (unit === "kg") return weight < 15 ? 1 : 2.5;
  return weight < 30 ? 2.5 : 5;
}

const roundTo = (n: number, step: number) => Math.round(n / step) * step;

/** Four ascending, distinct, non-negative weights. */
function tidy(values: number[], unit: Unit): number[] {
  const out = [...new Set(values.map((v) => Math.max(0, roundTo(v, weightIncrement(v, unit)))))].sort((a, b) => a - b);
  return out.slice(0, 4);
}

export function quickWeights(exercise: Kind, unit: Unit, history: LogEntry[]): number[] {
  // Bands have no number to pick; cardio logs a time.
  if (exercise.equipment === "Band" || exercise.muscle_group === CARDIO) return [];

  // Your history: the last entry's top set and your best top set, in this unit.
  const tops = history.map((e) => liftMetrics(e, unit).top);
  if (tops.length && tops.some((t) => t > 0)) {
    const newest = [...history].sort((a, b) => b.performed_at.localeCompare(a.performed_at))[0]!;
    const last = liftMetrics(newest, unit).top;
    const best = Math.max(...tops);
    const step = weightIncrement(last, unit);
    const around = tidy([last - 2 * step, last - step, last, Math.max(best, last) + step], unit);
    // Near zero, rounding can merge values; pad upward so there are always four.
    while (around.length < 4) around.push(around.at(-1)! + step);
    return around;
  }

  const start = START_LB.find((s) => s.match(exercise))?.values ?? FALLBACK_LB;
  return unit === "lb" ? start : tidy(start.map((w) => convert(w, "lb", "kg")), "kg");
}
