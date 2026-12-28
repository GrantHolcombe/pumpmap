import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Exercise } from "./api";
import { parseCsv } from "./import-file";
import { customFor, exercisesIn, KNOWN, matcher, suggestions, type FileExercise } from "./import-match";
import { parseFile } from "./import-file";

const [head, ...rows] = parseCsv(readFileSync(new URL("../../../backend/catalog/exercises.csv", import.meta.url), "utf8"));
const catalog = rows.map((r, i) => {
  const row = Object.fromEntries(head!.map((h, j) => [h, r[j]]));
  return {
    id: i + 1,
    name: row.name,
    equipment: row.equipment,
    muscle_group: row.muscle_group,
    measure: row.measure || "reps",
    imported: row.imported === "yes",
    custom: false,
  } as unknown as Exercise;
});

const x = (name: string, has: Partial<FileExercise["has"]> = { reps: 1 }, extra: Partial<FileExercise> = {}): FileExercise => ({
  name,
  entries: 1,
  sets: 1,
  kind: "reps",
  category: null,
  has: { reps: 0, time: 0, distance: 0, cardio: 0, ...has },
  ...extra,
});
const match = matcher(catalog);
const found = (name: string, has?: Partial<FileExercise["has"]>) => match(x(name, has))?.name ?? null;

describe("matching names", () => {
  it("only points at exercises that exist", () => {
    const names = new Set(catalog.map((e) => e.name));
    expect(Object.values(KNOWN).filter((n) => !names.has(n))).toEqual([]);
  });
  it.each([
    ["Bench Press (Barbell)", "Bench Press"],
    ["Flat Barbell Bench Press", "Bench Press"],
    ["Bench Press (Dumbbell)", "Dumbbell Bench Press"],
    ["Squat (Barbell)", "Back Squat"],
    ["Pull Up", "Pull-Up"],
    ["Pull Up (Assisted)", "Assisted Pull-Up"],
    ["Standing DB Shoulder Press", "Standing Dumbbell Press"],
    ["Cable Face Pull", "Face Pull"],
    ["Triceps Pushdown", "Triceps Pushdown"],
  ])("%s is %s", (theirs, ours) => expect(found(theirs)).toBe(ours));

  it.each(["Triceps Extension", "Iso-Lateral Low Row", "Pistol Squat", "Bench Press (Kettlebell)", "Bench Press - Close Pause"])(
    "doesn't guess at %s",
    (name) => expect(found(name)).toBeNull(),
  );
  it("won't match an exercise that logs something else", () => {
    expect(found("Plank", { time: 1 })).toBe("Plank");
    expect(found("Plank", { reps: 1 })).toBeNull();
  });
  it("prefers the person's own exercise", () => {
    const own = { ...catalog[0]!, id: 9999, name: "Lu Raise", custom: true, measure: "reps" } as Exercise;
    expect(matcher([...catalog, own])(x("lu raise"))?.id).toBe(9999);
  });
});

it("suggests close names first", () => {
  expect(suggestions(x("Triceps Extension (Barbell)"), catalog)[0]!.name).toMatch(/Triceps Extension/);
  expect(suggestions(x("Zzz"), catalog)).toEqual([]);
});

describe("a new custom exercise", () => {
  it("takes its equipment from the name and its muscles from the category, then the name", () => {
    expect(customFor(x("Machine Mid Row"))).toMatchObject({ equipment: "Machine", muscle_group: "Back", measure: "reps" });
    expect(customFor(x("Pronated BB Curls", {}, { category: "Biceps" }))).toMatchObject({ equipment: "Barbell", muscle_group: "Arms" });
    expect(customFor(x("Thing"))).toMatchObject({ equipment: "Other", muscle_group: "Other" });
    expect(customFor(x("Swimming", {}, { kind: "cardio" }))).toMatchObject({ muscle_group: "Cardio", measure: "time" });
    expect(customFor(x("y".repeat(200))).name).toHaveLength(80);
  });
  it("works out what an exercise logs from its sets", () => {
    const file = parseFile(
      "Date,Workout Name,Exercise Name,Set Order,Weight,Reps,Distance,Seconds\n" +
        ["Row,1,50,8,0,0", "Hollow Body,1,0,0,0,30", "Swimming,1,0,0,0,900", "Sled Push,1,90,0,20,0"]
          .map((r) => `2025-01-01 10:00:00,A,${r}`)
          .join("\n"),
    );
    expect(Object.fromEntries(exercisesIn(file).map((e) => [e.name, e.kind]))).toEqual({
      Row: "reps",
      "Hollow Body": "time",
      Swimming: "cardio",
      "Sled Push": "distance",
    });
  });
});
