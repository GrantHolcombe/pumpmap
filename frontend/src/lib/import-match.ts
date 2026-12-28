// Finds the exercise an imported name means. Strong and Hevy write "Bench Press (Barbell)",
// FitNotes "Flat Barbell Bench Press"; the catalog says "Bench Press" with Barbell beside it.
//
// It only decides when it's sure: the same words in any order, or a name listed in KNOWN. The rest
// becomes a custom exercise unless the person picks something else, and is flagged for us to add
// to the catalog (backend/app/import_review.py). A wrong match would mix two lifts' histories, so
// a miss is better.
//
// This runs on the phone because the catalog and its shorthand (ABBREVIATIONS) already live here;
// the API only checks that each entry fits the exercise it's sent for.
import type { Exercise, ExerciseFields } from "./api";
import { ABBREVIATIONS } from "./exercise-list";
import type { FileSet, Kind, ParsedFile } from "./import-file";
import { CARDIO, measureOf } from "./lifting";

type Equipment = ExerciseFields["equipment"];
type MuscleGroup = ExerciseFields["muscle_group"];

// One spelling for words people split, join or shorten.
const SPELLINGS: [RegExp, string][] = [
  [/[’']/g, ""],
  [/\bpull[- ]?ups?\b/g, "pullup"],
  [/\bchin[- ]?ups?\b/g, "chinup"],
  [/\bpush[- ]?ups?\b/g, "pushup"],
  [/\bsit[- ]?ups?\b/g, "situp"],
  [/\bstep[- ]?ups?\b/g, "stepup"],
  [/\bget[- ]?ups?\b/g, "getup"],
  [/\b(push|press)[- ]?downs?\b/g, "pushdown"],
  [/\bpull[- ]?downs?\b/g, "pulldown"],
  [/\bpull[- ]?overs?\b/g, "pullover"],
  [/\bpull[- ]?throughs?\b/g, "pullthrough"],
  [/\bcross[- ]?overs?\b/g, "crossover"],
  [/\bcross[- ]body\b/g, "crossbody"],
  [/\bskull[- ]?crushers?\b/g, "skullcrusher"],
  [/\bwood[- ]?chop(per)?s?\b/g, "woodchopper"],
  [/\broll[- ]?outs?\b/g, "rollout"],
  [/\be-?z[- ]?(curl )?bar\b/g, "ezbar"],
  [/\bt[- ]bar\b/g, "tbar"],
  [/\bv[- ]bar\b/g, "vbar"],
  [/\bone[- ]arm(ed)?\b|\bsingle[- ]arm\b/g, "onearm"],
  [/\bone[- ]leg(ged)?\b|\bsingle[- ]leg\b/g, "oneleg"],
  [/\bstiff[- ]leg(ged)?\b|\bstraight[- ]leg\b/g, "stifflegged"],
  [/\bbent[- ]over\b/g, "bentover"],
  [/\bflye?s?\b|\bflies\b/g, "fly"],
  [/\btriceps?\b/g, "triceps"],
  [/\bbiceps?\b/g, "biceps"],
];
// Words that don't tell two lifts apart.
const FILLER = new Set(["a", "an", "and", "the", "with", "on", "of", "flat"]);

const EQUIPMENT_WORDS: Record<string, Equipment> = {
  barbell: "Barbell",
  dumbbell: "Dumbbell",
  dumbell: "Dumbbell",
  machine: "Machine",
  cable: "Cable",
  bodyweight: "Bodyweight",
  kettlebell: "Kettlebell",
  band: "Band",
  banded: "Band",
};

const singular = (w: string) =>
  w.length <= 3 || /(ss|us|biceps|triceps)$/.test(w) ? w : w.endsWith("sses") ? w.slice(0, -2) : w.replace(/s$/, "");

/** A name's words, each in one spelling. */
function wordsOf(name: string): string[] {
  let t = ` ${name.toLowerCase()} `;
  for (const [from, to] of SPELLINGS) t = t.replace(from, to);
  return t
    .split(/[^a-z0-9&/]+/)
    .filter(Boolean)
    .map((w) => ABBREVIATIONS[w] ?? w)
    .flatMap((w) => w.split(" "))
    .map(singular)
    .filter((w) => !FILLER.has(w));
}

const keyOf = (words: string[]) => [...new Set(words)].sort().join(" ");

interface Reading {
  /** Every word, sorted: equal for the same name in another order. */
  full: string;
  /** Without words that name the equipment. */
  bare: string;
  equipment: Equipment | null;
}

export function readName(name: string, equipment?: Equipment): Reading {
  const words = wordsOf(name);
  const said = words.map((w) => EQUIPMENT_WORDS[w]).find(Boolean) ?? null;
  const own = equipment ?? said;
  return {
    full: keyOf(words),
    bare: keyOf(words.filter((w) => !EQUIPMENT_WORDS[w] || EQUIPMENT_WORDS[w] !== own)),
    equipment: own,
  };
}

/**
 * Names these apps use (or people commonly give) for a lift the catalog calls something else.
 * Word order, plurals and "Dumbbell X" / "X (Dumbbell)" are handled already, so one line covers
 * them all. import-match.test.ts checks every target exists. Only add names that mean the same
 * lift; when unsure, leave it out and it shows up for review.
 */
export const KNOWN: Record<string, string> = {
  // Legs
  "Squat (Barbell)": "Back Squat",
  "High Bar Squat (Barbell)": "Back Squat",
  "Low Bar Squat (Barbell)": "Back Squat",
  "Squat (Bodyweight)": "Bodyweight Squat",
  "Leg Press Horizontal (Machine)": "Leg Press",
  "Hip Abduction (Machine)": "Hip Abductor",
  "Hip Adduction (Machine)": "Hip Adductor",
  "Stiff Leg Deadlift": "Stiff-Legged Barbell Deadlift",
  "Reverse Lunge (Dumbbell)": "Dumbbell Rear Lunge",
  "Barbell Calf Raise": "Standing Barbell Calf Raise",
  "Standing Calf Raise (Smith Machine)": "Smith Machine Calf Raise",
  "Seated Calf Raise (Plate Loaded)": "Seated Calf Raise",
  "Calf Press on Leg Press": "Leg Press Calf Raise",
  "Hyperextension": "Back Extension",
  "Back Extension (Hyperextension)": "Back Extension",
  "Box Jump": "Front Box Jump",
  // Back
  "Bent Over Row (Barbell)": "Barbell Row",
  "Bent Over One Arm Row (Dumbbell)": "Dumbbell Row",
  "One Arm Row (Dumbbell)": "Dumbbell Row",
  "Chest Supported Incline Row (Dumbbell)": "Dumbbell Incline Row",
  "Underhand Barbell Row": "Reverse-Grip Barbell Row",
  "Lat Pulldown (Cable)": "Lat Pulldown",
  "Lat Pulldown Wide Grip (Cable)": "Lat Pulldown",
  "Wide Grip Lat Pulldown": "Lat Pulldown",
  "Close Grip Lat Pulldown": "Close-Grip Lat Pulldown",
  "Reverse Grip Lat Pulldown (Cable)": "Underhand Cable Pulldown",
  "Lat Pulldown Underhand (Cable)": "Underhand Cable Pulldown",
  "Straight Arm Lat Pulldown (Cable)": "Straight-Arm Pulldown",
  "Lat Prayer": "Straight-Arm Pulldown",
  "Seated Cable Row - V Grip (Cable)": "Seated Cable Row",
  "One Arm Cable Row": "Seated One-Arm Cable Row",
  "Pull Up (Weighted)": "Pull-Up",
  "Chin Up (Weighted)": "Chin-Up",
  "Pull Up (Band)": "Band-Assisted Pull-Up",
  "Assisted Pull Up (Band)": "Band-Assisted Pull-Up",
  // Chest
  "Incline Bench Press (Dumbbell)": "Incline Dumbbell Press",
  "Decline Bench Press (Smith Machine)": "Smith Machine Decline Press",
  "Decline Bench (Smith Machine)": "Smith Machine Decline Press",
  "Incline Chest Press (Machine)": "Leverage Incline Chest Press",
  "Decline Chest Press (Machine)": "Leverage Decline Chest Press",
  "Chest Fly (Dumbbell)": "Dumbbell Fly",
  "Incline Chest Fly (Dumbbell)": "Incline Dumbbell Fly",
  "Chest Fly (Machine)": "Pec Deck",
  "Seated Machine Fly": "Pec Deck",
  "Butterfly (Pec Deck)": "Pec Deck",
  "Chest Fly (Cable)": "Cable Fly",
  "Cable Fly Crossover": "Cable Crossover",
  "Low Cable Fly Crossover": "Low Cable Crossover",
  "Chest Dip": "Dip",
  "Chest Dip (Weighted)": "Dip",
  "Push Up (Weighted)": "Push-Up",
  // Shoulders
  "Strict Military Press (Barbell)": "Overhead Press",
  "Military Press (Barbell)": "Overhead Press",
  "Standing Military Press (Barbell)": "Overhead Press",
  "Seated Overhead Press (Barbell)": "Seated Barbell Military Press",
  "Overhead Press (Dumbbell)": "Standing Dumbbell Press",
  "Standing Shoulder Press (Dumbbell)": "Standing Dumbbell Press",
  "Seated Overhead Press (Dumbbell)": "Dumbbell Shoulder Press",
  "Seated Shoulder Press (Dumbbell)": "Dumbbell Shoulder Press",
  "Seated Dumbbell Press": "Dumbbell Shoulder Press",
  "Seated Shoulder Press (Machine)": "Shoulder Press Machine",
  "Overhead Press (Smith Machine)": "Smith Machine Overhead Shoulder Press",
  "Single Arm Lateral Raise (Cable)": "Cable Lateral Raise",
  "Reverse Fly (Dumbbell)": "Rear Delt Fly",
  "Rear Delt Reverse Fly (Dumbbell)": "Rear Delt Fly",
  "Rear Delt Raise (Dumbbell)": "Rear Delt Fly",
  "Reverse Fly (Machine)": "Reverse Pec Deck",
  "Rear Delt Reverse Fly (Machine)": "Reverse Pec Deck",
  "Rear Delt Fly (Machine)": "Reverse Pec Deck",
  "Reverse Fly (Cable)": "Cable Rear Delt Fly",
  "Rear Delt Reverse Fly (Cable)": "Cable Rear Delt Fly",
  "Upright Row (Dumbbell)": "Standing Dumbbell Upright Row",
  // Arms
  "Bicep Curl (Barbell)": "Barbell Curl",
  "Bicep Curl (Dumbbell)": "Dumbbell Curl",
  "Bicep Curl (Cable)": "Cable Curl",
  "EZ Bar Biceps Curl": "EZ-Bar Curl",
  "Seated Incline Curl (Dumbbell)": "Incline Dumbbell Curl",
  "Hammer Curl (Cable)": "Cable Rope Hammer Curl",
  "EZ Bar Preacher Curl": "Preacher Curl",
  "Reverse Grip Barbell Curl": "Reverse Barbell Curl",
  "Reverse Curl (Dumbbell)": "Standing Dumbbell Reverse Curl",
  "Seated Palms Up Wrist Curl": "Seated Palms-Up Barbell Wrist Curl",
  "Seated Wrist Extension (Barbell)": "Seated Palms-Down Barbell Wrist Curl",
  "Triceps Pushdown (Cable - Straight Bar)": "Triceps Pushdown",
  "V-Bar Push Down": "V-Bar Triceps Pushdown",
  "Rope Push Down": "Rope Triceps Pushdown",
  "Skullcrusher (Dumbbell)": "Lying Dumbbell Triceps Extension",
  "EZ Bar Skullcrusher": "Skull Crusher",
  "Lying Triceps Extension (Barbell)": "Skull Crusher",
  "Parallel Bar Triceps Dip": "Triceps Dip",
  // Core
  "Crunch (Machine)": "Ab Crunch Machine",
  "Crunch (Weighted)": "Crunch",
  "Sit Up (Weighted)": "Sit-Up",
  "Russian Twist (Weighted)": "Russian Twist",
  "Ab Wheel": "Ab Roller",
  "Ab Wheel Rollout": "Ab Roller",
  "Wood Chopper": "Cable Woodchopper",
  "Knee Raise (Captain's Chair)": "Captain's Chair Knee Raise",
  // Full body and cardio
  "Ball Slam": "Medicine Ball Slam",
  "Battle Ropes": "Battling Ropes",
  "Farmers Walk": "Farmer's Carry",
  "Running (Treadmill)": "Treadmill",
  "Walking (Treadmill)": "Treadmill",
  "Cycling (Indoor)": "Stationary Bike",
  "Spinning": "Stationary Bike",
  "Elliptical Trainer": "Elliptical",
  "Elliptical Machine": "Elliptical",
  "Stair Machine": "Stair Climber",
};

export const kindOf = (e: Pick<Exercise, "muscle_group" | "measure">): Kind =>
  e.muscle_group === CARDIO ? "cardio" : measureOf(e);

/** An exercise name in the file, and what its sets have in them. */
export interface FileExercise {
  name: string;
  entries: number;
  sets: number;
  kind: Kind;
  category: string | null;
  has: Record<Kind, number>;
}

const CARDIO_WORDS =
  /\b(run(ning)?|jog(s|ging)?|sprints?|walk(ing)?|hik(e|ing)|cycling|bike|biking|spinning|swim(ming)?|rowing|treadmill|elliptical|stair|aerobics|cardio|skat(e|ing)|ski(ing)?|jump rope|hiit|zumba|boxing|climbing)\b/i;

/** Each exercise in the file, most used first, with what it seems to log. */
export function exercisesIn(file: ParsedFile): FileExercise[] {
  const found = new Map<string, FileExercise>();
  for (const e of file.entries) {
    const x = found.get(e.name) ?? {
      name: e.name,
      entries: 0,
      sets: 0,
      kind: "reps",
      category: file.categories.get(e.name) ?? null,
      has: { reps: 0, time: 0, distance: 0, cardio: 0 },
    };
    found.set(e.name, x);
    x.entries++;
    x.sets += e.sets.length;
    const count = (has: (s: FileSet) => boolean) => e.sets.filter(has).length;
    x.has.reps += count((s) => s.reps >= 1);
    x.has.time += count((s) => s.seconds >= 1);
    x.has.distance += count((s) => s.distance.value > 0);
    x.has.cardio = x.has.time;
  }
  for (const x of found.values()) {
    const { reps, time, distance } = x.has;
    if (reps >= Math.max(time, distance)) x.kind = "reps";
    else if (time && (/cardio/i.test(x.category ?? "") || CARDIO_WORDS.test(x.name) || distance)) x.kind = "cardio";
    else x.kind = time >= distance ? "time" : "distance";
  }
  return [...found.values()].sort((a, b) => b.sets - a.sets || a.name.localeCompare(b.name));
}

/** Most of the sets have what this exercise logs. */
export const fits = (x: FileExercise, e: Pick<Exercise, "muscle_group" | "measure">) =>
  x.has[kindOf(e)] * 2 >= x.sets;

/** Looks names up in this person's exercises (the catalog and their own). */
export function matcher(exercises: Exercise[]): (x: FileExercise) => Exercise | null {
  const catalog = exercises.filter((e) => !e.custom);
  const byName = new Map(catalog.map((e) => [e.name.toLowerCase(), e]));
  const mine = new Map(exercises.filter((e) => e.custom).map((e) => [e.name.toLowerCase(), e]));
  const index = (key: (r: Reading) => string) => {
    const map = new Map<string, Exercise[]>();
    for (const e of catalog) {
      const k = key(readName(e.name, e.equipment as Equipment));
      map.set(k, [...(map.get(k) ?? []), e]);
    }
    return map;
  };
  const full = index((r) => r.full);
  const bare = index((r) => `${r.equipment}|${r.bare}`);
  const signature = (name: string) => {
    const r = readName(name);
    return r.equipment ? `${r.equipment}|${r.bare}` : r.full;
  };
  const known = new Map(Object.entries(KNOWN).map(([name, to]) => [signature(name), byName.get(to.toLowerCase())]));
  // Two of ours that read the same can't be told apart; ours beats an imported one.
  const only = (found: Exercise[] = []) => {
    const ours = found.filter((e) => !e.imported);
    const pick = ours.length ? ours : found;
    return pick.length === 1 ? pick[0]! : null;
  };
  return (x) => {
    const name = x.name.toLowerCase();
    const r = readName(x.name);
    const found =
      mine.get(name.slice(0, 80)) ??
      byName.get(name) ??
      known.get(signature(x.name)) ??
      // With no equipment named, the catalog's name mustn't name any either: "Triceps Extension"
      // isn't Machine Triceps Extension.
      only(r.equipment ? bare.get(`${r.equipment}|${r.bare}`) : full.get(r.full));
    return found && fits(x, found) ? found : null;
  };
}

/** The likeliest exercises for a name that has no match, best first. */
export function suggestions(x: FileExercise, exercises: Exercise[], limit = 5): Exercise[] {
  const r = readName(x.name);
  const words = new Set(r.full.split(" "));
  return exercises
    .filter((e) => fits(x, e))
    .map((e) => {
      const theirs = new Set(readName(e.name, e.equipment as Equipment).full.split(" "));
      const shared = [...words].filter((w) => theirs.has(w)).length;
      const score =
        shared / (words.size + theirs.size - shared) + (r.equipment && r.equipment === e.equipment ? 0.1 : 0);
      return { e, shared, score: score + (e.imported ? 0 : 0.05) };
    })
    .filter((s) => s.shared > 0)
    .sort((a, b) => b.score - a.score || a.e.name.localeCompare(b.e.name))
    .slice(0, limit)
    .map((s) => s.e);
}

const CATEGORY_GROUPS: Record<string, MuscleGroup> = {
  chest: "Chest",
  back: "Back",
  legs: "Legs",
  shoulders: "Shoulders",
  biceps: "Arms",
  triceps: "Arms",
  forearms: "Arms",
  arms: "Arms",
  abs: "Core",
  core: "Core",
  "full body": "Full body",
};

// First match wins, so the telling words come before the common ones ("leg curl", "upright row").
const GROUP_WORDS: [RegExp, MuscleGroup][] = [
  [/\b(squat|leg|calf|calve|glute|hip|hamstring|quad|lunge|nordic|tibialis|stepup|deadlift)\b/, "Legs"],
  [/\b(ab|crunch|plank|situp|twist|oblique|knee|woodchopper|rollout|hollow|side bend|core)\b/, "Core"],
  [/\b(lateral raise|front raise|rear delt|delt|shoulder|overhead press|military|upright|face pull|y raise)\b/, "Shoulders"],
  [/\b(curl|triceps|biceps|skullcrusher|wrist|gripper|forearm|pushdown)\b/, "Arms"],
  [/\b(chest|bench|fly|pushup|dip|pec)\b/, "Chest"],
  [/\b(row|pulldown|pullup|chinup|lat|shrug|pullover|back|trap)\b/, "Back"],
  [/\b(clean|snatch|jerk|thruster|burpee|carry|sled)\b/, "Full body"],
  [/\b(press)\b/, "Shoulders"],
];

/** A custom exercise for a name we don't have: its own name, and our best guess at the rest. */
export function customFor(x: FileExercise): ExerciseFields {
  const words = wordsOf(x.name).join(" ");
  const group =
    x.kind === "cardio"
      ? CARDIO
      : (CATEGORY_GROUPS[(x.category ?? "").toLowerCase()] ?? GROUP_WORDS.find(([re]) => re.test(words))?.[1] ?? "Other");
  return {
    name: x.name.slice(0, 80).trim(),
    equipment: readName(x.name).equipment ?? "Other",
    muscle_group: group as MuscleGroup,
    measure: x.kind === "cardio" ? "time" : x.kind,
    body_weight_pct: null,
    assisted: false,
  };
}
