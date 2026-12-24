// @vitest-environment happy-dom
import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, ApiError } from "../lib/api";
import DemoRequest from "./DemoRequest.vue";

const put = vi.spyOn(api, "requestDemo");
const show = (requested = false) => mount(DemoRequest, { props: { exerciseId: 7, requested } });

describe("DemoRequest", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    put.mockResolvedValue(undefined);
  });

  it("asks once, however often it's tapped, then shows as requested", async () => {
    let finish!: () => void;
    put.mockImplementation(() => new Promise<void>((r) => (finish = r)));
    const w = show();
    await w.get("button").trigger("click");
    await w.get("button").trigger("click");
    finish();
    await flushPromises();
    expect(put).toHaveBeenCalledExactlyOnceWith(7);
    expect(w.find("button").exists()).toBe(false);
    expect(w.get("[role=status]").text()).toBe("Demo requested. Thanks!");
  });

  it("shows an earlier request instead of the button", () => {
    const w = show(true);
    expect(w.find("button").exists()).toBe(false);
    expect(w.text()).toContain("Demo requested");
  });

  it("without a connection, says so and lets them try again", async () => {
    put.mockRejectedValueOnce(new ApiError(0, "offline"));
    const w = show();
    await w.get("button").trigger("click");
    await flushPromises();
    expect(w.get("[role=status]").text()).toContain("needs a connection");
    await w.get("button").trigger("click");
    await flushPromises();
    expect(w.text()).toContain("Demo requested");
  });
});
