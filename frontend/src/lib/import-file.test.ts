import { describe, expect, it } from "vitest";
import { buildEntries, momentOf, parseCsv, parseFile, readDate, toNumber, toSeconds, type Target } from "./import-file";

const NOW = new Date("2026-12-28T12:00:00");
const only = (kind: Target["kind"], extra: Partial<Target> = {}): Target => ({ index: 0, kind, ...extra });
const build = (text: string, targets: Record<string, Target>, unit: "lb" | "kg" = "lb") =>
  buildEntries(parseFile(text), new Map(Object.entries(targets)), unit, NOW);

const HEVY = `"title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_lbs","reps","distance_miles","duration_seconds","rpe"
"Push","30 Jun 2025, 19:56","30 Jun 2025, 20:40","","Bench Press (Barbell)",,"Elbows in",0,"warmup",47.51,10,,,
"Push","30 Jun 2025, 19:56","30 Jun 2025, 20:40","","Bench Press (Barbell)",,"Elbows in",1,"normal",184.99,5,,,8.5
"Push","30 Jun 2025, 19:56","30 Jun 2025, 20:40","","Bench Press (Barbell)",,"Elbows in",2,"dropset",61.73,8,,,
"Push","30 Jun 2025, 19:56","30 Jun 2025, 20:40","","Plank",,"",0,"normal",,,,60,
"Push","30 Jun 2025, 19:56","30 Jun 2025, 20:40","","Treadmill",,"",0,"normal",,,1.5,900,
`;

const STRONG_A = `Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE
2025-02-24 15:10:32,"Legs, heavy",1h,"Squat (Barbell)",W,20,5,0,0,"","",
2025-02-24 15:10:32,"Legs, heavy",1h,"Squat (Barbell)",1,100,5,0,0,"said ""go""","",
2025-02-24 15:10:32,"Legs, heavy",1h,"Squat (Barbell)",Rest Timer,0,0,0,120,"","",
2025-02-24 15:10:32,"Legs, heavy",1h,"Squat (Barbell)",Note,0,0,0,0,"Knees out","",
2025-02-26 15:00:00,"Legs, heavy",1h,"Squat (Barbell)",1,100,5,0,0,"","",
2025-02-26 15:00:00,"Legs, heavy",1h,"Squat (Barbell)",2,100,5,0,0,"","",
`;

const STRONG_B = `Workout #;Date;Workout Name;Duration (sec);Exercise Name;Set Order;Weight (kg);Reps;RPE;Distance (meters);Seconds;Notes;Workout Notes
1;2025-02-24 15:10:32;Row;100;Farmer's Walk;1;32,5;0;;40;0;;
1;2025-02-24 15:10:32;Row;100;Farmer's Walk;Rest Timer;;;;;90;;
`;

const FITNOTES = `Date,Exercise,Category,Weight,Weight Unit,Reps,Distance,Distance Unit,Time,Comment
2025-03-01,Flat Barbell Bench Press,Chest,60.0,kgs,8,,,,felt good
2025-03-01,Flat Barbell Bench Press,Chest,135.0,lbs,8,,,,
2025-03-01,Running (Outdoor),Cardio,,,,5.0,km,0:25:30,
`;

describe("reading CSV", () => {
  it("handles quotes, line breaks inside them, a BOM and CRLF", () => {
    expect(parseCsv('\uFEFFa,b\r\n"x, ""y""\nz",2\r\n\r\n')).toEqual([["a", "b"], ['x, "y"\nz', "2"]]);
  });
  it("finds the separator", () => {
    expect(parseCsv("a;b;c\n1,5;2;3")).toEqual([["a", "b", "c"], ["1,5", "2", "3"]]);
    expect(parseCsv("a\tb\n1\t2")[1]).toEqual(["1", "2"]);
  });
  it("reads numbers with either decimal mark", () => {
    expect(["47.5", "47,5", "1,047.5", "", "x"].map(toNumber)).toEqual([47.5, 47.5, 1047.5, 0, 0]);
  });
  it("reads times", () => {
    expect(["0:10:00", "1:30", "45", ""].map(toSeconds)).toEqual([600, 90, 45, 0]);
  });
  it("reads each app's dates, and refuses ones that don't exist", () => {
    expect(readDate("30 Jun 2025, 19:56")).toBe("2025-06-30T19:56:00");
    expect(readDate("2025-02-24 15:10:32")).toBe("2025-02-24T15:10:32");
    expect(readDate("2025-02-24")).toBe("2025-02-24");
    expect(readDate("2025-02-31")).toBeNull();
    expect(readDate("yesterday")).toBeNull();
  });
  it("puts a day with no time at noon, or now while noon is still to come", () => {
    const morning = new Date("2026-12-28T08:00:00");
    expect(momentOf("2026-12-27", morning)).toEqual(new Date("2026-12-27T12:00:00"));
    expect(momentOf("2026-12-28", morning)).toEqual(morning);
  });
});

describe("Hevy", () => {
  it("keeps set types, RPE and one note, and undoes kg rounding in pounds", () => {
    const { entries, sets } = build(HEVY, {
      "Bench Press (Barbell)": only("reps"),
      Plank: { index: 1, kind: "time" },
      Treadmill: { index: 2, kind: "cardio" },
    });
    expect(sets).toBe(5);
    expect(entries[0]).toMatchObject({
      key: "2025-06-30T19:56:00|Bench Press (Barbell)|0",
      unit: "lb",
      performed_at: new Date("2025-06-30T19:56:00").toISOString(),
      set_details: [
        { weight: 47.5, reps: 10, kind: "warmup", note: "Elbows in" },
        { weight: 185, reps: 5, rpe: 8.5 },
        { weight: 61.73, reps: 8, kind: "drop" },
      ],
    });
    expect(entries[1]).toMatchObject({ exercise: 1, weight: 0, seconds: 60, sets: 1 });
    expect(entries[2]).toMatchObject({ exercise: 2, duration_seconds: 900, cardio_distance: 1.5 });
  });
});

describe("Strong", () => {
  it("asks for the unit, skips rest timers and puts a note row on the first set", () => {
    expect(parseFile(STRONG_A).needsUnit).toBe(true);
    const { entries, sets } = build(STRONG_A, { "Squat (Barbell)": only("reps") }, "kg");
    expect(sets).toBe(4);
    expect(entries[0]).toMatchObject({
      unit: "kg",
      set_details: [
        { weight: 20, reps: 5, kind: "warmup", note: "Knees out" },
        { weight: 100, reps: 5, note: 'said "go"' },
      ],
    });
    // Identical plain sets are a quick entry.
    expect(entries[1]).toMatchObject({ weight: 100, reps: 5, sets: 2 });
  });
  it("reads the layout with semicolons and units in the headers", () => {
    const file = parseFile(STRONG_B);
    expect(file.needsUnit).toBe(false);
    const { entries } = build(STRONG_B, { "Farmer's Walk": only("distance") });
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ unit: "kg", weight: 32.5, distance: 40, sets: 1 });
  });
});

describe("FitNotes", () => {
  it("makes an entry per unit, at noon, with stable keys", () => {
    const { entries } = build(FITNOTES, {
      "Flat Barbell Bench Press": only("reps"),
      "Running (Outdoor)": { index: 1, kind: "cardio" },
    });
    expect(entries.map((e) => [e.key, e.unit])).toEqual([
      ["2025-03-01|Flat Barbell Bench Press|0", "kg"],
      ["2025-03-01|Flat Barbell Bench Press|1", "lb"],
      ["2025-03-01|Running (Outdoor)|0", "lb"],
    ]);
    expect(entries[0]!.performed_at).toBe(new Date("2025-03-01T12:00:00").toISOString());
    // 5 km in the person's own unit.
    expect(entries[2]).toMatchObject({ duration_seconds: 1530, cardio_distance: 3.11 });
  });
});

describe("what can't be kept", () => {
  const strong = (rows: string) => `Date,Workout Name,Exercise Name,Set Order,Weight,Reps,Distance,Seconds\n${rows}`;
  it("counts sets with no reps, a silly weight or a future date", () => {
    const { entries, lost } = build(
      strong("2025-01-01 10:00:00,A,Row,1,50,0,0,0\n2025-01-01 10:00:00,A,Row,2,50,8,0,0\n2025-01-01 10:00:00,A,Row,3,99999,8,0,0\n2030-01-01 10:00:00,A,Row,1,50,8,0,0"),
      { Row: only("reps") },
    );
    expect(entries).toHaveLength(1);
    expect(lost.get("Row")).toBe(3);
  });
  it("leaves out exercises with no target", () => {
    expect(build(STRONG_A, {}).entries).toEqual([]);
  });
  it("reads an assist written as a negative weight", () => {
    const text = strong("2025-01-01 10:00:00,A,Pull Up (Assisted),1,-40,8,0,0");
    expect(build(text, { "Pull Up (Assisted)": only("reps", { assisted: true }) }).entries[0]).toMatchObject({ weight: 40 });
    expect(build(text, { "Pull Up (Assisted)": only("reps") }).entries).toEqual([]);
  });
  it("splits more than 100 sets", () => {
    const rows = Array.from({ length: 130 }, (_, i) => `2025-01-01 10:00:00,A,Row,${i + 1},${i},8,0,0`).join("\n");
    const { entries } = build(strong(rows), { Row: only("reps") });
    expect(entries.map((e) => e.key.at(-1))).toEqual(["0", "1"]);
  });
  it("counts rows it can't read, and explains a file it doesn't know", () => {
    expect(parseFile(strong("soon,A,Row,1,50,8,0,0\n2025-01-01 10:00:00,A,Row,1,50,8,0,0")).unreadable).toBe(1);
    expect(() => parseFile("name,age\nx,1")).toThrow(/doesn't look like/);
    expect(() => parseFile("")).toThrow(/doesn't look like/);
    expect(() => parseFile(strong(""))).toThrow(/no workouts/);
  });
});
