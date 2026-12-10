// @vitest-environment happy-dom
import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, api } from "../lib/api";
import { closeUpgrade, upgrade } from "../lib/pro";
import { session } from "../lib/session";
import ShareRoutineDialog from "./ShareRoutineDialog.vue";

const link = (id: number, copies = 0) => ({ id, token: `token-${id}`, created_at: "2026-12-10T00:00:00Z", copies });

async function open(links = [link(1, 2)]) {
  vi.spyOn(api, "routineShares").mockResolvedValue(links);
  const w = mount(ShareRoutineDialog, { props: { open: true, routineId: 7, name: "Push" } });
  await flushPromises();
  return w;
}
const button = (w: Awaited<ReturnType<typeof open>>, text: string) =>
  w.findAll("button").find((b) => b.text() === text);

beforeEach(() => {
  vi.restoreAllMocks();
  closeUpgrade();
  session.user = { id: 1, email: "a@b.c", unit: "lb", pro: true };
});

describe("ShareRoutineDialog", () => {
  it("makes a link", async () => {
    const create = vi.spyOn(api, "createRoutineShare").mockResolvedValue(link(2));
    const w = await open([]);
    await button(w, "Create link")!.trigger("click");
    await flushPromises();
    expect(create).toHaveBeenCalledWith(7);
    expect(w.text()).toContain("/r/token-2");
    expect(w.text()).toContain("Not added yet");
  });

  it("turns a link off only after a second tap", async () => {
    const revoke = vi.spyOn(api, "revokeRoutineShare").mockResolvedValue(undefined);
    const w = await open();
    expect(w.text()).toContain("Added 2 times");
    await button(w, "Turn off link")!.trigger("click");
    expect(revoke).not.toHaveBeenCalled();
    await button(w, "Turn off")!.trigger("click");
    await flushPromises();
    expect(revoke).toHaveBeenCalledWith(1);
    expect(w.text()).not.toContain("/r/token-1");
  });

  it("without Pro, existing links can be turned off but not added to", async () => {
    session.user!.pro = false;
    const w = await open();
    expect(button(w, "Turn off link")).toBeTruthy();
    expect(button(w, "New link")).toBeUndefined();
  });

  it("offers Pro if the API says it's needed", async () => {
    vi.spyOn(api, "createRoutineShare").mockRejectedValue(new ApiError(402, "Pro"));
    const w = await open([]);
    await button(w, "Create link")!.trigger("click");
    await flushPromises();
    expect(upgrade.feature).toBe("Sharing a routine");
    expect(w.emitted("close")).toBeTruthy();
  });
});
