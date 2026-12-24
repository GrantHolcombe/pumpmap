// @vitest-environment happy-dom
import fs from "node:fs";
import path from "node:path";
import { compileStyle, parse } from "@vue/compiler-sfc";
import { mount } from "@vue/test-utils";
import { transform } from "lightningcss";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CELEBRATION_MS } from "../lib/confetti";
import { MOVE_MS, loadMove, readyMove } from "../lib/pr-move";
import { session } from "../lib/session";
import PrCelebration from "./PrCelebration.vue";

const pr = { records: "Heaviest weight, Best est. 1RM", lift: "145 lb × 8 reps × 3 sets" };

vi.mock("../lib/pr-move", async (original) => ({
  ...(await original<typeof import("../lib/pr-move")>()),
  loadMove: vi.fn(async () => {}),
  readyMove: vi.fn(),
}));

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.mocked(readyMove).mockReset();
  session.user = null;
});

function show(celebration: typeof pr | null = pr) {
  return mount(PrCelebration, { props: { celebration }, attachTo: document.body });
}

describe("PrCelebration", () => {
  it("shows nothing until there's a PR", () => {
    expect(show(null).find(".celebration").exists()).toBe(false);
  });

  it("puts New PR!, the records and the lift in the middle, over confetti", () => {
    const w = show();
    const status = w.get("[role=status]");
    expect(status.text()).toContain("New PR!");
    expect(status.text()).toContain("Heaviest weight, Best est. 1RM");
    expect(status.text()).toContain("145 lb × 8 reps × 3 sets");
    expect(w.findAll(".confetti span").length).toBeGreaterThan(50);
    w.unmount();
  });

  it("clears itself after the confetti, or sooner with a tap anywhere", async () => {
    const w = show();
    expect(w.find("button").exists()).toBe(false);
    vi.advanceTimersByTime(CELEBRATION_MS - 1);
    expect(w.emitted("close")).toBeUndefined();
    vi.advanceTimersByTime(1);
    expect(w.emitted("close")).toHaveLength(1);

    const again = show();
    await again.get(".celebration").trigger("click");
    expect(again.emitted("close")).toHaveLength(1);
    w.unmount();
    again.unmount();
  });

  it("Escape clears it", () => {
    const w = show();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(w.emitted("close")).toHaveLength(1);
    w.unmount();
  });

  it("no confetti with reduced motion", () => {
    const original = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: q.includes("reduce") })) as typeof window.matchMedia;
    const w = show();
    expect(w.findAll(".confetti span")).toHaveLength(0);
    expect(w.text()).toContain("New PR!");
    w.unmount();
    window.matchMedia = original;
  });

  it("shows the mannequin's move above the text, in the person's build, hidden from screen readers", () => {
    session.user = { id: 1, email: "a@example.com", unit: "lb", body_shape: "hips" };
    vi.mocked(readyMove).mockImplementation((shape) => `/move-${shape}.webp`);
    const w = show();
    const move = w.get(".move");
    expect(move.attributes("aria-hidden")).toBe("true");
    expect(move.attributes("style")).toContain("/move-hips.webp");
    expect(MOVE_MS).toBeLessThan(CELEBRATION_MS); // it finishes, and holds, before the screen clears
    w.unmount();
  });

  it("goes without the mannequin when it hasn't downloaded, and fetches it for next time", () => {
    const w = show();
    expect(w.find(".move").exists()).toBe(false);
    expect(w.text()).toContain("New PR!");
    expect(loadMove).toHaveBeenCalledWith("shoulders");
    w.unmount();
  });

  it("starts fresh confetti for the next PR", async () => {
    const w = show();
    const first = w.get(".confetti span").attributes("style");
    await w.setProps({ celebration: null });
    await w.setProps({ celebration: { ...pr } });
    expect(w.get(".confetti span").attributes("style")).not.toBe(first);
    w.unmount();
  });
});

// The production build minifies the CSS (dev doesn't): make sure the burst survives it, as
// AppLoader.test.ts does for the loader.
describe("PrCelebration after minifying", () => {
  const file = path.join(import.meta.dirname, "PrCelebration.vue");
  const { descriptor } = parse(fs.readFileSync(file, "utf8"), { filename: file });
  const scoped = compileStyle({ source: descriptor.styles[0]!.content, filename: file, id: "data-v-test", scoped: true });
  const css = transform({ filename: "c.css", code: Buffer.from(scoped.code), minify: true }).code.toString();

  it("keeps both halves of the mannequin's animation, and none of it with reduced motion", () => {
    const rules = [...css.matchAll(/\.move\[data-v-test\]\{([^}]*)\}/g)].map((m) => m[1]!);
    const main = rules.find((r) => r.includes("move-across"))!;
    expect(main).toContain("move-down-test");
    expect(main.match(/jump-none/g)).toHaveLength(2);
    expect(rules.some((r) => /^animation:(none|auto)/.test(r))).toBe(true);
  });

  it("keeps each piece's burst animation with its own timing", () => {
    const decls = /\.confetti span\[data-v-test\]\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(decls).toMatch(/animation:/);
    expect(decls).not.toMatch(/animation:none/);
    expect(decls).toContain("burst-test");
    expect(decls).toContain("var(--duration)");
    expect(decls).toContain("var(--delay)");
  });
});
