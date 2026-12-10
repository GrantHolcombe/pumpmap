import { describe, expect, it } from "vitest";
import { inlineCss } from "./inline-css";

const link = '<link rel="stylesheet" crossorigin href="/assets/index-abc.css">';
const files: Record<string, string> = { "assets/index-abc.css": ".a{color:red}\n" };

describe("inlining the main stylesheet", () => {
  it("swaps the link for its CSS and leaves everything else", () => {
    const html = `<head><link rel="icon" href="/favicon.svg" />${link}</head>`;
    expect(inlineCss(html, (f) => files[f])).toBe('<head><link rel="icon" href="/favicon.svg" /><style>.a{color:red}</style></head>');
  });

  it("keeps CSS that looks like a replacement pattern as it is", () => {
    expect(inlineCss(link, () => '.a::after{content:"$&"}')).toBe('<style>.a::after{content:"$&"}</style>');
  });

  it("stops the build rather than ship a page with no styles, or broken ones", () => {
    expect(() => inlineCss(link, () => undefined)).toThrow(/isn't in the build/);
    expect(() => inlineCss(link, () => "a{}</style>")).toThrow(/<\/style/);
  });
});
