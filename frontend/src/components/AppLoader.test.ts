// The loader's animation (LoaderMark.vue) must survive the production build: a minifier once turned its shared
// animation shorthand into "animation: none", so on pumpmap.app the barbell stood still and only
// the end-of-loop fade showed. Dev doesn't minify, so this compiles the component's CSS and
// minifies it with Lightning CSS, as `vite build` does (build.cssMinify's default).
import fs from "node:fs";
import path from "node:path";
import { compileStyle, parse } from "@vue/compiler-sfc";
import { transform } from "lightningcss";
import { describe, expect, it } from "vitest";

function builtCss(): string {
  const file = path.join(import.meta.dirname, "LoaderMark.vue");
  const { descriptor } = parse(fs.readFileSync(file, "utf8"), { filename: file });
  const scoped = compileStyle({ source: descriptor.styles[0]!.content, filename: file, id: "data-v-test", scoped: true });
  return transform({ filename: "loader.css", code: Buffer.from(scoped.code), minify: true }).code.toString();
}

/** The declarations of the first rule (outside @media) for a selector. */
function rule(css: string, selector: string): string {
  const outside = css.replace(/@media[^{]*\{(?:[^{}]*\{[^}]*\})*[^}]*\}/g, "");
  const escaped = selector.replace(/[.[\]]/g, (c) => `\\${c}`);
  return new RegExp(`${escaped}\\[data-v-test\\]\\{([^}]*)\\}`).exec(outside)?.[1] ?? "";
}

describe("LoaderMark (the loader's animation) after minifying", () => {
  const css = builtCss();

  it.each([
    [".weight", "weight"],
    [".arrow.top", "arrow-top"],
    [".arrow.bottom", "arrow-bottom"],
    [".figure", "reset"],
  ])("%s keeps its looping animation", (selector, keyframes) => {
    const decls = rule(css, selector);
    expect(decls).toMatch(/animation:/);
    expect(decls).not.toMatch(/animation:none/);
    expect(decls).toMatch(/1\.8s/);
    expect(decls).toMatch(/infinite/);
    expect(decls).toContain(`${keyframes}-test`);
  });

  it("only stops it for reduced motion", () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion:reduce\)\{[^@]*animation:none/);
  });
});
