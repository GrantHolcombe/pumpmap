// The contact sheet's page (scripts/pose-sheet.ts serves it): every demo at the start, middle
// and end of its rep, from each view, in the app's light and dark colours, with its cues.
import { DEMO_BATCHES } from "../../src/lib/demos";
import { createStage } from "../../src/lib/mannequin";
import { VIEWS, type View } from "../../src/lib/pose3d";

const THEMES = {
  light: { bg: "#f5f6f8", surface: "#ffffff", border: "#d9dde3", text: "#15171b", muted: "#5d6573", body: "#e3e6eb" },
  dark: { bg: "#14161a", surface: "#1e2127", border: "#343944", text: "#f2f3f5", muted: "#9aa1ad", body: "#4a505c" },
};

async function main() {
  const batch = new URLSearchParams(location.search).get("batch") ?? "";
  if (!DEMO_BATCHES[batch]) throw new Error(`No demo batch "${batch}"`);
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "position:absolute;left:-9999px;width:400px;height:400px";
  document.body.append(canvas);
  for (const [name, c] of Object.entries(THEMES)) {
    const sec = document.createElement("section");
    sec.style.cssText = `--bg:${c.bg};--surface:${c.surface};--text:${c.text};--text-muted:${c.muted}`;
    sec.innerHTML = `<h2>${name}</h2>`;
    document.body.append(sec);
    for (const [exercise, demo] of Object.entries(DEMO_BATCHES[batch] ?? {})) {
      const stage = await createStage(canvas, demo, { body: c.body, outline: c.muted, prop: c.border, bar: c.muted });
      const card = document.createElement("div");
      card.className = "demo";
      card.innerHTML = `<h3>${exercise}</h3>`;
      for (const v of Object.keys(VIEWS) as View[]) {
        stage.setView(v);
        const row = document.createElement("div");
        row.innerHTML = `<small>${VIEWS[v].label}</small><br />`;
        for (const t of [0, 0.5, 1]) {
          const img = document.createElement("img");
          img.src = stage.snapshot(t);
          img.alt = `${exercise}, ${VIEWS[v].label}, at ${t}`;
          row.append(img);
        }
        card.append(row);
      }
      if (name === "light")
        for (const cue of demo.cues) card.insertAdjacentHTML("beforeend", `<p class="cue">${cue.says}</p>`);
      sec.append(card);
      stage.dispose();
    }
  }
}
main()
  .catch((e) => document.body.insertAdjacentHTML("afterbegin", `<pre>${String(e?.stack ?? e)}</pre>`))
  .finally(() => (document.body.dataset.ready = "1"));
