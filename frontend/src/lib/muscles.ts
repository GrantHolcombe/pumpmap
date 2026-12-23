// Muscles on the body map (Grant, 2026-12-17). Exercises name free-exercise-db's 17 muscles
// (api.ts MUSCLES); the map draws 14 regions, folding the three small ones into a neighbor: neck
// into traps, adductors (inner thigh) into quads, abductors (outer hip) into glutes. Each region
// belongs to one of the six main groups, which the list beside the map and the trend use.
//
// How much a set counts toward a muscle: fully where the exercise names it as primary, half where
// it's secondary ("fractional" set counting; Grant picked 0.5, 2026-12-17). Checked 2026-12-23:
// in a review of 67 studies, 0.5 fit muscle growth better than 1 or 0 (Pelland et al. 2026, Sports
// Medicine 56, doi:10.1007/s40279-025-02344-w). It tested no other weight, and the few trials that
// compare muscles are too small to set one per muscle. An exercise without muscles (custom ones, for
// now) counts fully toward every region of its group; a full-body one without muscles counts half
// toward every region, as it always did toward every group. Cardio and an "Other" exercise without
// muscles count toward none.
import type { Muscle } from "./api";
import type { MAIN_GROUPS } from "./summary";

export type MainGroup = (typeof MAIN_GROUPS)[number];

/** Drawing order is the map's business; this order is the list's (body order within a group). */
export const REGIONS = [
  "chest",
  "traps",
  "lats",
  "middle back",
  "lower back",
  "quadriceps",
  "hamstrings",
  "glutes",
  "calves",
  "shoulders",
  "biceps",
  "triceps",
  "forearms",
  "abdominals",
] as const;
export type Region = (typeof REGIONS)[number];

export const REGION_OF: Record<Muscle, Region> = {
  abdominals: "abdominals",
  abductors: "glutes",
  adductors: "quadriceps",
  biceps: "biceps",
  calves: "calves",
  chest: "chest",
  forearms: "forearms",
  glutes: "glutes",
  hamstrings: "hamstrings",
  lats: "lats",
  "lower back": "lower back",
  "middle back": "middle back",
  neck: "traps",
  quadriceps: "quadriceps",
  shoulders: "shoulders",
  traps: "traps",
  triceps: "triceps",
};

export const GROUP_OF: Record<Region, MainGroup> = {
  chest: "Chest",
  traps: "Back",
  lats: "Back",
  "middle back": "Back",
  "lower back": "Back",
  quadriceps: "Legs",
  hamstrings: "Legs",
  glutes: "Legs",
  calves: "Legs",
  shoulders: "Shoulders",
  biceps: "Arms",
  triceps: "Arms",
  forearms: "Arms",
  abdominals: "Core",
};

/** Names in the list: "Quads 6 · Glutes 2.5". */
export const REGION_LABELS: Record<Region, string> = {
  chest: "Chest",
  traps: "Traps",
  lats: "Lats",
  "middle back": "Middle back",
  "lower back": "Lower back",
  quadriceps: "Quads",
  hamstrings: "Hamstrings",
  glutes: "Glutes",
  calves: "Calves",
  shoulders: "Shoulders",
  biceps: "Biceps",
  triceps: "Triceps",
  forearms: "Forearms",
  abdominals: "Abs",
};

/** What a secondary muscle's set counts as. The help page (acute-load.html) quotes it, and cites the
 *  study behind it: a different number needs a different source there. */
export const SECONDARY_WEIGHT = 0.5;
/** What a full-body set without muscles counts toward every region and group. */
export const FULL_BODY_WEIGHT = 0.5;

const GROUPS_IN_ORDER: MainGroup[] = ["Chest", "Back", "Legs", "Shoulders", "Arms", "Core"];
const regionsOf = (group: string) => REGIONS.filter((r) => GROUP_OF[r] === group);

export interface MuscleFields {
  muscle_group: string;
  primary_muscles?: readonly string[];
  secondary_muscles?: readonly string[];
}

export interface ExerciseWeights {
  /** How much one set counts toward each region it touches. */
  regions: Map<Region, number>;
  /** Toward each group: its most-worked region's weight, so a squat is 1 set of legs, not 3. */
  groups: Map<MainGroup, number>;
  /** Only the no-muscles full-body rule put it anywhere (the list says "(full body)"). */
  viaFullBody: boolean;
}

/** Where one set of an exercise counts, and how much (see the top of this file). */
export function exerciseWeights(exercise: MuscleFields): ExerciseWeights {
  const regions = new Map<Region, number>();
  const add = (region: Region, weight: number) => regions.set(region, Math.max(regions.get(region) ?? 0, weight));
  const named = (list: readonly string[] | undefined) =>
    (list ?? []).flatMap((m) => (m in REGION_OF ? [REGION_OF[m as Muscle]] : []));
  const primary = named(exercise.primary_muscles);
  const secondary = named(exercise.secondary_muscles);
  let viaFullBody = false;
  if (exercise.muscle_group === "Cardio") {
    // Its sets are time; it shades nothing.
  } else if (primary.length || secondary.length) {
    for (const r of secondary) add(r, SECONDARY_WEIGHT);
    for (const r of primary) add(r, 1);
  } else if (exercise.muscle_group === "Full body") {
    for (const r of REGIONS) add(r, FULL_BODY_WEIGHT);
    viaFullBody = true;
  } else {
    for (const r of regionsOf(exercise.muscle_group)) add(r, 1);
  }
  const groups = new Map<MainGroup, number>();
  for (const group of GROUPS_IN_ORDER) {
    const top = Math.max(0, ...regionsOf(group).map((r) => regions.get(r) ?? 0));
    if (top) groups.set(group, top);
  }
  return { regions, groups, viaFullBody };
}
