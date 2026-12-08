// @vitest-environment happy-dom
import fs from "node:fs";
import path from "node:path";
import { compileStyle, parse } from "@vue/compiler-sfc";
import { mount } from "@vue/test-utils";
import { transform } from "lightningcss";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CELEBRATION_MS } from "../lib/confetti";
import PrCelebration from "./PrCelebration.vue";

const pr = { records: "Heaviest weight, Best est. 1RM", lift: "145 lb × 8 reps × 3 sets" };

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function show(dismiss: "auto" | "tap", celebration: typeof pr | null = pr) {
  return mount(PrCelebration, { props: { celebration, dismiss }, attachTo: document.body });
}

describe("PrCelebration", () => {
  it("shows nothing until there's a PR", () => {
    expect(show("auto", null).find(".celebration").exists()).toBe(false);
  });

  it("puts New PR!, the records and the lift in the middle, over confetti", () => {
    const w = show("auto");
    const status = w.get("[role=status]");
    expect(status.text()).toContain("New PR!");
    expect(status.text()).toContain("Heaviest weight, Best est. 1RM");
    expect(status.text()).toContain("145 lb × 8 reps × 3 sets");
    expect(w.findAll(".confetti span").length).toBeGreaterThan(50);
    w.unmount();
  });

  it("auto: clears itself after the confetti, or sooner with a tap anywhere", async () => {
    const w = show("auto");
    expect(w.find("button").exists()).toBe(false);
    vi.advanceTimersByTime(CELEBRATION_MS - 1);
    expect(w.emitted("close")).toBeUndefined();
    vi.advanceTimersByTime(1);
    expect(w.emitted("close")).toHaveLength(1);

    const again = show("auto");
    await again.get(".celebration").trigger("click");
    expect(again.emitted("close")).toHaveLength(1);
    w.unmount();
    again.unmount();
  });

  it("tap: stays until Nice! is tapped, which has focus; a stray tap doesn't clear it", async () => {
    const w = show("tap");
    await vi.runAllTimersAsync();
    expect(w.emitted("close")).toBeUndefined();
    expect(w.get(".celebration").attributes("role")).toBe("dialog");
    await w.get(".celebration").trigger("click");
    expect(w.emitted("close")).toBeUndefined();
    expect(document.activeElement?.textContent?.trim()).toBe("Nice!");
    await w.get("button").trigger("click");
    expect(w.emitted("close")).toHaveLength(1);
    w.unmount();
  });

  it("Escape clears it in either variant", () => {
    for (const dismiss of ["auto", "tap"] as const) {
      const w = show(dismiss);
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      expect(w.emitted("close")).toHaveLength(1);
      w.unmount();
    }
  });

  it("no confetti with reduced motion", () => {
    const original = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: q.includes("reduce") })) as typeof window.matchMedia;
    const w = show("auto");
    expect(w.findAll(".confetti span")).toHaveLength(0);
    expect(w.text()).toContain("New PR!");
    w.unmount();
    window.matchMedia = original;
  });

  it("starts fresh confetti for the next PR", async () => {
    const w = show("tap");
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

  it("keeps each piece's burst animation with its own timing", () => {
    const decls = /\.confetti span\[data-v-test\]\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(decls).toMatch(/animation:/);
    expect(decls).not.toMatch(/animation:none/);
    expect(decls).toContain("burst-test");
    expect(decls).toContain("var(--duration)");
    expect(decls).toContain("var(--delay)");
  });
});
