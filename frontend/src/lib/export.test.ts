import { describe, expect, it } from "vitest";
import { bodyStatsCsv, csvField, entryRows, exportFileName, localParts, logCsv, type ExportedEntry } from "./export";

const entry = (over: Partial<ExportedEntry> = {}): ExportedEntry => ({
  performed_at: "2026-12-03T02:30:00+00:00",
  exercise: "Bench Press",
  equipment: "Barbell",
  muscle_group: "Chest",
  workout: null,
  unit: "lb",
  weight: 135,
  reps: 8,
  sets: 3,
  duration_seconds: null,
  set_details: [],
  ...over,
});

describe("csvField", () => {
  it("leaves plain values alone and empties nulls", () => {
    expect(csvField("Bench Press")).toBe("Bench Press");
    expect(csvField(135.5)).toBe("135.5");
    expect(csvField(null)).toBe("");
  });

  it("quotes commas, quotes and line breaks", () => {
    expect(csvField('Curl, "21s"')).toBe('"Curl, ""21s"""');
    expect(csvField("a\nb")).toBe('"a\nb"');
  });

  it("stops custom names from running as spreadsheet formulas", () => {
    expect(csvField("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvField("@sum")).toBe("'@sum");
    expect(csvField("-Pullups")).toBe("'-Pullups");
    expect(csvField(-5)).toBe("-5"); // numbers are never names
  });
});

describe("localParts", () => {
  it("uses the time zone, across midnight and daylight saving", () => {
    // 02:30 UTC on Dec 3 is still Dec 2 in California (PST, UTC-8).
    expect(localParts("2026-12-03T02:30:00+00:00", "America/Los_Angeles")).toEqual(["2026-12-02", "18:30"]);
    // In July it's PDT (UTC-7).
    expect(localParts("2026-07-03T02:30:00+00:00", "America/Los_Angeles")).toEqual(["2026-07-02", "19:30"]);
    expect(localParts("2026-12-03T02:30:00+00:00", "UTC")).toEqual(["2026-12-03", "02:30"]);
  });
});

describe("entryRows", () => {
  const tz = "UTC";

  it("gives a quick entry one row per set", () => {
    expect(entryRows(entry(), tz)).toEqual([
      ["2026-12-03", "02:30", "Bench Press", "Chest", "Barbell", null, 1, 135, "lb", 8, null, null, null, null, null, null, null],
      ["2026-12-03", "02:30", "Bench Press", "Chest", "Barbell", null, 2, 135, "lb", 8, null, null, null, null, null, null, null],
      ["2026-12-03", "02:30", "Bench Press", "Chest", "Barbell", null, 3, 135, "lb", 8, null, null, null, null, null, null, null],
    ]);
  });

  it("gives cardio one row, with its distance if it has one", () => {
    const run = { exercise: "Treadmill", equipment: "Machine", muscle_group: "Cardio", weight: null, reps: null, sets: null };
    const start = ["2026-12-03", "02:30", "Treadmill", "Cardio", "Machine", null];
    const none = [null, null, null, null];
    expect(entryRows(entry({ ...run, duration_seconds: 1500, distance: 5, distance_unit: "km" }), tz)).toEqual([
      [...start, ...none, 1500, ...none, 5, "km"],
    ]);
    expect(entryRows(entry({ ...run, duration_seconds: 1500 }), tz)).toEqual([
      [...start, ...none, 1500, ...none, null, null],
    ]);
  });

  it("gives a per-set entry its own sets, in the workout", () => {
    const rows = entryRows(
      entry({ workout: "Push", weight: 205, reps: 3, sets: 2, set_details: [{ weight: 95, reps: 10, kind: "warmup" }, { weight: 205, reps: 3, rpe: 8.5, note: "belt" }] }),
      tz,
    );
    expect(rows.map((r) => [...r.slice(5, 10), ...r.slice(11, 14)])).toEqual([
      ["Push", 1, 95, "lb", 10, "Warm-up", null, null],
      ["Push", 2, 205, "lb", 3, null, 8.5, "belt"],
    ]);
  });

  it("gives holds their seconds and carries their distance and its unit", () => {
    const plank = entryRows(
      entry({ exercise: "Plank", weight: 0, reps: null, seconds: 60, sets: 2 }),
      tz,
    );
    expect(plank.map((r) => [r[9], ...r.slice(14)])).toEqual([
      [null, 60, null, null],
      [null, 60, null, null],
    ]);
    const carry = entryRows(
      entry({
        exercise: "Farmer's Carry",
        unit: "kg",
        weight: 70,
        reps: null,
        sets: 1,
        distance: 40,
        distance_unit: "m",
        set_details: [{ weight: 70, distance: 40 }],
      }),
      tz,
    );
    expect(carry.map((r) => [r[7], r[8], r[9], ...r.slice(14)])).toEqual([[70, "kg", null, null, 40, "m"]]);
  });

  it("gives cardio one row with the duration", () => {
    const rows = entryRows(
      entry({ exercise: "Treadmill", weight: null, reps: null, sets: null, duration_seconds: 1200 }),
      tz,
    );
    expect(rows).toEqual([["2026-12-03", "02:30", "Treadmill", "Chest", "Barbell", null, null, null, null, null, 1200, null, null, null, null, null, null]]);
  });
});

describe("logCsv", () => {
  it("starts with a BOM and the header, one CRLF line per row", () => {
    const csv = logCsv([entry({ sets: 1 })], "UTC");
    expect(csv.startsWith("﻿Date,Time,Exercise,")).toBe(true);
    expect(csv.split("\r\n")).toEqual([
      "﻿Date,Time,Exercise,Muscle group,Equipment,Workout,Set,Weight,Unit,Reps,Duration (seconds),Set type,RPE,Note,Hold (seconds),Distance,Distance unit",
      "2026-12-03,02:30,Bench Press,Chest,Barbell,,1,135,lb,8,,,,,,,",
      "",
    ]);
  });

  it("is just the header for an empty log", () => {
    expect(logCsv([], "UTC").split("\r\n").length).toBe(2);
  });
});

it("names the file by today's date", () => {
  expect(exportFileName(new Date("2026-12-03T12:00:00Z"))).toMatch(/^pumpmap-log-2026-12-0[34]\.csv$/);
});

describe("bodyStatsCsv", () => {
  it("is one row per measurement, in the unit entered and the phone's time zone", () => {
    const csv = bodyStatsCsv(
      [
        { measured_at: "2026-12-03T02:30:00+00:00", kind: "weight", value: 181.4, unit: "lb" },
        { measured_at: "2026-12-04T15:00:00+00:00", kind: "body_fat", value: 18.5, unit: "%" },
        { measured_at: "2026-12-04T15:00:00+00:00", kind: "height", value: 178, unit: "cm" },
      ],
      "America/Los_Angeles",
    );
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv.slice(1).trim().split("\r\n")).toEqual([
      "Date,Time,Measurement,Value,Unit",
      "2026-12-02,18:30,Weight,181.4,lb",
      "2026-12-04,07:00,Body fat,18.5,%",
      "2026-12-04,07:00,Height,178,cm",
    ]);
  });

  it("names the file for what's in it", () => {
    expect(exportFileName(new Date(2026, 11, 8, 12), "body-stats")).toBe("pumpmap-body-stats-2026-12-08.csv");
  });
});
