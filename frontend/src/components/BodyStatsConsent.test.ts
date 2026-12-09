// @vitest-environment happy-dom
import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CONSENT_VERSION } from "../lib/body-stats";
import { session, type User } from "../lib/session";
import BodyStatsConsent from "./BodyStatsConsent.vue";

const consent = vi.fn();
vi.mock("../lib/api", () => ({ api: { bodyStatsConsent: (v: number) => consent(v) } }));
vi.mock("../lib/back", () => ({ useBack: () => () => {} }));

const user = (more: Partial<User> = {}): User => ({ id: 1, email: "a@b.c", unit: "lb", ...more });

beforeEach(() => {
  session.user = user();
  consent.mockReset();
});

describe("BodyStatsConsent", () => {
  it("says what's kept, why, who handles it and how to undo it, and links the notice", () => {
    const text = mount(BodyStatsConsent).text();
    expect(text).toContain("This is health information");
    expect(text).toContain("the companies that host the app for us");
    expect(text).toContain("never sell it");
    expect(text).toContain("Turning body stats off in Settings deletes everything");
    expect(mount(BodyStatsConsent).find('a[href="/legal/health-data/"]').exists()).toBe(true);
  });

  it("agrees to the current wording and turns body stats on", async () => {
    const on = user({ body_stats_consent_at: "2026-12-08T10:00:00Z", body_stats_consent_version: CONSENT_VERSION });
    consent.mockResolvedValue(on);
    const w = mount(BodyStatsConsent);
    await w.get("button.btn-primary").trigger("click");
    await flushPromises();
    expect(consent).toHaveBeenCalledWith(CONSENT_VERSION);
    expect(session.user?.body_stats_consent_version).toBe(CONSENT_VERSION);
  });

  it("shows the error and stays off if saving fails", async () => {
    consent.mockRejectedValue(new Error("Can't reach the server. Check your connection."));
    const w = mount(BodyStatsConsent);
    await w.get("button.btn-primary").trigger("click");
    await flushPromises();
    expect(w.get('[role="alert"]').text()).toContain("Can't reach the server");
    expect(session.user?.body_stats_consent_at).toBeUndefined();
  });

  it("explains why when asking again", () => {
    expect(mount(BodyStatsConsent, { props: { again: true } }).text()).toContain("please read this again");
  });
});
