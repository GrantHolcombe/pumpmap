// @vitest-environment happy-dom
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import DeleteAccountDialog from "./DeleteAccountDialog.vue";

function setup(props: Partial<{ subscribed: boolean; busy: boolean; error: string }> = {}) {
  return mount(DeleteAccountDialog, {
    props: { open: true, email: "lifter@example.com", subscribed: false, ...props },
    attachTo: document.body,
  });
}

const deleteButton = (w: ReturnType<typeof setup>) =>
  w.findAll("button").find((b) => b.text() === "Delete account")!;

describe("DeleteAccountDialog", () => {
  it("says what goes and that it can't be undone", () => {
    const w = setup();
    expect(w.text()).toContain("your whole log, custom exercises, workouts, routines and body stats");
    expect(w.text()).toContain("It can't be undone.");
    expect(w.text()).not.toContain("subscription");
  });

  it("mentions the subscription only when there is one", () => {
    expect(setup({ subscribed: true }).text()).toContain("Your Pro subscription is cancelled now");
  });

  it("only deletes once the email is typed, in any case and with spaces", async () => {
    const w = setup();
    expect(deleteButton(w).attributes("disabled")).toBeDefined();
    await w.get("#delete-email").setValue("lifter@example");
    expect(deleteButton(w).attributes("disabled")).toBeDefined();
    await w.get("form").trigger("submit");
    expect(w.emitted("confirm")).toBeUndefined();

    await w.get("#delete-email").setValue("  Lifter@Example.com ");
    expect(deleteButton(w).attributes("disabled")).toBeUndefined();
    await w.get("form").trigger("submit");
    const sent = w.emitted<[string]>("confirm")!;
    expect(sent).toHaveLength(1);
    expect(sent[0][0].trim().toLowerCase()).toBe("lifter@example.com");
  });

  it("shows the API's error and doesn't submit twice while busy", async () => {
    const w = setup({ busy: true, error: "Can't reach payments" });
    expect(w.get('[role="alert"]').text()).toBe("Can't reach payments");
    await w.get("#delete-email").setValue("lifter@example.com");
    await w.get("form").trigger("submit");
    expect(w.emitted("confirm")).toBeUndefined();
    expect(w.text()).toContain("Deleting…");
  });

  it("Cancel just closes", async () => {
    const w = setup();
    await w.findAll("button").find((b) => b.text() === "Cancel")!.trigger("click");
    expect(w.emitted("cancel")).toHaveLength(1);
  });
});
