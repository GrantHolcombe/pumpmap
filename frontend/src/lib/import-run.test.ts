import { describe, expect, it, vi } from "vitest";
import { ApiError, type Exercise, type ImportStatus } from "./api";
import { parseFile } from "./import-file";
import { exercisesIn } from "./import-match";
import { firstChoices, planImport, sendImport, watchImport, type Choice, type ImportApi, type Plan } from "./import-run";

const file = parseFile(
  "Date,Workout Name,Exercise Name,Set Order,Weight,Reps,Distance,Seconds\n" +
    ["Row,1,50,0,0,0", "Bench,1,60,8,0,0", "Curl,1,20,8,0,0"].map((r) => `2025-01-01 10:00:00,A,${r}`).join("\n"),
);
const status = (over: Partial<ImportStatus> = {}): ImportStatus => ({
  id: 7, source: "strong", status: "saving", total: 3, saved: 0, added: 0, created_at: "", finished_at: null, entries: 0, edited: 0, ...over,
});
const fake = (over: Partial<ImportApi> = {}): ImportApi => ({
  createImport: vi.fn(async () => status({ status: "uploading" })),
  sendImportRows: vi.fn(async () => {}),
  saveImport: vi.fn(async () => status()),
  importStatus: vi.fn(async () => status({ status: "done", saved: 3, added: 3 })),
  ...over,
});
const now = async () => {};

describe("planning", () => {
  it("sends only exercises with something to log, numbered from 0", () => {
    const bench = { id: 5, muscle_group: "Chest", measure: "reps" } as Exercise;
    const choices = firstChoices(exercisesIn(file), (x) => (x.name === "Bench" ? bench : null), [], "strong");
    const plan = planImport(file, choices, "kg");
    // Row has no reps, so it isn't made.
    expect(plan.exercises.map((e) => ("id" in e ? e.id : e.create.name)).sort()).toEqual([5, "Curl"]);
    expect(plan.entries.map((e) => e.exercise).sort()).toEqual([0, 1]);
    expect(plan.lost.get("Row")).toBe(1);
  });
  it("leaves out skipped names", () => {
    const skip = new Map<string, Choice>(["Row", "Bench", "Curl"].map((n) => [n, { type: "skip" }]));
    expect(planImport(file, skip, "kg")).toMatchObject({ entries: [], exercises: [], sets: 0 });
  });
  it("renames a new exercise when one of theirs has the name but logs something else", () => {
    const mine = { name: "curl", custom: true } as Exercise;
    const c = firstChoices(exercisesIn(file), () => null, [mine], "strong").get("Curl");
    expect(c).toMatchObject({ type: "custom", fields: { name: "Curl (Strong)" } });
  });
});

describe("sending", () => {
  const plan = { entries: Array.from({ length: 1100 }, (_, i) => ({ key: String(i) })), exercises: [], sets: 0, lost: new Map() } as unknown as Plan;
  it("goes in pieces of 500 and tries a dropped one again", async () => {
    let calls = 0;
    const sendImportRows = vi.fn(async () => {
      if (++calls === 2) throw new ApiError(0, "offline");
    });
    const progress: number[] = [];
    const imp = await sendImport(fake({ sendImportRows }), "strong", plan, (n) => progress.push(n), now);
    expect(sendImportRows.mock.calls.map((c) => (c as unknown[])[1])).toEqual([0, 500, 500, 1000]);
    expect(progress).toEqual([500, 1000, 1100]);
    expect(imp.status).toBe("saving");
  });
  it("gives up on a refusal", async () => {
    const sendImportRows = vi.fn(async () => {
      throw new ApiError(422, "no");
    });
    await expect(sendImport(fake({ sendImportRows }), "strong", plan, () => {}, now)).rejects.toThrow("no");
    expect(sendImportRows).toHaveBeenCalledOnce();
  });
});

describe("watching", () => {
  it("ends when it's done", async () => {
    expect((await watchImport(fake(), status(), () => {}, () => false, now)).added).toBe(3);
  });
  it("gives a stuck import another push", async () => {
    const saveImport = vi.fn(async () => status({ status: "done" }));
    const importStatus = vi.fn(async () => status());
    await watchImport(fake({ saveImport, importStatus }), status(), () => {}, () => false, now);
    expect(importStatus).toHaveBeenCalledTimes(15);
    expect(saveImport).toHaveBeenCalledOnce();
  });
  it("stops when the screen is left", async () => {
    const api = fake();
    await watchImport(api, status(), () => {}, () => true, now);
    expect(api.importStatus).not.toHaveBeenCalled();
  });
});
