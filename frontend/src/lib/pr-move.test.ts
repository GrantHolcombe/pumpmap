// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const decode = vi.fn(async () => {});
beforeEach(() => {
  vi.resetModules(); // what's been fetched is remembered in the module
  decode.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal("Image", class { src = ""; decode = decode; });
});
afterEach(() => vi.unstubAllGlobals());

it("is ready once fetched, one build at a time and only once", async () => {
  const { loadMove, readyMove } = await import("./pr-move");
  expect(readyMove("hips")).toBeUndefined();
  await Promise.all([loadMove("hips"), loadMove("hips")]);
  expect(readyMove("hips")).toContain("pr-move-hips");
  expect(readyMove("shoulders")).toBeUndefined();
  await loadMove("hips");
  expect(decode).toHaveBeenCalledTimes(1);
});

it("tries again after a failed download", async () => {
  const { loadMove, readyMove } = await import("./pr-move");
  decode.mockRejectedValueOnce(new Error("offline"));
  await loadMove("shoulders");
  expect(readyMove("shoulders")).toBeUndefined();
  await loadMove("shoulders");
  expect(readyMove("shoulders")).toBeDefined();
});

it("isn't fetched when the person asked to save data", async () => {
  vi.stubGlobal("navigator", { connection: { saveData: true } });
  const { loadMove } = await import("./pr-move");
  await loadMove("shoulders");
  expect(decode).not.toHaveBeenCalled();
});
