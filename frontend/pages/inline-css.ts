// Puts the app's main stylesheet into index.html itself, so the landing page's first paint doesn't
// wait for a second download (Lighthouse: the one render-blocking request). It's about 4 KB
// compressed. Each screen's own styles are still separate files, loaded with the screen.
// Build only: the dev server keeps Vite's own CSS handling, so styles still update as you edit.
import type { Plugin } from "vite";

const LINK = /<link\b[^>]*\brel="stylesheet"[^>]*>/g;

/** Replaces each built stylesheet link with a <style> holding its CSS; throws on one it can't find. */
export function inlineCss(html: string, cssOf: (file: string) => string | undefined): string {
  return html.replace(LINK, (tag) => {
    const file = /\bhref="\/([^"]+)"/.exec(tag)?.[1];
    const css = file === undefined ? undefined : cssOf(file);
    if (css === undefined) throw new Error(`index.html links a stylesheet that isn't in the build: ${tag}`);
    if (/<\/style/i.test(css)) throw new Error(`${file} contains "</style", so it can't go inside a <style>`);
    return `<style>${css.trim()}</style>`;
  });
}

export function inlineMainCss(): Plugin {
  return {
    name: "inline-main-css",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler: (html, { bundle }) => {
        if (!bundle) return html;
        const used = new Set<string>();
        const result = inlineCss(html, (file) => {
          const asset = bundle[file];
          if (asset?.type !== "asset") return undefined;
          used.add(file);
          return String(asset.source);
        });
        // Nothing else should ask for it: a screen that did would get a 404 once it's gone.
        for (const file of used) {
          const asker = Object.values(bundle).find((f) => f.type === "chunk" && f.code.includes(file));
          if (asker) throw new Error(`${asker.fileName} loads ${file}, which is inlined in index.html`);
          delete bundle[file];
        }
        return result;
      },
    },
  };
}
