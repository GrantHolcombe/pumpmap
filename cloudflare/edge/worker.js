// Cloudflare Worker "pumpmap-edge", route <app hostname>/* (pumpmap.app/* for now)
//
// The app's front door. One hostname for everything, so the PWA and its API share an origin
// (no CORS) and the Lambda behind it is only reachable through here:
//
//   /api/*   -> the API's Lambda Function URL, with the X-Origin-Verify secret (the API refuses
//               requests without it) and the visitor's IP as X-Client-IP (for the sign-in rate
//               limit; anything a browser sent under that name is overwritten).
//               /api/catalog/<version> (the exercise catalog, the same for everyone) is kept in
//               Cloudflare's cache, so most loads never reach the Lambda (see cachedCatalog).
//               /api/shared-routines/<token> is kept there for a minute (see cachedShare).
//   anything else -> the built PWA in S3 (the bucket only answers Cloudflare's addresses). App
//               routes like /exercise/56 aren't files, so they get index.html and the Vue router
//               takes over.
//               /r/<token> (a shared routine) also gets that routine's name and exercises in its
//               link-preview tags, since the crawlers that read them don't run the app.
//
// Settings (dashboard: Workers & Pages > pumpmap-edge > Settings > Variables and Secrets):
//   API_ORIGIN     plain text  the Function URL, e.g. https://abc.lambda-url.us-west-2.on.aws/
//   SITE_ORIGIN    plain text  the bucket's website endpoint (web stack output WebsiteOrigin)
//   ORIGIN_SECRET  secret      the same value as the api stack's OriginSecret parameter
//
// It also limits PumpMap to North America (US, Canada, Mexico) for now, like Setups.Bike, until
// the privacy work covers GDPR and other countries' rules: anyone else gets a short page saying
// so (see geoBlock).
//
// Deploy: paste this file into the Worker in the Cloudflare dashboard and click Deploy.

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Strict-Transport-Security": "max-age=31536000",
};

// --- North America only (Grant, 2026-12-03) ---------------------------------------------------
// To lift it: set GEO_LIMIT to false and deploy. The Privacy Policy and Terms say the app is
// offered in these countries only, so change them in the same change.
const GEO_LIMIT = true;
const ALLOWED_COUNTRIES = new Set(["US", "CA", "MX"]);
// Served to everyone: the legal pages, robots.txt and the files the blocked page and link
// previews use. Stripe's webhook calls come from Stripe's servers, wherever they are, and must
// always get through, or a payment wouldn't switch Pro on; /api/health is for uptime checks.
const OPEN_PATHS =
  /^\/(legal(\/|$)|robots\.txt$|favicon\.(svg|ico)$|og-image\.png$|apple-touch-icon|api\/billing\/webhook$|api\/health$)/;
// Search and link-preview crawlers, from any country, so search listings and shared links keep
// working. A user agent can be faked, but that only gets someone what a VPN would; the point is
// to show the service isn't offered outside North America.
const CRAWLERS =
  /googlebot|google-inspectiontool|bingbot|duckduckbot|applebot|facebookexternalhit|facebot|twitterbot|slackbot|discordbot|linkedinbot|whatsapp|telegrambot|pinterest|redditbot|embedly/i;

/** The refusal for a visitor outside North America, or null to carry on. request.cf.country is
 *  Cloudflare's guess from the IP; when it's missing (tests) or unknown ("XX") the visitor is let
 *  through rather than wrongly refused. Tor ("T1") counts as outside. */
export function geoBlock(request, url) {
  if (!GEO_LIMIT) return null;
  const country = ((request.cf && request.cf.country) || "").toUpperCase();
  if (!country || country === "XX" || ALLOWED_COUNTRIES.has(country)) return null;
  if (OPEN_PATHS.test(url.pathname)) return null;
  if (CRAWLERS.test(request.headers.get("user-agent") || "")) return null;
  console.log("geo blocked", country);
  const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex", ...SECURITY_HEADERS };
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
    return json({ detail: "PumpMap isn't available in your country yet." }, 403);
  }
  return new Response(BLOCKED_PAGE, {
    status: 403,
    headers: { "Content-Type": "text/html; charset=utf-8", ...headers },
  });
}

// Self-contained, in the app's colors (docs/STYLE_GUIDE.md), dark and light.
const BLOCKED_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="color-scheme" content="dark light">
<title>PumpMap isn't available in your country yet</title>
<style>
  :root { --bg: #14161a; --text: #f2f3f5; --muted: #9aa1ad; --accent: #ff7a1a; }
  @media (prefers-color-scheme: light) {
    :root { --bg: #f5f6f8; --text: #15171b; --muted: #5d6573; --accent: #e85f00; }
  }
  body { margin: 0; background: var(--bg); color: var(--text);
    font: 17px/1.6 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  main { max-width: 480px; margin: 0 auto; padding: 48px 16px; }
  img { width: 56px; height: 56px; }
  h1 { font-size: 1.5rem; line-height: 1.25; margin: 16px 0 12px; }
  p { margin: 0 0 12px; }
  .muted { color: var(--muted); font-size: 0.9rem; }
  a { color: var(--accent); }
</style>
</head>
<body>
<main>
  <img src="/favicon.svg" alt="PumpMap">
  <h1>PumpMap isn't available in your country yet</h1>
  <p>For now PumpMap is only open in the United States, Canada and Mexico. We'd like to bring it
  to more places.</p>
  <p class="muted">In one of those countries and seeing this (on a VPN, for example)? Turn the VPN
  off and reload. <a href="/legal/privacy/">Privacy Policy</a></p>
</main>
</body>
</html>`;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.protocol === "http:") {
      url.protocol = "https:";
      return Response.redirect(url.toString(), 301);
    }
    const blocked = geoBlock(request, url);
    if (blocked) return blocked;
    if (CATALOG_PATH.test(url.pathname) && request.method === "GET") {
      return cachedCatalog(request, url, env, ctx);
    }
    if (SHARED_API_PATH.test(url.pathname) && request.method === "GET") {
      return cachedShare(request, url.origin + url.pathname, env, ctx);
    }
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      return purgeNamed(await proxyApi(request, url, env), url);
    }
    const shared = SHARE_PATH.exec(url.pathname);
    if (shared && request.method === "GET") {
      return sharedRoutine(request, url, env, ctx, shared[1]);
    }
    return serveSite(request, url, env);
  },
};

// --- Link previews for shared routines --------------------------------------------------------
const SHARE_PATH = /^\/r\/([A-Za-z0-9_-]{16,32})\/?$/;

/** The app, with the routine in its preview tags. A link that isn't active, or an API that's slow
 *  or down, gets the normal page. */
async function sharedRoutine(request, url, env, ctx, token) {
  const [page, routine] = await Promise.all([
    serveSite(request, url, env),
    lookUpRoutine(request, url, env, ctx, token),
  ]);
  page.headers.set("X-Robots-Tag", "noindex"); // for people with the link, not for search
  if (!page.ok || !routine) return page;
  const { title, description } = previewText(routine);
  const link = `${url.origin}/r/${token}`;
  const set = (name, value) => ({ element: (el) => void el.setAttribute(name, value) });
  return new HTMLRewriter()
    .on("title", { element: (el) => void el.setInnerContent(title) })
    .on('link[rel="canonical"]', set("href", link))
    .on('meta[name="description"]', set("content", description))
    .on('meta[property="og:title"]', set("content", title))
    .on('meta[property="og:description"]', set("content", description))
    .on('meta[property="og:url"]', set("content", link))
    .transform(page);
}

async function lookUpRoutine(request, url, env, ctx, token) {
  try {
    const address = `${url.origin}/api/shared-routines/${token}`;
    const res = await cachedShare(request, address, env, ctx, AbortSignal.timeout(3000));
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

/** Only what the public page shows: the routine's name and its first few exercises. */
export function previewText({ name, exercises }) {
  const names = [...new Set(exercises.map((e) => e.name))];
  const more = names.length - 4;
  const list = more > 0 ? `${names.slice(0, 4).join(", ")} and ${more} more` : names.join(", ");
  return {
    title: `${name}: a workout routine on PumpMap`,
    description: `${list ? `${list}. ` : ""}Add it to your routines, free.`,
  };
}

// --- The exercise catalog at the edge ----------------------------------------------------------
// GET /api/catalog/<version> is public and immutable: the API names the current version in
// GET /api/exercises/mine and changes it whenever the catalog does, so a cached copy is never
// wrong and nothing has to be purged. Kept in this data center's cache (the Cache API: a fetch to
// the Lambda's own hostname isn't cached by Cloudflare by itself) for as long as the API's
// Cache-Control allows. Only 200s with "public" are stored: an old version's redirect never is.
const CATALOG_PATH = /^\/api\/catalog\/[0-9a-f]{16}$/;

async function cachedCatalog(request, url, env, ctx) {
  const res = await edgeCached(request, url.origin + url.pathname, env, ctx, [200]);
  // The app (or a browser) that already has this version gets a 304, from the edge.
  const etag = res.headers.get("ETag");
  const asked = request.headers.get("If-None-Match");
  if (res.status === 200 && etag && asked && asked.includes(etag.replace(/^W\//, ""))) {
    return new Response(null, { status: 304, headers: res.headers });
  }
  return res;
}

// --- Shared routines at the edge ---------------------------------------------------------------
// GET /api/shared-routines/<token> is public too, but it can change: the sharer edits the routine or
// turns the link off. So the API lets it be kept for a minute only (EDGE_CACHE in
// backend/app/routers/shares.py). That's enough for the burst of preview bots a group chat brings,
// and the longest anyone can still see a link that's off. Previews and the app share one copy. A
// 404 is kept as well, since a link that isn't active never becomes active. Adding the routine is a
// POST, never cached, so it stops the moment the link is off.
const SHARED_API_PATH = /^\/api\/shared-routines\/[A-Za-z0-9_-]{16,32}$/;

async function cachedShare(request, address, env, ctx, signal) {
  const res = await edgeCached(request, address, env, ctx, [200, 404], signal);
  res.headers.set("Cache-Control", "no-store"); // the minute is for the edge, not for browsers
  return res;
}

/** The API names a page to forget (X-Edge-Purge) when a link is turned off. This only reaches the
 *  data center handling this request, usually the sharer's own; elsewhere the minute runs out. */
async function purgeNamed(res, url) {
  const path = res.headers.get("X-Edge-Purge");
  if (!path) return res;
  const out = new Response(res.body, res);
  out.headers.delete("X-Edge-Purge");
  const cache = globalThis.caches && globalThis.caches.default;
  if (cache && SHARED_API_PATH.test(path)) {
    try {
      await cache.delete(new Request(url.origin + path));
    } catch {
      // The link is off either way, and the copy goes within the minute.
    }
  }
  return out;
}

/** A public API response from this data center's cache, or from the API and then stored for as long
 *  as its Cache-Control allows. Only the given statuses, marked "public", are stored. */
async function edgeCached(request, address, env, ctx, statuses, signal) {
  const cache = globalThis.caches && globalThis.caches.default;
  // Keyed by the URL alone: no query string, and nobody's sign-in rides along.
  const key = new Request(address);
  let res = cache ? await cache.match(key) : undefined;
  const hit = Boolean(res);
  if (!res) {
    const headers = new Headers(request.headers);
    headers.delete("Authorization");
    headers.delete("Cookie");
    headers.delete("If-None-Match"); // fetch the whole body, so there's something to store
    res = await proxyApi(new Request(key, { headers }), new URL(key.url), env, signal);
    const control = res.headers.get("Cache-Control") || "";
    if (cache && statuses.includes(res.status) && /\bpublic\b/.test(control)) {
      const stored = cache.put(key, res.clone());
      if (ctx) ctx.waitUntil(stored);
      else await stored;
    }
  }
  res = new Response(res.body, res);
  res.headers.set("X-Edge-Cache", hit ? "HIT" : "MISS"); // for k6 and curl
  // A stored copy's Server-Timing is from the request that filled the cache, not this one.
  if (hit) res.headers.delete("Server-Timing");
  return res;
}

async function proxyApi(request, url, env, signal) {
  if (!env.API_ORIGIN || !env.ORIGIN_SECRET) {
    return json({ detail: "API not configured" }, 503);
  }
  const target = new URL(url.pathname + url.search, env.API_ORIGIN);
  const headers = new Headers(request.headers);
  headers.set("X-Origin-Verify", env.ORIGIN_SECRET);
  headers.set("X-Client-IP", request.headers.get("CF-Connecting-IP") || "");
  const hasBody = !["GET", "HEAD"].includes(request.method);
  try {
    return await fetch(target, {
      method: request.method,
      headers,
      body: hasBody ? request.body : undefined,
      redirect: "manual",
      signal,
    });
  } catch {
    return json({ detail: "Can't reach the API right now. Try again in a moment." }, 502);
  }
}

async function serveSite(request, url, env) {
  if (!["GET", "HEAD"].includes(request.method)) {
    return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
  }
  const origin = env.SITE_ORIGIN.replace(/\/$/, "");
  let res = await fetch(origin + url.pathname, { method: request.method });
  // Not a file: an app route (no extension in the last path segment) gets the app shell.
  const lastSegment = url.pathname.split("/").pop() || "";
  if (res.status === 404 && !lastSegment.includes(".")) {
    res = await fetch(origin + "/index.html", { method: request.method });
  }
  const out = new Response(res.body, res);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) out.headers.set(name, value);
  // Only the hashed build files under /assets/ may be cached. Everything else (index.html, the
  // service worker, the manifest, icons) must be revalidated, or app updates get stuck on
  // phones. Set here because the zone's Browser Cache TTL otherwise replaces S3's no-cache.
  if (!url.pathname.startsWith("/assets/")) out.headers.set("Cache-Control", "no-cache");
  return out;
}

function json(body, status) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...SECURITY_HEADERS },
  });
}
