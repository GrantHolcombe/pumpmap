import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { EXPERIMENTS } from "./experiments";
import { ALIASES } from "./lifting";
import {
  ABBREVIATIONS,
  CUSTOM,
  expandQuery,
  chipsFor,
  matchTier,
  oursFirst,
  passesChip,
  rankSearch,
  sectionsOf,
  yourExercises,
  yourExercisesCap,
  type ListExercise,
} from "./exercise-list";

let nextId = 1;
const ex = (name: string, more: Partial<ListExercise> = {}): ListExercise => ({
  id: nextId++,
  name,
  equipment: "Barbell",
  muscle_group: "Chest",
  custom: false,
  logged: 0,
  ...more,
});

describe("matchTier", () => {
  const bench = ex("Bench Press");
  it("ranks exact, starts with, contains, then other matches", () => {
    expect(matchTier("bench press", bench)).toBe(0);
    expect(matchTier("Bench", bench)).toBe(1);
    expect(matchTier("press", bench)).toBe(2);
    expect(matchTier("press bench", bench)).toBe(3); // words in any order
    expect(matchTier("barbell", bench)).toBe(3); // equipment
    expect(matchTier("squat", bench)).toBeNull();
    expect(matchTier("  ", bench)).toBeNull();
  });
  it("treats hyphens as spaces", () => {
    expect(matchTier("pull up", ex("Pull-Up"))).toBe(0);
  });
});

describe("abbreviations", () => {
  it("spells out whole abbreviation words only", () => {
    expect(expandQuery("RDL")).toBe("romanian deadlift");
    expect(expandQuery("db  bench")).toBe("dumbbell bench");
    expect(expandQuery("bench")).toBeNull();
    expect(expandQuery("rdls")).toBeNull();
  });
  it("ranks the spelled-out name as if it were typed", () => {
    expect(matchTier("RDL", ex("Romanian Deadlift"))).toBe(0);
    expect(matchTier("ohp", ex("Overhead Press"))).toBe(0);
    expect(matchTier("rdl", ex("Dumbbell Romanian Deadlift"))).toBe(2);
    expect(matchTier("db bench", ex("Dumbbell Bench Press"))).toBe(1);
    expect(matchTier("sldl", ex("Stiff-Legged Barbell Deadlift"))).toBe(3);
    expect(matchTier("rdl", ex("Deadlift"))).toBeNull();
  });
  it("still matches the query as typed", () => {
    expect(matchTier("rdl", ex("RDL", { custom: true }))).toBe(0);
    expect(matchTier("rdl", ex("My RDL", { custom: true }))).toBe(2);
    expect(matchTier("rdl", ex("Hurdle Hop"))).toBeNull();
  });
  it("typing RDL finds Romanian Deadlift first", () => {
    const list = [ex("Dumbbell Romanian Deadlift"), ex("Deadlift"), ex("Romanian Deadlift"), ex("Hurdle Hop")];
    expect(rankSearch("RDL", list, [oursFirst]).map((e) => e.name)).toEqual([
      "Romanian Deadlift",
      "Dumbbell Romanian Deadlift",
    ]);
  });
  it("finds lifts by their other names and shorthand", () => {
    const cases: [string, string][] = [
      ["sl rdl", "Kettlebell One-Legged Deadlift"],
      ["sa db row", "One-Arm Dumbbell Row"],
      ["skull crusher", "Lying Dumbbell Triceps Extension"],
      ["hex bar", "Trap Bar Deadlift"],
      ["nordic curl", "Natural Glute-Ham Raise"],
      ["captains chair", "Captain's Chair Knee Raise"],
      ["c&j", "Clean and Jerk"],
      ["ohs", "Overhead Squat"],
    ];
    for (const [query, name] of cases) expect(matchTier(query, ex(name)), query).not.toBeNull();
  });
  it("keeps a short synonym out of longer words", () => {
    expect(matchTier("pec deck", ex("Swimming (Butterfly)"))).toBeNull();
  });

  const csv = readFileSync(new URL("../../../backend/catalog/exercises.csv", import.meta.url), "utf8");
  const catalog = csv
    .trim()
    .split("\n")
    .slice(1)
    .map((line) => {
      const [name, equipment, muscle_group] = line.split(",");
      return ex(name!, { equipment: equipment!, muscle_group: muscle_group! });
    });
  it("every abbreviation finds a catalog exercise", () => {
    for (const abbr of Object.keys(ABBREVIATIONS)) {
      expect(catalog.some((e) => matchTier(abbr, e) !== null), abbr).toBe(true);
    }
  });
  it("every other-names pattern matches a catalog exercise", () => {
    for (const [re] of ALIASES) expect(catalog.some((e) => re.test(e.name)), String(re)).toBe(true);
  });
});

describe("rankSearch", () => {
  it("puts tier first, then logged, then A–Z", () => {
    const list = [
      ex("Incline Bench Press"),
      ex("Bench Press Machine", { logged: 0 }),
      ex("Bench Press"),
      ex("Close-Grip Bench Press", { logged: 9 }),
      ex("Bench Dip", { logged: 2 }),
    ];
    expect(rankSearch("bench", list).map((e) => e.name)).toEqual([
      "Bench Dip", // starts with, logged
      "Bench Press",
      "Bench Press Machine",
      "Close-Grip Bench Press", // contains, logged
      "Incline Bench Press",
    ]);
  });
  it("keeps an exact match first even over a much-used one", () => {
    const list = [ex("Back Squat Pause", { logged: 50 }), ex("Back Squat")];
    expect(rankSearch("back squat", list)[0]!.name).toBe("Back Squat");
  });
  it("applies extra keys after the tier and before logged", () => {
    const ours = ex("Curl Ours");
    const imported = ex("Curl Imported", { logged: 5 });
    const isImported = (e: ListExercise) => (e === imported ? 1 : 0);
    expect(rankSearch("curl", [imported, ours], [isImported]).map((e) => e.name)).toEqual([
      "Curl Ours",
      "Curl Imported",
    ]);
  });
  it("oursFirst puts our own (and custom) exercises before imported ones", () => {
    const list = [ex("Zottman Curl", { imported: true, logged: 20 }), ex("Barbell Curl"), ex("My Curl", { custom: true })];
    expect(rankSearch("curl", list, [oursFirst]).map((e) => e.name)).toEqual(["Barbell Curl", "My Curl", "Zottman Curl"]);
    // An exact match still beats the tier.
    expect(rankSearch("zottman curl", list, [oursFirst])[0]!.name).toBe("Zottman Curl");
  });
  it("finds nothing for an empty query", () => {
    expect(rankSearch("", [ex("Bench Press")])).toEqual([]);
  });
});

describe("yourExercises", () => {
  it("lists only what you've logged, most used first, minus Recent", () => {
    const a = ex("Row", { logged: 3 });
    const b = ex("Squat", { logged: 7 });
    const c = ex("Curl", { logged: 3 });
    const d = ex("Never");
    const e = ex("In Recent", { logged: 20 });
    expect(yourExercises([a, b, c, d, e], new Set([e.id])).map((x) => x.name)).toEqual([
      "Squat",
      "Curl",
      "Row",
    ]);
  });
});

describe("yourExercisesCap", () => {
  const list = Array.from({ length: 33 }, (_, i) => ex(`Lift ${i}`, { logged: 33 - i }));
  it.each([
    ["5", 5],
    ["10", 10],
    ["20", 20],
    ["all", 33],
  ])("%s shows %i of 33, most used first", (variant, count) => {
    const shown = yourExercises(list).slice(0, yourExercisesCap(variant));
    expect(shown).toHaveLength(count);
    expect(shown[0]!.name).toBe("Lift 0");
  });
  it("has a length for every variant of the experiment", () => {
    const { variants } = EXPERIMENTS.find((e) => e.id === "your-exercises-length")!;
    for (const v of variants) expect(yourExercisesCap(v.id), v.id).toBeGreaterThan(0);
  });
});

describe("sectionsOf", () => {
  it("lists our own exercises before imported ones in a section, each A–Z", () => {
    const [legs] = sectionsOf([
      ex("Alternate Leg Diagonal Bound", { muscle_group: "Legs", imported: true }),
      ex("Zercher Squat", { muscle_group: "Legs", imported: true }),
      ex("Back Squat", { muscle_group: "Legs" }),
      ex("My Sled Push", { muscle_group: "Legs", custom: true }),
    ]);
    expect(legs!.exercises.map((e) => e.name)).toEqual([
      "Back Squat",
      "My Sled Push",
      "Alternate Leg Diagonal Bound",
      "Zercher Squat",
    ]);
  });
  it("groups by muscle in browsing order, each A–Z", () => {
    const sections = sectionsOf([
      ex("Treadmill", { muscle_group: "Cardio" }),
      ex("Squat", { muscle_group: "Legs" }),
      ex("Fly", { muscle_group: "Chest" }),
      ex("Bench", { muscle_group: "Chest" }),
      ex("Neck Curl", { muscle_group: "Neck" }),
    ]);
    expect(sections.map((s) => s.group)).toEqual(["Chest", "Legs", "Cardio", "Neck"]);
    expect(sections[0]!.exercises.map((e) => e.name)).toEqual(["Bench", "Fly"]);
  });
  it("handles a catalog of ~800", () => {
    const groups = ["Chest", "Back", "Legs", "Arms"];
    const big = Array.from({ length: 800 }, (_, i) => ex(`Lift ${i}`, { muscle_group: groups[i % 4]! }));
    const sections = sectionsOf(big);
    expect(sections).toHaveLength(4);
    expect(sections.reduce((n, s) => n + s.exercises.length, 0)).toBe(800);
  });
});

describe("chips", () => {
  it("offers Custom first once you have one", () => {
    expect(chipsFor([ex("A", { equipment: "Cable" }), ex("B")])).toEqual(["Barbell", "Cable"]);
    expect(chipsFor([ex("A", { custom: true, equipment: "Cable" })])).toEqual([CUSTOM, "Cable"]);
  });
  it("filters by equipment or Custom", () => {
    const mine = ex("Mine", { custom: true, equipment: "Cable" });
    expect(passesChip(mine, null)).toBe(true);
    expect(passesChip(mine, CUSTOM)).toBe(true);
    expect(passesChip(mine, "Cable")).toBe(true);
    expect(passesChip(mine, "Barbell")).toBe(false);
  });
});
