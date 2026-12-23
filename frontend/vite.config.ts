import vue from "@vitejs/plugin-vue";
import { VitePWA } from "vite-plugin-pwa";
import { defineConfig } from "vitest/config";
import { inlineMainCss } from "./pages/inline-css.ts";
import { STATIC_PAGES, staticPages } from "./pages/plugin.ts";
import { BUILD_TARGET } from "./scripts/browser-support.ts";

// The app's public address, for link previews (og:url, og:image, canonical in index.html, which
// must be absolute). Change it here when the app moves to its final domain.
const SITE_URL = process.env.SITE_URL ?? "https://pumpmap.app";

// The exercise demo's lazily loaded files (src/lib/mannequin.ts, three.js and the model): the
// build gives them one chunk (below) so the service worker can leave them out of the install.
const DEMO_CHUNK = "assets/mannequin-*.js";

export default defineConfig({
  // Which build a demo report came from (lib/demo-support.ts): the commit, in the deploy.
  define: { "import.meta.env.VITE_BUILD": JSON.stringify(process.env.GITHUB_SHA?.slice(0, 7) ?? "dev") },
  build: { target: BUILD_TARGET },
  plugins: [
    vue(),
    // The knowledge base at /help/ (pages/): plain HTML pages, public and indexable.
    staticPages({ root: import.meta.dirname, siteUrl: SITE_URL }),
    inlineMainCss(),
    {
      name: "site-url",
      transformIndexHtml: (html) => html.replaceAll("%SITE_URL%", SITE_URL.replace(/\/$/, "")),
    },
    VitePWA({
      // "prompt": a new version waits until the user taps Reload (UpdateBanner.vue).
      registerType: "prompt",
      includeAssets: ["favicon.svg", "apple-touch-icon-180x180.png"],
      manifest: {
        name: "PumpMap",
        short_name: "PumpMap",
        description: "Log your lifts and watch progressive overload add up.",
        theme_color: "#14161a",
        background_color: "#14161a",
        id: "/",
        scope: "/",
        display: "standalone",
        start_url: "/",
        icons: [
          { src: "pwa-64x64.png", sizes: "64x64", type: "image/png" },
          { src: "pwa-192x192.png", sizes: "192x192", type: "image/png" },
          { src: "pwa-512x512.png", sizes: "512x512", type: "image/png" },
          {
            src: "maskable-icon-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        // /help/ pages are real pages, not app routes: never answer them with the app shell.
        navigateFallbackDenylist: [/^\/api\//, STATIC_PAGES],
        // The exercise demo's renderer and three.js (lib/mannequin.ts, about 150 KB gzipped)
        // aren't installed with the app: most visits never open a demo. They're cached the
        // first time one opens (the "demo" rule below). Precaching them instead is a matter of
        // deleting this line (and the model is then needed in globPatterns too).
        globIgnores: [DEMO_CHUNK, "push-sw.js"],
        // The rest alert: push and notification-tap handlers, plain JS in public/. The browser
        // keeps its own copy with the service worker, so it isn't precached either.
        importScripts: ["push-sw.js"],
        runtimeCaching: [
          {
            // Hashed file names, so a copy is never out of date. Kept to the current build's
            // few files; an older one is dropped first. (Written out here, not a constant: the
            // service worker gets this function's source text, not the config around it.)
            urlPattern: ({ url }) => /^\/assets\/mannequin-[\w-]+\.(js|glb)$/.test(url.pathname),
            handler: "CacheFirst",
            options: {
              cacheName: "demo",
              expiration: { maxEntries: 6 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // The exercise catalog, by version (lib/catalog.ts): a version never changes, so a
            // copy is used without asking. A new one is a new URL; the last two are kept.
            urlPattern: ({ url }) => url.pathname.startsWith("/api/catalog/"),
            handler: "CacheFirst",
            options: {
              cacheName: "catalog",
              expiration: { maxEntries: 2 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // Everything else the app reads (recent, an exercise and its history, a day): fresh
            // when there's signal, the last copy when there isn't. Cleared on sign-in/out
            // (session.ts), since responses are per user. Sign-in itself is never cached, nor
            // a shared routine: a link that's turned off has to stop working.
            urlPattern: ({ url, request }) =>
              request.method === "GET" &&
              url.pathname.startsWith("/api/") &&
              !url.pathname.startsWith("/api/auth/") &&
              !url.pathname.startsWith("/api/shared-routines/"),
            handler: "NetworkFirst",
            options: {
              cacheName: "api",
              networkTimeoutSeconds: 5,
              expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 30 },
            },
          },
        ],
      },
    }),
  ],
  server: {
    port: 5180,
    strictPort: true,
    // The API runs on :8000 in dev; proxying keeps it same-origin, so no CORS setup is needed.
    // API_PROXY points it elsewhere (the Playwright tests run their own API on :8100).
    proxy: { "/api": process.env.API_PROXY ?? "http://127.0.0.1:8000" },
  },
  // Logic tests run in Node; component tests opt in to happy-dom with a comment at the top.
  // e2e/ is Playwright (npm run e2e), not vitest.
  test: { environment: "node", exclude: ["e2e/**", "node_modules/**", "dist/**"] },
});
