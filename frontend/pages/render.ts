// Static pages built with the app: the knowledge base (/help/) now, the legal pages later.
//
// Ported from Setups.Bike's legal build: each page is an HTML fragment in
// pages/<section>/<slug>.html, filled from pages/site.config.json ({{key}}), then wrapped in one
// shared layout that uses the app's own color tokens (read from src/style.css, so the pages
// always match the app). The sections and their pages are listed in pages/sections.json.
//
// The build stops (it doesn't warn) when:
// - a config value is empty or still TODO, or a page uses a {{key}} that doesn't exist,
//   so placeholders never go live;
// - a heading has no id, or two share one, so every section can be deep-linked
//   (/help/acute-load/#freshness) and links from the app keep working;
// - a link to another page or one of its anchors points nowhere.
//
// Plain Node (fs/path only): vite.config.ts runs it in dev (served on request, so edits show on
// reload) and at build (written into dist/). Tested in render.test.ts.
import fs from "node:fs";
import path from "node:path";

export interface PageMeta {
  slug: string;
  title: string;
  /** One sentence: the section index lists it, and search results and link previews show it. */
  description: string;
  /** Written but not in effect (the Terms before launch): a banner says so, search engines are
   *  asked not to index it, and it's left out of sitemap.xml. */
  draft?: boolean;
}

export interface Section {
  /** The URL path: /<id>/ is its index, /<id>/<slug>/ each page. */
  id: string;
  title: string;
  description: string;
  pages: PageMeta[];
}

export type Values = Record<string, string>;

export interface BuiltPage {
  /** Where it goes in dist/, e.g. "help/acute-load/index.html". */
  file: string;
  /** Its address, e.g. "/help/acute-load/". */
  url: string;
  html: string;
  draft?: boolean;
}

export class PagesError extends Error {}

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ESCAPES[c]!);

/** Every value must be filled in: an empty or TODO value stops the build. Keys starting with _ are notes. */
export function checkValues(values: Values): void {
  const todo = Object.entries(values).filter(
    ([k, v]) => !k.startsWith("_") && (String(v).trim() === "" || /TODO/i.test(String(v))),
  );
  if (todo.length) {
    throw new PagesError(`Fill these in pages/site.config.json first: ${todo.map(([k]) => k).join(", ")}`);
  }
}

/** Replaces each {{key}} with its (escaped) value; an unknown key stops the build. */
export function fill(template: string, values: Values, where: string): string {
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key: string) => {
    if (!(key in values)) throw new PagesError(`${where} uses {{${key}}}, which isn't in pages/site.config.json`);
    return escapeHtml(values[key]!);
  });
}

/** The ids in a page: every h2 and h3 must have one, and none may repeat. */
export function anchorsOf(html: string, where: string): Set<string> {
  const ids = new Set<string>();
  for (const [tag] of html.matchAll(/<h[23]\b[^>]*>/g)) {
    const id = /\bid="([^"]+)"/.exec(tag)?.[1];
    if (!id) throw new PagesError(`${where}: every h2 and h3 needs an id, for links to it (${tag})`);
    if (ids.has(id)) throw new PagesError(`${where}: the id "${id}" is used twice`);
    ids.add(id);
  }
  for (const [, id] of html.matchAll(/<(?!h[23]\b)\w+\b[^>]*\bid="([^"]+)"/g)) ids.add(id!);
  return ids;
}

/**
 * Every link to one of these pages ("/help/", "/help/acute-load/#freshness") must point at a page
 * that exists and, with a #, at an id on it. Links elsewhere (the app at "/", mailto:) are left.
 */
export function checkLinks(pages: BuiltPage[], sections: Section[]): void {
  const anchors = new Map(pages.map((p) => [p.url, anchorsOf(p.html, p.url)]));
  const ours = new RegExp(`^/(${sections.map((s) => s.id).join("|")})(/|$)`);
  for (const page of pages) {
    for (const [, href] of page.html.matchAll(/\bhref="([^"]+)"/g)) {
      if (!ours.test(href!)) continue;
      const [url, hash] = href!.split("#") as [string, string | undefined];
      const target = anchors.get(url);
      if (!target) throw new PagesError(`${page.url} links to ${href}, which isn't a page (links end in /)`);
      if (hash && !target.has(hash)) throw new PagesError(`${page.url} links to ${href}, but ${url} has no id "${hash}"`);
    }
  }
}

/** The app's color tokens (the dark :root block and the light one), from src/style.css. */
export function tokensFrom(css: string): string {
  const dark = /:root\s*\{[^}]*\}/.exec(css)?.[0];
  const light = /@media \(prefers-color-scheme: light\)\s*\{\s*:root\s*\{[^}]*\}\s*\}/.exec(css)?.[0];
  if (!dark || !light) throw new PagesError("Couldn't find the color tokens in src/style.css");
  return `${dark}\n${light}`;
}

// Same look as the app: dark first, 560 px column, 16 px gutters, safe areas, the orange accent
// for links. Reading text is a little larger and looser than the app's. Wider screens use their
// width (Grant, 2026-12-10): from 700 px and from 900 px, at the end; phones never reach those rules.
const CSS = `
* { box-sizing: border-box; }
html, body { margin: 0; background: var(--bg); color: var(--text); -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
body { font: 17px/1.6 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
.wrap { max-width: 560px; margin: 0 auto; padding: var(--edge-top) 16px var(--edge-bottom); }
.top { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 52px; border-bottom: 1px solid var(--border); }
.top a { color: var(--text); text-decoration: none; display: inline-flex; align-items: center; min-height: 44px; }
.brand { font-weight: 700; gap: 8px; }
.brand img { width: 26px; height: 26px; }
.crumb { color: var(--text-muted) !important; font-size: 0.9rem; }
h1 { font-size: 1.6rem; line-height: 1.25; margin: 24px 0 4px; }
.lede { color: var(--text-muted); margin: 0 0 8px; font-size: 1.05rem; }
h2 { font-size: 1.15rem; margin: 28px 0 6px; }
h3 { font-size: 1rem; margin: 20px 0 4px; }
h2[id], h3[id] { scroll-margin-top: 16px; }
p, ul, ol { margin: 8px 0; }
li { margin: 4px 0; }
a { color: var(--accent); }
a:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; border-radius: 4px; }
strong { color: var(--text); }
code, .math { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.92em; background: var(--surface-2); border-radius: 6px; padding: 1px 6px; }
.math { display: block; padding: 10px 12px; margin: 10px 0; overflow-x: auto; }
.meta { color: var(--text-muted); font-size: 0.9rem; margin: 0 0 8px; }
.draft { border-color: var(--accent); }
.note { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); padding: 10px 14px; margin: 14px 0; }
table { border-collapse: collapse; width: 100%; margin: 10px 0; font-size: 0.95rem; }
th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--border); }
th { color: var(--text-muted); font-weight: 600; }
.chart { display: block; width: 100%; max-width: 420px; height: auto; margin: 10px 0; }
.chart .bar { fill: var(--accent); }
.chart .axis { stroke: var(--border); }
.chart .half { stroke: var(--text-muted); stroke-dasharray: 4 4; }
.chart text { fill: var(--text-muted); font: 12px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
.index { list-style: none; padding: 0; margin: 16px 0; display: grid; gap: 8px; }
.index a { display: block; padding: 12px 16px; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); text-decoration: none; color: var(--text); }
.index strong { display: block; }
.index span { color: var(--text-muted); font-size: 0.92rem; }
footer { margin-top: 40px; padding-top: 16px; border-top: 1px solid var(--border); color: var(--text-muted); font-size: 0.9rem; }
footer nav { display: flex; flex-wrap: wrap; gap: 4px 14px; margin-bottom: 10px; }
footer a { color: var(--text-muted); }
.toc { display: none; }
/* Tablets: a wider column, and the section's list of pages as a grid of cards. */
@media (min-width: 700px) {
  .wrap { max-width: 712px; }
  .index { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
  .index li { margin: 0; }
  .index a { height: 100%; }
  .index a:hover { border-color: var(--accent); }
  /* The index's cards are already the list of pages. */
  .is-index footer nav { display: none; }
}
/* Computers: the article beside its "On this page" list, which stays in view. The article keeps a
   readable line (680 px) instead of filling the window. */
@media (min-width: 900px) {
  .wrap { max-width: 1012px; }
  .page { display: grid; grid-template-columns: minmax(0, 680px) minmax(0, 1fr); column-gap: 56px; align-items: start; }
  .page main { grid-column: 1; grid-row: 1; }
  .toc { display: block; grid-column: 2; grid-row: 1; position: sticky; top: 24px; max-height: calc(100vh - 48px); overflow-y: auto; margin-top: 32px; padding-left: 16px; border-left: 1px solid var(--border); font-size: 0.9rem; line-height: 1.4; }
  .toc p { margin: 0 0 4px; font-weight: 600; }
  .toc ul { list-style: none; margin: 0; padding: 0; }
  .toc li { margin: 0; }
  .toc a { display: block; padding: 5px 0; color: var(--text-muted); text-decoration: none; }
  .toc a:hover { color: var(--text); text-decoration: underline; }
  .index.many { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
`;

interface LayoutArgs {
  draft?: boolean;
  title: string;
  description: string;
  url: string;
  section: Section;
  body: string;
  values: Values;
  tokens: string;
}

const DRAFT_NOTE = `<p class="note draft"><strong>Draft.</strong> This isn't in effect yet. It's
published so it can be reviewed, and will get an effective date when it takes effect.</p>
`;
const NOINDEX = `
  <meta name="robots" content="noindex" />`;

/**
 * The "On this page" list beside an article on a computer (hidden on phones and tablets): its h2s,
 * in order. Nothing for a page with fewer than two.
 */
export function tocOf(body: string): string {
  const items = [...body.matchAll(/<h2\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/h2>/g)].map(
    ([, id, text]) => `        <li><a href="#${id}">${text!.replace(/<[^>]+>/g, "").trim()}</a></li>`,
  );
  if (items.length < 2) return "";
  return `<nav class="toc" aria-labelledby="toc-title">
      <p id="toc-title">On this page</p>
      <ul>
${items.join("\n")}
      </ul>
    </nav>
    `;
}

function layout({ draft, title, description, url, section, body, values, tokens }: LayoutArgs): string {
  const site = values.siteUrl!.replace(/\/$/, "");
  const app = escapeHtml(values.appName!);
  const isIndex = url === `/${section.id}/`;
  const nav = section.pages
    .map((p) => `<a href="/${section.id}/${p.slug}/">${escapeHtml(p.title)}</a>`)
    .join("\n      ");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <meta name="color-scheme" content="dark light" />
  <meta name="theme-color" content="#14161a" media="(prefers-color-scheme: dark)" />
  <meta name="theme-color" content="#f5f6f8" media="(prefers-color-scheme: light)" />
  <title>${escapeHtml(title)} · ${app}</title>
  <meta name="description" content="${escapeHtml(description)}" />${draft ? NOINDEX : ""}
  <link rel="canonical" href="${site}${url}" />
  <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
  <link rel="apple-touch-icon" href="/apple-touch-icon-180x180.png" />
  <meta property="og:type" content="${isIndex ? "website" : "article"}" />
  <meta property="og:site_name" content="${app}" />
  <meta property="og:title" content="${escapeHtml(title)}" />
  <meta property="og:description" content="${escapeHtml(description)}" />
  <meta property="og:url" content="${site}${url}" />
  <meta property="og:image" content="${site}/og-image.png" />
  <meta name="twitter:card" content="summary_large_image" />
  <style>
${tokens}
${CSS}
  </style>
</head>
<body>
  <div class="wrap${isIndex ? " is-index" : ""}">
    <header class="top">
      <a class="brand" href="/"><img src="/favicon.svg" alt="" /> ${app}</a>
      ${isIndex ? "" : `<a class="crumb" href="/${section.id}/">${escapeHtml(section.title)}</a>`}
    </header>
    ${isIndex ? "" : `<div class="page">\n    ${tocOf(body)}`}<main>
${draft ? DRAFT_NOTE : ""}${body}
    </main>${isIndex ? "" : "\n    </div>"}
    <footer>
      <nav aria-label="${escapeHtml(section.title)}">
      ${nav}
      </nav>
      Questions or something unclear? <a href="mailto:${escapeHtml(values.supportEmail!)}">${escapeHtml(values.supportEmail!)}</a>
    </footer>
  </div>
</body>
</html>
`;
}

function indexBody(section: Section): string {
  const items = section.pages
    .map(
      (p) =>
        `  <li><a href="/${section.id}/${p.slug}/"><strong>${escapeHtml(p.title)}${p.draft ? " (draft)" : ""}</strong><span>${escapeHtml(p.description)}</span></a></li>`,
    )
    .join("\n");
  return `<h1>${escapeHtml(section.title)}</h1>
<p class="lede">${escapeHtml(section.description)}</p>
<ul class="index${section.pages.length > 4 ? " many" : ""}">
${items}
</ul>`;
}

/** Renders every section: its index and its pages. Throws PagesError on anything that would go live broken. */
export function renderPages(
  sections: Section[],
  read: (section: string, slug: string) => string,
  values: Values,
  tokens: string,
): BuiltPage[] {
  checkValues(values);
  const pages: BuiltPage[] = [];
  for (const section of sections) {
    const url = `/${section.id}/`;
    pages.push({
      file: `${section.id}/index.html`,
      url,
      html: layout({ title: section.title, description: section.description, url, section, body: indexBody(section), values, tokens }),
    });
    for (const meta of section.pages) {
      const where = `pages/${section.id}/${meta.slug}.html`;
      const body = fill(read(section.id, meta.slug), values, where);
      if (!/<h1\b/.test(body)) throw new PagesError(`${where} needs an <h1>`);
      const pageUrl = `/${section.id}/${meta.slug}/`;
      pages.push({
        file: `${section.id}/${meta.slug}/index.html`,
        url: pageUrl,
        draft: meta.draft,
        html: layout({ draft: meta.draft, title: meta.title, description: meta.description, url: pageUrl, section, body, values, tokens }),
      });
    }
  }
  checkLinks(pages, sections);
  return pages;
}

/**
 * The landing page (pages/landing.html): the pitch a signed-out visitor sees at /, put into the
 * app's index.html so search engines and link previews read it without running JavaScript.
 * Filled and checked like the other pages: every {{key}} must exist, every h2/h3 needs an id,
 * and links to /help/ and /legal/ must reach a page (and its anchor) that exists.
 */
export function renderLanding(template: string, values: Values, pages: BuiltPage[], sections: Section[]): string {
  checkValues(values);
  const where = "pages/landing.html";
  const html = fill(template, values, where);
  if (!/<h1\b/.test(html)) throw new PagesError(`${where} needs an <h1>`);
  const landing: BuiltPage = { file: "index.html", url: "/", html };
  checkLinks([...pages, landing], sections);
  return html;
}

/** sitemap.xml: the app's front page and every static page. */
export function sitemap(pages: BuiltPage[], siteUrl: string): string {
  const site = siteUrl.replace(/\/$/, "");
  const urls = ["/", ...pages.filter((p) => !p.draft).map((p) => p.url)].map((u) => `  <url><loc>${site}${u}</loc></url>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

/**
 * Everything from disk: pages/sections.json, pages/site.config.json, the fragments, and the
 * tokens from src/style.css. `extra` adds values taken from the app's code (see vite.config.ts),
 * so numbers like the freshness step can't drift from what the app does.
 */
export function buildFromDisk(frontendDir: string, extra: Values = {}): BuiltPage[] {
  return siteFromDisk(frontendDir, extra).pages;
}

/** The static pages and the landing page's HTML, from disk (see buildFromDisk). */
export function siteFromDisk(frontendDir: string, extra: Values = {}): { pages: BuiltPage[]; landing: string } {
  const dir = path.join(frontendDir, "pages");
  const sections = JSON.parse(fs.readFileSync(path.join(dir, "sections.json"), "utf8")) as Section[];
  const config = JSON.parse(fs.readFileSync(path.join(dir, "site.config.json"), "utf8")) as Values;
  const tokens = tokensFrom(fs.readFileSync(path.join(frontendDir, "src", "style.css"), "utf8"));
  const read = (section: string, slug: string) => fs.readFileSync(path.join(dir, section, `${slug}.html`), "utf8");
  const values = { ...config, ...extra };
  const pages = renderPages(sections, read, values, tokens);
  const landing = renderLanding(fs.readFileSync(path.join(dir, "landing.html"), "utf8"), values, pages, sections);
  return { pages, landing };
}
