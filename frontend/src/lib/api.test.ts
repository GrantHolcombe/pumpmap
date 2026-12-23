import { afterEach, describe, expect, it, vi } from "vitest";
import { api, sendQueued } from "./api";
import type { QueuedLog } from "./outbox";

const answer = (status: number, body: string, type: string) =>
  vi.stubGlobal("fetch", async () => new Response(body, { status, headers: { "Content-Type": type } }));

afterEach(() => vi.unstubAllGlobals());

describe("too many requests", () => {
  it("says to wait when Cloudflare's rate limiting rule answers with its own page", async () => {
    answer(429, "<html>error code: 1015</html>", "text/html");
    await expect(api.routines()).rejects.toMatchObject({
      status: 429,
      message: "Too many requests. Wait a few seconds and try again.",
    });
  });

  it("keeps the API's own words, which say how long", async () => {
    const detail = "Too many codes requested. Wait 15 minutes and try again.";
    answer(429, JSON.stringify({ detail }), "application/json");
    await expect(api.requestCode("a@example.com")).rejects.toMatchObject({ status: 429, message: detail });
  });

  it("reports a 429 to the outbox, which keeps the entry and tries again", async () => {
    answer(429, "error code: 1015", "text/plain");
    const item = { exercise_id: 1, body: {} } as unknown as QueuedLog;
    expect(await sendQueued(item)).toMatchObject({ ok: false, status: 429 });
  });
});
