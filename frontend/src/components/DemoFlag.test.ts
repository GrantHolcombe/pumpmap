// @vitest-environment happy-dom
import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, type DemoFlag as Flag } from "../lib/api";
import DemoFlag from "./DemoFlag.vue";

const put = vi.spyOn(api, "flagDemo");
const del = vi.spyOn(api, "unflagDemo");

function show(flag: Flag = { flagged: false, note: null }) {
  const w = mount(DemoFlag, { props: { exerciseId: 7, view: "side", flag } });
  const box = () => w.get<HTMLInputElement>("input[type=checkbox]");
  const note = () => w.find<HTMLInputElement>("input[type=text]");
  const status = () => w.get("[role=status]").text();
  return { w, box, note, status };
}

describe("DemoFlag", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    put.mockImplementation(async (_id, body) => ({ flagged: true, note: body.note ?? null }));
    del.mockResolvedValue(undefined);
  });

  it("saves as soon as it's ticked, with the view, and unticking removes it", async () => {
    const { box, note, status } = show();
    expect(note().exists()).toBe(false);
    await box().setValue(true);
    await flushPromises();
    expect(put).toHaveBeenCalledWith(7, { view: "side", build: expect.any(String) });
    expect(status()).toBe("Flagged. Thanks!");
    expect(note().exists()).toBe(true);

    await box().setValue(false);
    await flushPromises();
    expect(del).toHaveBeenCalledWith(7);
    expect(note().exists()).toBe(false);
  });

  it("comes back ticked with its note, and saves the note only when it changed", async () => {
    const { box, note, status } = show({ flagged: true, note: "wrist twists" });
    expect(box().element.checked).toBe(true);
    expect(note().element.value).toBe("wrist twists");
    await note().trigger("blur");
    expect(put).not.toHaveBeenCalled();

    await note().setValue("  left wrist twists ");
    await note().trigger("blur");
    await flushPromises();
    expect(put).toHaveBeenCalledWith(7, expect.objectContaining({ note: "left wrist twists" }));
    expect(status()).toBe("Note saved.");
  });

  it("without a connection, unticks itself and says so", async () => {
    put.mockRejectedValue(new ApiError(0, "offline"));
    const { box, status } = show();
    await box().setValue(true);
    await flushPromises();
    expect(box().element.checked).toBe(false);
    expect(status()).toContain("needs a connection");
  });

  it("keeps a note that couldn't be saved in the field, to try again", async () => {
    put.mockRejectedValueOnce(new ApiError(0, "offline"));
    const { note, status } = show({ flagged: true, note: null });
    await note().setValue("knees cave");
    await note().trigger("blur");
    await flushPromises();
    expect(status()).toContain("Not saved");
    expect(note().element.value).toBe("knees cave");
    await note().trigger("blur");
    await flushPromises();
    expect(status()).toBe("Note saved.");
  });

  it("sends a note and then an untick in that order", async () => {
    const order: string[] = [];
    let finish!: () => void;
    put.mockImplementation(async (_id, body) => {
      await new Promise<void>((r) => (finish = r));
      order.push("note");
      return { flagged: true, note: body.note ?? null };
    });
    del.mockImplementation(async () => void order.push("untick"));
    const { box, note } = show({ flagged: true, note: null });
    await note().setValue("knees cave");
    await note().trigger("blur");
    await box().setValue(false);
    await flushPromises();
    expect(order).toEqual([]);
    finish();
    await flushPromises();
    expect(order).toEqual(["note", "untick"]);
    expect(box().element.checked).toBe(false);
  });

  it("keeps a note saved while the demo was being hidden", async () => {
    const flag: Flag = { flagged: true, note: null };
    const { w, note } = show(flag);
    await note().setValue("knees cave");
    await note().trigger("blur");
    w.unmount();
    await flushPromises();
    expect(show(flag).note().element.value).toBe("knees cave");
  });
});
