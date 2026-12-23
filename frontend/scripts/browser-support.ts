// The oldest browsers the app is built for (docs/STYLE_GUIDE.md, Browser support), and a check that
// the built files hold nothing newer: one such piece of syntax makes a browser refuse the whole
// file. The build converts most new syntax for these; regular expressions it can't.
//
//   node scripts/browser-support.ts     after `vite build` (npm run build runs it)
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { parseAst } from "vite";

// Safari 15.4 (March 2022) is the first with <dialog>, :has(), dvh and crypto.randomUUID, which the
// app already uses. The others are about a year newer: those browsers update themselves.
export const BUILD_TARGET = ["safari15.4", "ios15.4", "chrome111", "edge111", "firefox121"];

/** Syntax in `code` that Safari 15.4 can't read. */
export function tooNew(code: string): string[] {
  const found = new Set<string>();
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node !== "object") return;
    const n = node as Record<string, unknown> & { regex?: { pattern: string; flags: string } };
    if (n.type === "StaticBlock") found.add("class static block (Safari 16.4)");
    if (n.regex && /\(\?<[=!]/.test(n.regex.pattern)) found.add("regular expression lookbehind (Safari 16.4)");
    if (n.regex?.flags.includes("v")) found.add("regular expression v flag (Safari 17)");
    for (const [key, value] of Object.entries(n)) if (key !== "regex") visit(value);
  };
  visit(parseAst(code));
  return [...found];
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  const dist = resolve(import.meta.dirname, "../dist");
  const files = readdirSync(dist, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".js"));
  const problems = files.flatMap((f) =>
    tooNew(readFileSync(join(dist, f), "utf8")).map((what) => `${relative(dist, join(dist, f))}: ${what}`),
  );
  if (!files.length) problems.push("no built files in dist/ (run vite build first)");
  if (problems.length) {
    console.error(`Too new for the oldest browsers we support:\n  ${problems.join("\n  ")}`);
    process.exit(1);
  }
  console.log(`Browser support: ${files.length} files, nothing newer than Safari 15.4.`);
}
