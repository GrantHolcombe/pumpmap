// The contact sheet's page (scripts/pose-sheet.ts serves it): every demo at the start, middle
// and end of its rep, from each view and behind, in the app's light and dark colours, with its cues and its
// muscles showing as they do in the app (held at the ends, at full strength mid-movement).
// ?shape=hips draws the wider-hipped build (lib/body-build.ts).
// ?check=1 draws nothing and only looks for equipment sinking into the body.
// ?batch=strip&demo=Front+Squat draws only the demos named, at seven moments, in light.
// ?batch=muscles shows each muscle region alone instead, from the front and behind.
import catalog from "../../../backend/catalog/exercises.csv?raw";
import { MUSCLES, type Muscle } from "../../src/lib/api";
import { DEMO_BATCHES, DEMOS } from "../../src/lib/demos";
import { createStage, type Muscles } from "../../src/lib/mannequin";
import { REGIONS, REGION_OF } from "../../src/lib/muscles";
import { HELD, VIEWS, type View } from "../../src/lib/pose3d";
import type { BodyShape } from "../../src/lib/session";

/** Each catalog exercise's muscles, from exercises.csv. */
function catalogMuscles(): Record<string, Muscles> {
  const [head, ...rows] = catalog.trim().split(/\r?\n/);
  const cols = head!.split(",");
  const out: Record<string, Muscles> = {};
  for (const row of rows) {
    // Names and muscle lists have no commas inside them (muscles are split on "; ").
    const cells = row.split(",");
    const get = (c: string) => cells[cols.indexOf(c)] ?? "";
    const list = (c: string) => get(c).split(";").map((m) => m.trim()).filter((m): m is Muscle => (MUSCLES as readonly string[]).includes(m));
    out[get("name")] = { primary: list("primary_muscles"), secondary: list("secondary_muscles") };
  }
  return out;
}

const shape: BodyShape = new URLSearchParams(location.search).get("shape") === "hips" ? "hips" : "shoulders";

const labelOf = (v: View | "behind") => (v === "behind" ? "Behind" : VIEWS[v].label);

const THEMES = {
  light: { bg: "#f5f6f8", surface: "#ffffff", border: "#d9dde3", text: "#15171b", muted: "#5d6573", body: "#e3e6eb", accent: "#e85f00" },
  dark: { bg: "#14161a", surface: "#1e2127", border: "#343944", text: "#f2f3f5", muted: "#9aa1ad", body: "#4a505c", accent: "#ff7a1a" },
};

/** How far equipment may sink into the body (soft tissue against a bench) before the sheet flags it. */
const OVERLAP_CM = 1;

async function main() {
  const batch = new URLSearchParams(location.search).get("batch") ?? "";
  if (batch === "muscles") return regions();
  const query = new URLSearchParams(location.search);
  const strip = batch === "strip";
  const demos = strip ? Object.fromEntries(query.getAll("demo").map((n) => [n, DEMOS[n]!])) : DEMO_BATCHES[batch];
  if (!demos) throw new Error(`No demo batch "${batch}"`);
  const muscles = catalogMuscles();
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "position:absolute;left:-9999px;width:400px;height:400px";
  document.body.append(canvas);
  const check = query.has("check");
  for (const [name, c] of Object.entries(THEMES)) {
    if ((check || strip) && name !== "light") continue;
    const sec = document.createElement("section");
    sec.style.cssText = `--bg:${c.bg};--surface:${c.surface};--text:${c.text};--text-muted:${c.muted}`;
    sec.dataset.theme = name;
    sec.innerHTML = `<h2>${name}</h2>`;
    document.body.append(sec);
    for (const [exercise, demo] of Object.entries(demos)) {
      const stage = await createStage(canvas, demo, colorsOf(c), muscles[exercise], shape);
      const card = document.createElement("div");
      card.className = strip ? "demo strip" : "demo";
      card.innerHTML = `<h3>${exercise}</h3>`;
      for (const v of check ? [] : ([...(Object.keys(VIEWS) as View[]), "behind"] as const)) {
        stage.setView(v);
        const row = document.createElement("div");
        row.innerHTML = `<small>${labelOf(v)}</small><br />`;
        // A cycle's end is its start: show it a quarter and a half of the way round instead.
        const moments = strip ? [0, 1, 2, 3, 4, 5, 6].map((i) => i / (demo.cycle ? 7 : 6)) : demo.cycle ? [0, 0.25, 0.5] : [0, 0.5, 1];
        for (const t of moments) {
          const img = document.createElement("img");
          img.src = stage.snapshot(t, demo.cycle || (t > 0 && t < 1) ? 1 : HELD);
          img.alt = `${exercise}, ${labelOf(v)}, at ${t}`;
          row.append(img);
        }
        card.append(row);
        // The faults beta testers spotted first were at the wrists and ankles, too small to see above.
        if (strip && v !== "behind")
          for (const on of ["hand", "foot"] as const) {
            const close = document.createElement("div");
            close.className = "close";
            close.innerHTML = `<small>${labelOf(v)}, ${on === "hand" ? "hands" : "feet"}</small><br />`;
            for (const t of [0, 0.5, 1]) close.append(Object.assign(document.createElement("img"), { src: stage.closeUp(t, on) }));
            card.append(close);
          }
      }
      if (name === "light") {
        for (const cue of demo.cues) card.insertAdjacentHTML("beforeend", `<p class="cue">${cue.says}</p>`);
        // Equipment through the body: the deepest spot over the rep, if more than a centimetre.
        let worst: { t: number; depth: number; what: string; into: string } | undefined;
        for (let i = 0; i <= 10; i++) {
          const o = stage.overlap(i / 10);
          if (o && o.depth > (worst?.depth ?? OVERLAP_CM)) worst = { t: i / 10, ...o };
        }
        if (worst)
          card.insertAdjacentHTML(
            "beforeend",
            `<p class="overlap">${exercise}: ${worst.what} ${worst.depth.toFixed(1)} cm into ${worst.into} at t ${worst.t}</p>`,
          );
      }
      sec.append(card);
      stage.dispose();
    }
  }
}
function colorsOf(c: (typeof THEMES)[keyof typeof THEMES]) {
  return { body: c.body, outline: c.muted, prop: c.border, bar: c.muted, muscle: c.accent, cable: c.text };
}

/** Each region alone, as a primary, on a standing figure: front, side and behind. */
async function regions() {
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "position:absolute;left:-9999px;width:620px;height:620px";
  document.body.append(canvas);
  const c = THEMES.light;
  const sec = document.createElement("section");
  sec.style.cssText = `--bg:${c.bg};--surface:${c.surface};--text:${c.text};--text-muted:${c.muted}`;
  sec.dataset.theme = "light";
  document.body.append(sec);
  for (const region of REGIONS) {
    const muscle = MUSCLES.find((m) => REGION_OF[m] === region)!;
    const stage = await createStage(canvas, DEMOS["Lateral Raise"]!, colorsOf(c), { primary: [muscle], secondary: [] }, shape);
    const card = document.createElement("div");
    card.className = "demo region";
    card.innerHTML = `<h3>${region}</h3>`;
    const row = document.createElement("div");
    for (const v of ["front", "side", "behind"] as const) {
      stage.setView(v);
      const img = document.createElement("img");
      img.src = stage.snapshot(0);
      img.alt = `${region}, ${v}`;
      row.append(img);
    }
    card.append(row);
    sec.append(card);
    stage.dispose();
  }
}

main()
  .catch((e) => document.body.insertAdjacentHTML("afterbegin", `<pre>${String(e?.stack ?? e)}</pre>`))
  .finally(() => (document.body.dataset.ready = "1"));
