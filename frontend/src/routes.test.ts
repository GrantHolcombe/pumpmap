// Back can't loop: every screen's Back rule (meta.back in routes.ts) points up a tree that ends
// at Home. See docs/NAVIGATION.md.
import fs from "node:fs";
import { createMemoryHistory, createRouter } from "vue-router";
import { describe, expect, it } from "vitest";
import { DOC, diagram, linksIn, render, screens } from "../scripts/nav-diagram.ts";
import { backTarget, routePath } from "./lib/back";
import { routes } from "./routes";

const router = createRouter({ history: createMemoryHistory(), routes });
const at = (path: string) => router.resolve(path);
const all = screens();
const paths = all.map((s) => s.path);

describe("Back rules", () => {
  it("every signed-in screen but Home has one, pointing at real screens", () => {
    for (const r of routes.filter((r) => r.meta?.screen && !r.meta.public && r.path !== "/")) {
      expect(r.meta?.back?.parents.length, r.path).toBeGreaterThan(0);
      for (const p of r.meta!.back!.parents) expect(paths, `${r.path} → ${p}`).toContain(p);
    }
  });

  it("can't loop: following any parent always reaches Home", () => {
    const parents = new Map(all.map((s) => [s.path, s.parents]));
    const reachesHome = (path: string, seen: string[]): void => {
      expect(seen, `Back loops: ${[...seen, path].join(" → ")}`).not.toContain(path);
      const up = parents.get(path) ?? [];
      if (path === "/") return;
      expect(up.length, `${path} is a dead end, not Home`).toBeGreaterThan(0);
      for (const p of up) reachesHome(p, [...seen, path]);
    };
    for (const s of all.filter((s) => s.path !== "/signin")) reachesHome(s.path, []);
  });

  it("defaults to one of its parents, whatever the page", () => {
    for (const s of all.filter((s) => s.parents.length)) {
      for (const query of ["", "?workout=2", "?day=2026-12-01"]) {
        const here = at(s.path.replace(/:\w+/g, "1") + query);
        const target = backTarget(here);
        expect(target, s.path).not.toBe("history");
        expect(s.parents, `${s.path}${query} → ${target}`).toContain(routePath(at(target)));
      }
    }
  });
});

describe("backTarget", () => {
  it("steps back to a parent you came from", () => {
    expect(backTarget(at("/exercise/1/progress"), at("/exercise/1"))).toBe("history");
    expect(backTarget(at("/exercise/1"), at("/?day=2026-12-01"))).toBe("history");
    expect(backTarget(at("/exercise/1?workout=4&day=2026-12-01"), at("/day/2026-12-01"))).toBe("history");
    expect(backTarget(at("/day/2026-12-01"), at("/summary"))).toBe("history");
    // Home's "View all" screens (2026-12-28).
    expect(backTarget(at("/exercise/1"), at("/favorites?equipment=Cable"))).toBe("history");
    expect(backTarget(at("/exercise/1"), at("/recent"))).toBe("history");
    expect(backTarget(at("/favorites"), at("/exercise/1"))).toBe("/");
    // A routine started from Routines opens Home's day view, not the summary (2026-12-15).
    expect(backTarget(at("/day/2026-12-01"), at("/routines"))).toBe("/");
  });

  it("never steps back down or sideways (the chart ↔ exercise loop)", () => {
    expect(backTarget(at("/exercise/1"), at("/exercise/1/progress"))).toBe("/");
    expect(backTarget(at("/exercise/1?workout=4&day=2026-12-01"), at("/exercise/2?workout=4&day=2026-12-01"))).toBe("/?day=2026-12-01");
    expect(backTarget(at("/day/2026-12-01"), at("/exercise/1?workout=4&day=2026-12-01"))).toBe("/");
  });

  it("a nested parent has to be the same one", () => {
    expect(backTarget(at("/exercise/1/progress"), at("/exercise/2"))).toBe("/exercise/1");
  });

  it("opened directly, goes to the default parent", () => {
    expect(backTarget(at("/exercise/1/progress"))).toBe("/exercise/1");
    // Back to Home's view of that day, where a routine's progress is (2026-12-15).
    expect(backTarget(at("/exercise/1?day=2026-12-01"))).toBe("/?day=2026-12-01");
    expect(backTarget(at("/exercise/1?workout=4"))).toBe("/");
    expect(backTarget(at("/routines/new"))).toBe("/routines");
  });
});

describe("docs/NAVIGATION.md", () => {
  it("finds a view's links to other screens", () => {
    const source = 'to="/routines" :to="`/exercise/${e.id}?workout=${w}`" href="/help/" "/api/logs" replace("/")';
    expect(linksIn(source, all).sort()).toEqual(["/", "/exercise/:id", "/routines"]);
  });

  it("is up to date (run `npm run nav:diagram` in frontend/)", () => {
    const doc = fs.readFileSync(DOC, "utf8");
    expect(render(doc, diagram())).toBe(doc);
  });
});
