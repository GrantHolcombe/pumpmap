import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { estimatedOneRepMax, liftMetrics, type LogEntry } from "../src/lib/lifting";
import * as rest from "../src/lib/rest";
import * as summary from "../src/lib/summary";
import { quickWeights } from "../src/lib/weights";
import { BARS, formatPlates, loadBar, PLATES, warmupSets } from "../src/lib/plates";
import {
  anchorsOf,
  buildFromDisk,
  checkValues,
  fill,
  PagesError,
  renderLanding,
  renderPages,
  siteFromDisk,
  sitemap,
  tocOf,
  tokensFrom,
  type Section,
} from "./render";
import * as prices from "../src/lib/prices";
import { codeValues, planValues, serverValues } from "./values";

const frontend = path.join(import.meta.dirname, "..");
const values = { appName: "PumpMap", siteUrl: "https://pumpmap.app", supportEmail: "support@pumpmap.app" };
const tokens = ":root { --bg: #000; }";
const section: Section = {
  id: "help",
  title: "How PumpMap works",
  description: "Explained.",
  pages: [
    { slug: "a", title: "Page A", description: "About A." },
    { slug: "b", title: "Page B", description: "About B." },
  ],
};
const pagesOf = (a: string, b = '<h1>B</h1><h2 id="x">X</h2>') =>
  renderPages([section], (_, slug) => (slug === "a" ? a : b), values, tokens);

describe("filling values", () => {
  it("fills and escapes {{key}}", () => {
    expect(fill("<p>{{appName}} & {{ x }}</p>", { appName: "Pump<Map>", x: "1" }, "t")).toBe(
      "<p>Pump&lt;Map&gt; & 1</p>",
    );
  });

  it("stops on an unknown key or a TODO value, so placeholders never go live", () => {
    expect(() => fill("{{nope}}", values, "help/a.html")).toThrow(/help\/a.html uses \{\{nope\}\}/);
    expect(() => checkValues({ ...values, operatorName: "TODO" })).toThrow(/operatorName/);
    expect(() => checkValues({ ...values, governingState: " " })).toThrow(/governingState/);
    expect(() => checkValues({ _readme: "TODO later", ...values })).not.toThrow();
  });
});

describe("anchors and links", () => {
  it("needs an id on every h2 and h3, used once", () => {
    expect([...anchorsOf('<h2 id="a">A</h2><h3 id="b">B</h3><p id="c"></p>', "t")]).toEqual(["a", "b", "c"]);
    expect(() => anchorsOf("<h2>No id</h2>", "t")).toThrow(/needs an id/);
    expect(() => anchorsOf('<h2 id="a"></h2><h3 id="a"></h3>', "t")).toThrow(/used twice/);
  });

  it("stops on a link to a missing page or anchor", () => {
    expect(() => pagesOf('<h1>A</h1><a href="/help/b/#x">ok</a> <a href="/">app</a>')).not.toThrow();
    expect(() => pagesOf('<h1>A</h1><a href="/help/c/">gone</a>')).toThrow(/isn't a page/);
    expect(() => pagesOf('<h1>A</h1><a href="/help/b">no slash</a>')).toThrow(/isn't a page/);
    expect(() => pagesOf('<h1>A</h1><a href="/help/b/#y">bad anchor</a>')).toThrow(/has no id "y"/);
  });
});

describe("the pages", () => {
  const pages = pagesOf('<h1>A</h1><p>{{appName}}</p>');

  it("builds an index and one page per entry, at addresses ending in /", () => {
    expect(pages.map((p) => [p.file, p.url])).toEqual([
      ["help/index.html", "/help/"],
      ["help/a/index.html", "/help/a/"],
      ["help/b/index.html", "/help/b/"],
    ]);
    expect(pages[0]!.html).toContain('<a href="/help/a/"><strong>Page A</strong><span>About A.</span></a>');
  });

  it("is a complete, shareable page in the app's colors, with a way back to the app", () => {
    const a = pages[1]!.html;
    expect(a).toMatch(/^<!doctype html>/);
    expect(a).toContain("<title>Page A · PumpMap</title>");
    expect(a).toContain('<meta name="description" content="About A." />');
    expect(a).toContain('<link rel="canonical" href="https://pumpmap.app/help/a/" />');
    expect(a).toContain('<meta property="og:image" content="https://pumpmap.app/og-image.png" />');
    expect(a).toContain(tokens);
    expect(a).toContain('<a class="brand" href="/">');
    expect(a).toContain('<a href="mailto:support@pumpmap.app">');
    expect(a).toContain("<p>PumpMap</p>");
  });

  it("lists them in sitemap.xml with the front page", () => {
    const xml = sitemap(pages, "https://pumpmap.app/");
    expect(xml).toContain("<loc>https://pumpmap.app/</loc>");
    expect(xml).toContain("<loc>https://pumpmap.app/help/b/</loc>");
  });

  it("marks a draft as not in effect, keeps it out of search and the sitemap", () => {
    const draftSection: Section = { ...section, pages: [section.pages[0]!, { ...section.pages[1]!, draft: true }] };
    const built = renderPages([draftSection], (_, slug) => (slug === "a" ? "<h1>A</h1>" : "<h1>B</h1>"), values, tokens);
    const [index, a, b] = built;
    expect(b!.html).toContain("<strong>Draft.</strong> This isn't in effect yet.");
    expect(b!.html).toContain('<meta name="robots" content="noindex" />');
    expect(a!.html).not.toContain("noindex");
    expect(a!.html).not.toContain("Draft.");
    expect(index!.html).toContain("<strong>Page B (draft)</strong>");
    const xml = sitemap(built, "https://pumpmap.app");
    expect(xml).toContain("/help/a/");
    expect(xml).not.toContain("/help/b/");
  });

  it("takes the colors from the app's stylesheet", () => {
    const css = fs.readFileSync(path.join(frontend, "src", "style.css"), "utf8");
    const t = tokensFrom(css);
    expect(t).toContain("--accent: #ff7a1a");
    expect(t).toContain("@media (prefers-color-scheme: light)");
    expect(() => tokensFrom("body {}")).toThrow(PagesError);
  });
});

describe("the On this page list", () => {
  it("links to each h2 in order, as plain words", () => {
    const toc = tocOf('<h1>A</h1><h2 id="x">X <em>and</em> more</h2><h3 id="y">Y</h3>\n<h2 class="c" id="z">A &amp; B</h2>');
    expect([...toc.matchAll(/<a href="([^"]+)">([^<]*)<\/a>/g)].map((m) => [m[1], m[2]])).toEqual([
      ["#x", "X and more"],
      ["#z", "A &amp; B"],
    ]);
  });

  it("is on articles with sections to list, and never on an index", () => {
    const [index, a, b] = pagesOf('<h1>A</h1><h2 id="x">X</h2><h2 id="y">Y</h2>');
    expect(a!.html).toContain('<nav class="toc" aria-labelledby="toc-title">');
    for (const page of [index!, b!]) expect(page.html).not.toContain('class="toc"');
    expect(index!.html).toContain('<div class="wrap is-index">');
  });
});

describe("the landing page", () => {
  const pages = pagesOf('<h1>A</h1><h2 id="y">Y</h2>');

  it("is filled and checked like the pages: values, an h1, ids and links", () => {
    expect(renderLanding('<h1 id="p">{{appName}}</h1><a href="/help/a/#y">A</a>', values, pages, [section])).toBe(
      '<h1 id="p">PumpMap</h1><a href="/help/a/#y">A</a>',
    );
    expect(() => renderLanding("<p>No heading</p>", values, pages, [section])).toThrow(/needs an <h1>/);
    expect(() => renderLanding("<h1>{{nope}}</h1>", values, pages, [section])).toThrow(/landing.html uses/);
    expect(() => renderLanding('<h1>A</h1><h2>No id</h2>', values, pages, [section])).toThrow(/needs an id/);
    expect(() => renderLanding('<h1>A</h1><a href="/help/c/">gone</a>', values, pages, [section])).toThrow(/isn't a page/);
    expect(() => renderLanding('<h1>A</h1><a href="/help/a/#z">gone</a>', values, pages, [section])).toThrow(/has no id "z"/);
  });

  it("as written: links to app screens move within the app, and its images exist", () => {
    const repo = (file: string) => fs.readFileSync(path.join(frontend, "..", file), "utf8");
    const plans = planValues(prices);
    const { landing } = siteFromDisk(frontend, {
      siteUrl: "https://pumpmap.app",
      ...codeValues(summary, rest),
      ...plans,
      ...serverValues(repo, plans.freeCustomExercises!),
    });
    expect(landing).toMatch(/^<!--[\s\S]*?-->\s*<div id="landing"/);
    const signinLinks = [...landing.matchAll(/<a\b[^>]*href="\/signin"[^>]*>/g)].map((m) => m[0]);
    expect(signinLinks.length).toBeGreaterThan(0);
    for (const tag of signinLinks) expect(tag).toContain("data-app-link");
    const images = [...landing.matchAll(/src(?:set)?="(\/landing\/[^"]+)"/g)].map((m) => m[1]!);
    expect(images.length).toBeGreaterThan(0);
    for (const src of images) expect(fs.existsSync(path.join(frontend, "public", src)), src).toBe(true);
    // Every image has alt text (the logo's is empty on purpose: the name is right beside it).
    const tags = [...landing.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]);
    expect(tags.length).toBeGreaterThan(0);
    for (const tag of tags) expect(tag).toMatch(/\balt="/);
  });
});

describe("the knowledge base as written", () => {
  // The real articles, with the same values from the code that the build uses.
  const repo = (file: string) => fs.readFileSync(path.join(frontend, "..", file), "utf8");
  const plans = planValues(prices);
  const built = buildFromDisk(frontend, {
    siteUrl: "https://pumpmap.app",
    ...codeValues(summary, rest),
    ...plans,
    ...serverValues(repo, plans.freeCustomExercises!),
  });

  it("builds with no placeholders or broken links", () => {
    expect(built.length).toBeGreaterThan(5);
    for (const page of built) expect(page.html).not.toMatch(/\{\{|TODO/);
  });

  it("quotes the app's own numbers", () => {
    const acute = built.find((p) => p.url === "/help/acute-load/")!.html;
    expect(acute).toMatch(/it counts\s+0\.75 times what it would the day after/);
    expect(acute).toMatch(/half its weight every\s+2\.4 days/);
    expect(acute).toContain("<td>1</td><td>0.75</td><td>0.56</td><td>0.42</td><td>0.32</td><td>0.24</td><td>0.18</td>");
    expect(acute).toMatch(/For a 7-day acute window\s+that's 0\.25/);
    expect(acute).toContain('height="75"'); // the decay chart's day-1 bar
    expect(acute).toContain("Williams, West, Cross and Stokes (2017)");
    expect(acute).toContain("<td>between 0.85 and 1.15 times</td>"); // the trend's cutoffs
    expect(acute).toMatch(/over 28 days \(0\.07\)/);
    // "Half a set" and the study cited for it are prose, so a new weight has to rewrite them.
    expect(summary.SECONDARY_WEIGHT).toBe(0.5);
    expect(acute).toContain("https://doi.org/10.1007/s40279-025-02344-w");
    const timer = built.find((p) => p.url === "/help/rest-timer/")!.html;
    expect(timer).toContain("It starts at 2:00");
    expect(timer).toContain("0:45 endurance, 1:30 muscle size, 2:00 default, 3:00 strength, 5:00 heavy strength");
    expect(timer).toMatch(/from\s+15 seconds\s+to\s+15 minutes/);
  });

  it("has the anchors the app links to", () => {
    const acute = built.find((p) => p.url === "/help/acute-load/")!;
    expect(anchorsOf(acute.html, "acute-load").has("freshness")).toBe(true);
    expect(anchorsOf(acute.html, "acute-load").has("why-exponential")).toBe(true);
  });

  // The worked examples in the articles, checked against the app's own math.
  it("volume-and-1rm: the examples add up", () => {
    const lift = (o: Partial<LogEntry>) => ({ weight: 135, unit: "lb" as const, reps: 8, sets: 3, ...o });
    expect(liftMetrics(lift({}), "lb").volume).toBe(3240);
    const pyramid = lift({ set_details: [{ weight: 135, reps: 10 }, { weight: 155, reps: 6 }, { weight: 145, reps: 8 }] });
    expect(liftMetrics(pyramid, "lb").volume).toBe(3440);
    expect(Math.round(estimatedOneRepMax(100, 10))).toBe(133);
    expect(Math.round(estimatedOneRepMax(185, 8))).toBe(234);
    expect(Math.round(estimatedOneRepMax(195, 5))).toBe(228);
  });

  it("quick-pick-weights: the example buttons are what the app shows", () => {
    const entry = (weight: number, day: string): LogEntry => ({
      id: Number(day.slice(-2)),
      exercise_id: 1,
      weight,
      unit: "lb",
      reps: 5,
      sets: 3,
      set_details: [],
      performed_at: `${day}T12:00:00`,
    });
    const history = [entry(145, "2026-11-20"), entry(135, "2026-11-27")];
    expect(quickWeights({ equipment: "Barbell", muscle_group: "Chest" }, "lb", history)).toEqual([125, 130, 135, 150]);
    expect(quickWeights({ equipment: "Barbell", muscle_group: "Chest" }, "lb", [])).toEqual([45, 65, 95, 135]);
    expect(quickWeights({ equipment: "Dumbbell", muscle_group: "Arms" }, "lb", [])).toEqual([10, 15, 20, 25]);
  });

  it("plates-and-warm-ups: the examples are what the app works out", () => {
    expect(formatPlates(loadBar(225, "lb", "standard").perSide)).toBe("45 × 2");
    expect(loadBar(187, "lb", "standard")).toMatchObject({ exact: false, total: 185 });
    expect(warmupSets(225, "lb", "standard").map((s) => `${s.weight} × ${s.reps}`)).toEqual([
      "45 × 5",
      "45 × 5",
      "90 × 5",
      "135 × 3",
      "180 × 2",
    ]);
    expect(PLATES).toEqual({ lb: [45, 35, 25, 10, 5, 2.5], kg: [25, 20, 15, 10, 5, 2.5, 1.25] });
    expect(BARS.map((b) => [b.label, b.lb, b.kg])).toEqual([
      ["Standard", 45, 20],
      ["Light", 35, 15],
      ["Training", 25, 10],
    ]);
  });
});

describe("facts the legal pages take from the code", () => {
  const source: Record<string, string> = {
    "backend/app/plans.py": "FREE_CUSTOM_EXERCISES = 5\n",
    "backend/app/auth.py":
      "CODE_MINUTES = 10\n    db.execute(delete(c).where(c.created_at < now - timedelta(days=1)))",
    "backend/app/config.py": "    token_days: int = 30",
    "infra/api.yaml": "      RetentionInDays: 30",
  };
  const read = (file: string) => source[file] ?? "";

  it("reads the server's numbers from its source", () => {
    expect(serverValues(read, "5")).toEqual({
      signinCodeMinutes: "10",
      signinRecordDays: "1",
      tokenDays: "30",
      logRetentionDays: "30",
    });
    expect(planValues(prices)).toEqual({ proMonthlyPrice: "$2.99", proYearlyPrice: "$24", freeCustomExercises: "5" });
  });

  it("stops the build when the app and the API disagree on the Free limit", () => {
    expect(() => serverValues(read, "3")).toThrow("3 in src/lib/prices.ts but 5 in backend/app/plans.py");
  });

  it("stops the build when a fact can't be found any more, instead of quoting a stale one", () => {
    const moved = (file: string) => (file === "infra/api.yaml" ? "RetentionInDays: !Ref Days" : read(file));
    expect(() => serverValues(moved, "5")).toThrow("log retention in infra/api.yaml");
  });
});

describe("the legal pages as written", () => {
  const repo = (file: string) => fs.readFileSync(path.join(frontend, "..", file), "utf8");
  const plans = planValues(prices);
  const built = buildFromDisk(frontend, {
    siteUrl: "https://pumpmap.app",
    ...codeValues(summary, rest),
    ...plans,
    ...serverValues(repo, plans.freeCustomExercises!),
  });
  const page = (url: string) => built.find((p) => p.url === url)!;

  it("publishes the Privacy Policy; Terms and Refunds stay drafts", () => {
    expect(page("/legal/privacy/").html).not.toContain("noindex");
    expect(page("/legal/terms/").html).toContain("<strong>Draft.</strong>");
    expect(page("/legal/refunds/").html).toContain("<strong>Draft.</strong>");
    const xml = sitemap(built, "https://pumpmap.app");
    expect(xml).toContain("/legal/privacy/");
    expect(xml).not.toContain("/legal/terms/");
  });

  it("publishes the Consumer Health Data Notice and links it from the policy and the landing page", () => {
    const notice = page("/legal/health-data/").html;
    expect(notice).not.toContain("noindex");
    expect(notice).not.toContain("<strong>Draft.</strong>");
    expect(notice).toContain("Effective December 15, 2026");
    expect(sitemap(built, "https://pumpmap.app")).toContain("/legal/health-data/");
    expect(page("/legal/privacy/").html).toContain('href="/legal/health-data/"');
    // Washington's My Health My Data Act wants it linked from the homepage, apart from the policy.
    expect(fs.readFileSync(path.join(frontend, "pages", "landing.html"), "utf8")).toContain(
      '<a href="/legal/health-data/">Consumer Health Data</a>',
    );
  });

  it("names body stats wherever it lists what's kept and deleted", () => {
    const privacy = page("/legal/privacy/").html;
    expect(privacy).toContain("Body stats, only if you turn them on");
    expect(privacy).not.toMatch(/don't collect your location, body measurements/);
    expect(privacy).toContain("workouts, routines and body stats");
  });

  it("says visits are counted, everywhere it says what isn't tracked", () => {
    // The network provider's analytics script runs on the live site (2026-12-10).
    const privacy = page("/legal/privacy/").html;
    expect(privacy).toContain("<strong>Visit statistics:</strong>");
    // Demos report whether they could be shown (backend/app/routers/demos.py, 2026-12-22).
    expect(privacy).toContain("whether it could be shown");
    expect(privacy).toMatch(
      /Email link clicks, visit statistics and the note about demos above are the only\s+analytics we use/,
    );
    const help = page("/help/your-data/").html;
    expect(help).toContain("count\nvisits and measure how fast pages load");
    expect(help).not.toMatch(/no advertising or tracking scripts/);
  });

  it("quotes what the server actually does", () => {
    const privacy = page("/legal/privacy/").html;
    expect(privacy).toMatch(/works once, for 10 minutes/);
    expect(privacy).toMatch(/cleared once they're 1 day old/);
    expect(privacy).toMatch(/deleted after 30\s+days/);
    expect(privacy).toContain("The token lasts 30 days.");
  });

  it("quotes the app's prices and Free limit", () => {
    const terms = page("/legal/terms/").html;
    expect(terms).toContain("$2.99 per month or $24 per year");
    expect(terms).toContain("up to 5 custom exercises");
    expect(page("/legal/refunds/").html).toContain("Yearly plan ($24 per year)");
  });

  it("names the same countries the Cloudflare Worker lets in", () => {
    const worker = repo("cloudflare/edge/worker.js");
    const allowed = /ALLOWED_COUNTRIES = new Set\(\[([^\]]*)\]\)/.exec(worker)?.[1];
    expect(allowed?.replace(/\s/g, "")).toBe('"US","CA","MX"');
    const config = JSON.parse(fs.readFileSync(path.join(frontend, "pages", "site.config.json"), "utf8"));
    expect(config.countries).toBe("the United States, Canada and Mexico");
    expect(page("/legal/privacy/").html).toContain("offered only to people in the United States, Canada and Mexico");
  });
});
