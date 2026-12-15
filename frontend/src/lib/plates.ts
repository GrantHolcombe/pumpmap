// Plate calculator and warm-up sets (Pro). Pure, for tests. Which plates go on each side of the
// bar for a weight, and a warm-up ramp up to your working weight. The barbell is a Settings
// choice saved on the account (app_user.bar); plates are the standard gym sets, as many as needed.
import { workingSets, type SetValues, type Unit } from "./lifting";

export type Bar = "standard" | "light" | "training";

/** The barbells, and what each weighs in either unit (the common gym labels, not conversions). */
export const BARS: { value: Bar; label: string; lb: number; kg: number }[] = [
  { value: "standard", label: "Standard", lb: 45, kg: 20 },
  { value: "light", label: "Light", lb: 35, kg: 15 },
  { value: "training", label: "Training", lb: 25, kg: 10 },
];

/** Plates per unit, heaviest first. */
export const PLATES: Record<Unit, number[]> = {
  lb: [45, 35, 25, 10, 5, 2.5],
  kg: [25, 20, 15, 10, 5, 2.5, 1.25],
};

export function barWeight(bar: Bar | undefined, unit: Unit): number {
  const b = BARS.find((x) => x.value === bar) ?? BARS[0]!;
  return b[unit];
}

/** Loaded with plates on a straight bar: barbell exercises, except EZ and trap bars, which are
 *  their own bars with their own weights. */
export function usesPlates(exercise: { name: string; equipment: string } | null | undefined): boolean {
  if (exercise?.equipment !== "Barbell") return false;
  return !/\b(ez|trap)[- ]bar\b|hex bar/i.test(exercise.name);
}

export interface Loading {
  /** The bar's own weight. */
  bar: number;
  /** One side's plates, heaviest first (the other side is the same). */
  perSide: number[];
  /** What the bar weighs as loaded: the target, or the closest loadable weight under it. */
  total: number;
  /** True when total is the target. */
  exact: boolean;
  /** The target is lighter than the empty bar. */
  belowBar: boolean;
}

const EPS = 1e-6;

/** The plates for a target weight: heaviest plates first, the same on each side. A target that
 *  can't be made exactly gets the closest loadable weight under it. */
export function loadBar(target: number, unit: Unit, bar: Bar | undefined): Loading {
  const barW = barWeight(bar, unit);
  if (!(target >= barW - EPS)) {
    return { bar: barW, perSide: [], total: barW, exact: false, belowBar: true };
  }
  let left = (target - barW) / 2;
  const perSide: number[] = [];
  for (const plate of PLATES[unit]) {
    while (left >= plate - EPS) {
      perSide.push(plate);
      left -= plate;
    }
  }
  const total = barW + 2 * perSide.reduce((sum, p) => sum + p, 0);
  return { bar: barW, perSide, total, exact: Math.abs(total - target) < 0.01, belowBar: false };
}

const num = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });

/** "45 + 25 + 5" for one side, "Empty bar" with none. Repeated plates read "45 × 2 + 10". */
export function formatPlates(perSide: number[]): string {
  if (!perSide.length) return "Empty bar";
  const counts: [number, number][] = [];
  for (const p of perSide) {
    const lastCount = counts.at(-1);
    if (lastCount && lastCount[0] === p) lastCount[1]++;
    else counts.push([p, 1]);
  }
  return counts.map(([p, n]) => (n > 1 ? `${num(p)} × ${n}` : num(p))).join(" + ");
}

/** The nearest weight you can load: the bar plus pairs of the smallest plate. Never under the bar. */
export function nearestLoadable(weight: number, unit: Unit, bar: Bar | undefined): number {
  const barW = barWeight(bar, unit);
  const step = 2 * PLATES[unit].at(-1)!;
  return Math.max(barW, barW + Math.round((weight - barW) / step) * step);
}

// The ramp: the empty bar twice, then about 40%, 60% and 80% of the working weight, with fewer
// reps as it gets heavier, so you're warm without being tired (the common barbell warm-up, as in
// Rippetoe's Starting Strength).
const RAMP: [pct: number, reps: number][] = [
  [0.4, 5],
  [0.6, 3],
  [0.8, 2],
];

/** Warm-up sets up to a working weight, each loadable and lighter than the one after. None when
 *  the working weight is the empty bar or less. */
export function warmupSets(working: number, unit: Unit, bar: Bar | undefined): SetValues[] {
  const barW = barWeight(bar, unit);
  if (!(working > barW + EPS)) return [];
  const out: SetValues[] = [
    { weight: barW, reps: 5, kind: "warmup" },
    { weight: barW, reps: 5, kind: "warmup" },
  ];
  for (const [pct, reps] of RAMP) {
    const w = nearestLoadable(working * pct, unit, bar);
    if (w > out.at(-1)!.weight + EPS && w < working - EPS) out.push({ weight: w, reps, kind: "warmup" });
  }
  return out;
}

/** The weight warm-ups build to: the heaviest working set. */
export function workingWeight(sets: SetValues[]): number {
  const working = workingSets(sets);
  return working.length ? Math.max(...working.map((s) => s.weight)) : 0;
}

/** The sets with any warm-ups replaced by these, which go first. */
export function withWarmups(sets: SetValues[], warmups: SetValues[]): SetValues[] {
  return [...warmups, ...workingSets(sets)];
}
