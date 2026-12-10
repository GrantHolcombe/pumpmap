import assert from "node:assert/strict";
// Routing checks for the Worker with a fake fetch:  node cloudflare/edge/worker.test.mjs
const mod = await import("./worker.js");
const worker = mod.default;
const env = { API_ORIGIN: "https://fn.lambda-url.us-west-2.on.aws/", SITE_ORIGIN: "http://bucket.s3-website-us-west-2.amazonaws.com", ORIGIN_SECRET: "s3cret" };
const TOKEN = "abcdefghijklmnop_-1234";
const calls = [];
const files = { "/index.html": "<div id=\"app\"></div>", "/assets/app-1.js": "js" };
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(url);
  calls.push({ url: u.toString(), init });
  if (u.pathname === "/api/shared-routines/" + TOKEN) {
    return Response.json({ name: "Push <day>", exercises: ["A", "B", "C", "D", "E", "A"].map((name) => ({ name })) });
  }
  if (u.pathname.startsWith("/api/shared-routines/slow")) throw new Error("timed out");
  if (u.host.startsWith("fn.")) return new Response('{"ok":true}', { status: 200, headers: { "content-type": "application/json" } });
  const body = files[u.pathname];
  return body ? new Response(body, { status: 200 }) : new Response("NoSuchKey", { status: 404 });
};
const req = (path, opts = {}) => new Request("https://pumpmap.app" + path, opts);

// API: proxied with the secret and the client IP; a forged X-Client-IP is overwritten.
let r = await worker.fetch(req("/api/health?x=1", { headers: { "CF-Connecting-IP": "203.0.113.9", "X-Client-IP": "6.6.6.6" } }), env);
assert.equal(r.status, 200);
let c = calls.at(-1);
assert.equal(c.url, "https://fn.lambda-url.us-west-2.on.aws/api/health?x=1");
assert.equal(c.init.headers.get("x-origin-verify"), "s3cret");
assert.equal(c.init.headers.get("x-client-ip"), "203.0.113.9");

// POST bodies pass through.
r = await worker.fetch(req("/api/auth/request-code", { method: "POST", body: '{"email":"a@b.c"}', headers: { "content-type": "application/json" } }), env);
assert.equal(calls.at(-1).init.method, "POST");
assert.ok(calls.at(-1).init.body);

// Site: files served, app routes get index.html with 200, missing assets stay 404.
r = await worker.fetch(req("/assets/app-1.js"), env);
assert.equal(r.status, 200); assert.equal(await r.text(), "js");
assert.notEqual(r.headers.get("cache-control"), "no-cache"); // hashed assets keep their caching
r = await worker.fetch(req("/index.html"), env);
assert.equal(r.headers.get("cache-control"), "no-cache"); // the app shell is always revalidated
r = await worker.fetch(req("/exercise/56"), env);
assert.equal(r.status, 200); assert.match(await r.text(), /id="app"/);
assert.equal(r.headers.get("x-content-type-options"), "nosniff");
r = await worker.fetch(req("/assets/missing.js"), env);
assert.equal(r.status, 404);
r = await worker.fetch(req("/", {}), env);
assert.equal(r.status, 200);

// Only GET/HEAD for the site; http goes to https; missing config is a clear 503.
r = await worker.fetch(req("/", { method: "POST" }), env);
assert.equal(r.status, 405);
r = await worker.fetch(new Request("http://pumpmap.app/x"), env);
assert.equal(r.status, 301); assert.equal(r.headers.get("location"), "https://pumpmap.app/x");
r = await worker.fetch(req("/api/health"), { SITE_ORIGIN: env.SITE_ORIGIN });
assert.equal(r.status, 503);
console.log("worker routing: all checks pass");

// North America only: others get the blocked page (or a JSON 403 from the API), except the legal
// pages, crawlers, and Stripe's webhook, which must always get through.
const from = (country, path, opts = {}) => {
  const request = req(path, opts);
  Object.defineProperty(request, "cf", { value: { country } });
  return request;
};
for (const country of ["US", "CA", "MX", "XX"]) {
  r = await worker.fetch(from(country, "/"), env);
  assert.equal(r.status, 200, country);
}
r = await worker.fetch(from("DE", "/"), env);
assert.equal(r.status, 403);
assert.match(await r.text(), /isn't available in your country yet/);
assert.equal(r.headers.get("x-robots-tag"), "noindex");
r = await worker.fetch(from("GB", "/exercise/56"), env);
assert.equal(r.status, 403);
const before = calls.length;
r = await worker.fetch(from("FR", "/api/auth/request-code", { method: "POST", body: "{}" }), env);
assert.equal(r.status, 403);
assert.equal((await r.json()).detail, "PumpMap isn't available in your country yet.");
assert.equal(calls.length, before); // never reached the API
r = await worker.fetch(from("IE", "/api/billing/webhook", { method: "POST", body: "{}" }), env);
assert.equal(r.status, 200); // Stripe, from wherever its servers are
assert.equal(calls.at(-1).url, "https://fn.lambda-url.us-west-2.on.aws/api/billing/webhook");
r = await worker.fetch(from("DE", "/api/billing/webhooks"), env);
assert.equal(r.status, 403); // only the exact path
for (const path of ["/legal/privacy/", "/legal/", "/robots.txt", "/favicon.svg", "/og-image.png"]) {
  r = await worker.fetch(from("DE", path), env);
  assert.notEqual(r.status, 403, path);
}
r = await worker.fetch(from("DE", "/help/"), env);
assert.equal(r.status, 403);
r = await worker.fetch(from("DE", "/", { headers: { "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1)" } }), env);
assert.equal(r.status, 200);
r = await worker.fetch(from("T1", "/"), env);
assert.equal(r.status, 403); // Tor counts as outside

// Shared routines: the app shell with the routine in its preview tags, not for search engines.
// (HTMLRewriter only exists in Workers; this stand-in records what would be set.)
let tags;
globalThis.HTMLRewriter = class {
  on(selector, handler) {
    handler.element({
      setAttribute: (name, value) => (tags[selector] = value),
      setInnerContent: (value) => (tags[selector] = value),
    });
    return this;
  }
  transform(page) {
    return page;
  }
};
const open = async (path, opts) => {
  tags = {};
  return worker.fetch(req(path, opts), env);
};
r = await open(`/r/${TOKEN}`, { headers: { "CF-Connecting-IP": "203.0.113.9" } });
assert.equal(r.status, 200);
assert.match(await r.text(), /id="app"/);
assert.equal(r.headers.get("x-robots-tag"), "noindex");
assert.equal(tags.title, "Push <day>: a workout routine on PumpMap");
assert.equal(tags['meta[property="og:description"]'], "A, B, C, D and 1 more. Add it to your routines, free.");
assert.equal(tags['meta[property="og:url"]'], `https://pumpmap.app/r/${TOKEN}`);
c = calls.find((x) => x.url.endsWith(TOKEN) && x.init.headers);
assert.equal(c.init.headers["X-Origin-Verify"], "s3cret");
assert.equal(c.init.headers["X-Client-IP"], "203.0.113.9");
// The API down, or not a link: the normal page.
for (const path of ["/r/slow-slow-slow-slow-1", "/r/short"]) {
  r = await open(path);
  assert.equal(r.status, 200, path);
  assert.deepEqual(tags, {}, path);
}
r = await worker.fetch(from("DE", `/r/${TOKEN}`), env);
assert.equal(r.status, 403); // North America only, like the app
assert.equal(mod.previewText({ name: "X", exercises: [] }).description, "Add it to your routines, free.");
console.log("worker shared routines: all checks pass");
