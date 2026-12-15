import { describe, expect, it } from "vitest";
import { currentChoices, EXPERIMENTS, resolveVariant, type Experiment } from "./experiments";

// A made-up experiment: none are running now, but the mechanism stays for the next trial.
const layout: Experiment = {
  id: "home-layout",
  label: "Home layout",
  description: "",
  variants: [
    { id: "list", label: "List" },
    { id: "grid", label: "Grid" },
  ],
  default: "list",
};

describe("resolveVariant", () => {
  it("gives everyone who isn't in beta the default", () => {
    expect(resolveVariant(layout, null)).toBe("list");
    expect(resolveVariant(layout, { beta: false, experiments: { "home-layout": "grid" } })).toBe("list");
  });

  it("uses a beta tester's choice", () => {
    expect(resolveVariant(layout, { beta: true, experiments: { "home-layout": "grid" } })).toBe("grid");
  });

  it("falls back to the default for unknown or retired choices", () => {
    expect(resolveVariant(layout, { beta: true, experiments: { "home-layout": "retired-one" } })).toBe("list");
    expect(resolveVariant(layout, { beta: true, experiments: {} })).toBe("list");
  });
});

describe("currentChoices", () => {
  it("drops choices for experiments that have ended", () => {
    const stored = { "after-log": "keep-flash", "home-layout": "grid" };
    expect(currentChoices(stored, [layout])).toEqual({ "home-layout": "grid" });
    expect(currentChoices(stored, [])).toEqual({});
    expect(currentChoices(undefined, [layout])).toEqual({});
  });
});

it("every experiment's default is one of its variants, and ids are API-safe slugs", () => {
  for (const e of EXPERIMENTS) {
    expect(e.variants.map((v) => v.id)).toContain(e.default);
    for (const id of [e.id, ...e.variants.map((v) => v.id)]) expect(id).toMatch(/^[a-z0-9-]{1,40}$/);
  }
});
