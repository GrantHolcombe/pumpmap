import { describe, expect, it } from "vitest";
import { tooNew } from "./browser-support";

describe("tooNew", () => {
  it("finds syntax Safari 15.4 can't read", () => {
    expect(tooNew("class A { static { this.x = 1 } }")).toEqual([expect.stringContaining("static block")]);
    expect(tooNew("const r = /(?<=a)b/")).toEqual([expect.stringContaining("lookbehind")]);
    expect(tooNew("const r = /(?<!a)b/")).toEqual([expect.stringContaining("lookbehind")]);
    expect(tooNew("const r = /[a--b]/v")).toEqual([expect.stringContaining("v flag")]);
  });
  it("leaves alone what it can, and text that only looks like it", () => {
    expect(tooNew("class A { static x = 1; #y = 2 } a ??= b?.c; /(?<name>a)/u; '(?<=a) static {'")).toEqual([]);
  });
});
