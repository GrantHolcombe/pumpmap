// Why an exercise demo couldn't be shown, and telling the API, so we know how often it happens
// (docs/PERFORMANCE.md has the queries). Found 2026-12-22: Lockdown Mode on an iPhone turns WebGL
// off, and nobody could tell from "This device can't show the demo".
import { api } from "./api";
import { describeDevice } from "./device";

/** no-3d: WebGL 2 is off or missing. download: a file didn't arrive. unreadable: the browser is
 *  too old for the renderer's code. other: it broke while drawing. */
export type DemoFailure = "no-3d" | "download" | "unreadable" | "other";
export type DemoOutcome = "shown" | DemoFailure;

let works = false;
/** WebGL 2, which three.js needs. Checked before downloading anything, on a canvas of its own. */
export function hasWebGL2(): boolean {
  if (works) return true;
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    works = gl !== null;
    gl?.getExtension("WEBGL_lose_context")?.loseContext(); // browsers allow only a few at once
  } catch {
    works = false;
  }
  return works;
}

/** What went wrong while loading the files: code the browser can't read is a SyntaxError; anything
 *  else is a file that didn't arrive (browsers word that differently). */
export const loadFailure = (error: unknown): DemoFailure =>
  error instanceof SyntaxError ? "unreadable" : "download";

/** Trying again can help: the rest won't change on this browser. */
export const canRetry = (failure: DemoFailure) => failure === "download" || failure === "other";

const reported = new Set<DemoOutcome>();
/** Once per outcome per visit, so opening ten demos counts once. Never gets in the demo's way: a
 *  report that can't be sent is dropped. */
export function reportDemo(outcome: DemoOutcome): void {
  if (reported.has(outcome)) return;
  reported.add(outcome);
  api
    .reportDemo({ outcome, webgl2: hasWebGL2(), ...describeDevice(), build: import.meta.env.VITE_BUILD })
    .catch(() => reported.delete(outcome));
}

/** For tests. */
export function resetDemoSupport(): void {
  works = false;
  reported.clear();
}
