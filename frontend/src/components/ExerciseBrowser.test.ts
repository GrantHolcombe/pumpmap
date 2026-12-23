// @vitest-environment happy-dom
import { mount, RouterLinkStub } from "@vue/test-utils";
import { beforeEach, describe, expect, it } from "vitest";
import type { Exercise } from "../lib/api";
import { session, type User } from "../lib/session";
import ExerciseBrowser from "./ExerciseBrowser.vue";

const GROUPS = ["Chest", "Back", "Shoulders", "Arms", "Legs", "Core"];
const EQUIPMENT = ["Barbell", "Dumbbell", "Cable", "Machine"];

// A made-up catalog the size of the free-exercise-db import (~800).
function bigCatalog(): Exercise[] {
  return Array.from({ length: 800 }, (_, i) => ({
    id: i + 1,
    name: `Lift ${String(i).padStart(3, "0")}`,
    equipment: EQUIPMENT[i % EQUIPMENT.length]!,
    muscle_group: GROUPS[i % GROUPS.length]!,
    custom: false,
    retired: false,
    logged: 0,
  }));
}

let keyN = 0;
function mountIt(props: Partial<InstanceType<typeof ExerciseBrowser>["$props"]> = {}, exercises = bigCatalog()) {
  return mount(ExerciseBrowser, {
    props: {
      exercises,
      mode: "link",
      listKey: `test-${keyN++}`,
      inputId: "search",
      label: "Find an exercise",
      ...props,
    },
    global: { stubs: { RouterLink: RouterLinkStub } },
    attachTo: document.body,
  });
}
type W = ReturnType<typeof mountIt>;

const summaries = (w: W) => w.findAll("summary").map((s) => s.text().replace("›", "").replace(/\s+/g, " ").trim());
const details = (w: W, group: string) => w.findAll("details").find((d) => d.find("summary").text().startsWith(group))!;
const rows = (w: W) => w.findAllComponents(RouterLinkStub);

async function toggle(w: W, group: string) {
  const d = details(w, group).element as HTMLDetailsElement;
  d.open = !d.open;
  d.dispatchEvent(new Event("toggle"));
  await w.vm.$nextTick();
}

beforeEach(() => {
  document.body.innerHTML = "";
  session.user = null;
});

describe("ExerciseBrowser", () => {
  it("opens on short lists: closed muscle-group sections with counts", () => {
    const w = mountIt();
    expect(summaries(w)).toEqual([
      "Chest (134)",
      "Back (134)",
      "Shoulders (133)",
      "Arms (133)",
      "Legs (133)",
      "Core (133)",
    ]);
    expect(w.findAll("details[open]")).toHaveLength(0);
    expect(rows(w)).toHaveLength(0); // nothing rendered inside closed sections
  });

  it("opens and closes a section, as a real disclosure", async () => {
    const w = mountIt();
    await toggle(w, "Legs");
    expect(details(w, "Legs").attributes("open")).toBeDefined();
    expect(rows(w)).toHaveLength(133);
    expect(rows(w)[0]!.props("to")).toBe("/exercise/5");
    await toggle(w, "Legs");
    expect(rows(w)).toHaveLength(0);
  });

  it("remembers open sections for the visit, per list", async () => {
    const first = mountIt({ listKey: "remember" });
    await toggle(first, "Back");
    first.unmount();
    const again = mountIt({ listKey: "remember" });
    expect(details(again, "Back").attributes("open")).toBeDefined();
    expect(details(again, "Chest").attributes("open")).toBeUndefined();
    const other = mountIt({ listKey: "elsewhere" });
    expect(other.findAll("details[open]")).toHaveLength(0);
  });

  it("narrows the sections by equipment chip", async () => {
    const w = mountIt();
    await w.findAll("button.chip").find((b) => b.text() === "Cable")!.trigger("click");
    expect(summaries(w)[0]).toBe("Chest (67)");
    expect(w.emitted("update:chip")).toEqual([["Cable"]]);
  });

  it("search ignores sections and finds an exercise in a closed one", async () => {
    const w = mountIt();
    await w.find("input").setValue("lift 799");
    expect(w.findAll("details")).toHaveLength(0);
    expect(w.find("h2").text()).toBe("1 match");
    expect(rows(w).map((r) => r.text())).toEqual([expect.stringContaining("Lift 799")]);
  });

  it("search lists our own exercises before imported ones on the same match", async () => {
    const list = bigCatalog();
    list.push(
      { ...list[0]!, id: 9001, name: "Zottman Curl", imported: true, logged: 9 },
      { ...list[0]!, id: 9002, name: "Barbell Curl", imported: false },
      { ...list[0]!, id: 9003, name: "Cable Curl", imported: false },
    );
    const w = mountIt({}, list);
    await w.find("input").setValue("curl");
    // All three "contain" curl; ours first even though Zottman Curl is logged more.
    expect(rows(w).map((r) => r.text().split("\n")[0])).toEqual([
      expect.stringContaining("Barbell Curl"),
      expect.stringContaining("Cable Curl"),
      expect.stringContaining("Zottman Curl"),
    ]);
  });

  it("caps a broad search at 50 and says so", async () => {
    const w = mountIt();
    await w.find("input").setValue("lift");
    expect(w.find("h2").text()).toBe("800 matches");
    expect(rows(w)).toHaveLength(50);
    expect(w.text()).toContain("Showing the best 50");
  });

  it("shows Your exercises, most used first, minus the ones excepted", () => {
    const list = bigCatalog();
    list[10]!.logged = 2;
    list[20]!.logged = 9;
    list[30]!.logged = 5;
    const w = mountIt({ except: [list[30]!.id] }, list);
    const mine = w.find('ul[aria-label="Your exercises"]');
    expect(mine.findAll("li").map((li) => li.text().slice(0, 8))).toEqual(["Lift 020", "Lift 010"]);
    expect(w.findAll("h2").map((h) => h.text())).toEqual(["Your exercises", "Browse all"]);
  });

  describe("Your exercises length (beta)", () => {
    const tryLength = (variant: string) => {
      session.user = { beta: true, experiments: { "your-exercises-length": variant } } as unknown as User;
    };
    /** The first `n` logged, Lift 000 the most. */
    const logged = (n: number) => {
      const list = bigCatalog();
      for (let i = 0; i < n; i++) list[i]!.logged = 100 - i;
      return list;
    };
    const mine = (w: W) => w.findAll('ul[aria-label="Your exercises"] > li');
    const showAll = (w: W) => w.findAll("button").find((b) => b.text().startsWith("Show all"));

    it.each([
      ["5", 5],
      ["10", 10],
      ["20", 20],
    ])("%s: shows that many, then the rest in place", async (variant, count) => {
      tryLength(variant);
      const w = mountIt({}, logged(33));
      expect(mine(w)).toHaveLength(count);
      expect(showAll(w)!.text()).toBe("Show all 33");
      await showAll(w)!.trigger("click");
      expect(mine(w)).toHaveLength(33);
      expect(showAll(w)).toBeUndefined();
      // Focus moves to the first one revealed, since the button is gone.
      await w.vm.$nextTick();
      expect(document.activeElement?.textContent).toContain(`Lift ${String(count).padStart(3, "0")}`);
    });

    it("shows everything for All, and for anyone not in beta", () => {
      tryLength("all");
      const all = mountIt({}, logged(33));
      expect(mine(all)).toHaveLength(33);
      expect(showAll(all)).toBeUndefined();
      session.user = { beta: false, experiments: { "your-exercises-length": "5" } } as unknown as User;
      expect(mine(mountIt({}, logged(33)))).toHaveLength(33);
    });

    it("has no button when they all fit", () => {
      tryLength("5");
      const w = mountIt({}, logged(5));
      expect(mine(w)).toHaveLength(5);
      expect(showAll(w)).toBeUndefined();
    });

    it("counts after leaving out what Recent shows", () => {
      tryLength("5");
      const w = mountIt({ except: [1, 2, 3] }, logged(9));
      expect(mine(w).map((li) => li.text().slice(0, 8))).toEqual([
        "Lift 003",
        "Lift 004",
        "Lift 005",
        "Lift 006",
        "Lift 007",
      ]);
      expect(showAll(w)!.text()).toBe("Show all 6");
    });

    it("stays open for the visit, per list, until another length is chosen", async () => {
      tryLength("5");
      const first = mountIt({ listKey: "length" }, logged(33));
      await showAll(first)!.trigger("click");
      first.unmount();
      expect(mine(mountIt({ listKey: "length" }, logged(33)))).toHaveLength(33);
      expect(mine(mountIt({ listKey: "length-elsewhere" }, logged(33)))).toHaveLength(5);
      tryLength("10");
      expect(mine(mountIt({ listKey: "length" }, logged(33)))).toHaveLength(10);
    });

    it("search still covers the ones past the cap", async () => {
      tryLength("5");
      const w = mountIt({}, logged(33));
      await w.find("input").setValue("lift 032");
      expect(rows(w).map((r) => r.text())).toEqual([expect.stringContaining("Lift 032")]);
    });
  });

  it("in pick mode, rows are buttons and Enter picks the top match", async () => {
    const w = mountIt({ mode: "pick" });
    await w.find("input").setValue("lift 012");
    await w.find("input").trigger("keydown", { key: "Enter" });
    expect(w.emitted("pick")![0]![0]).toMatchObject({ name: "Lift 012" }); // exact match first
    await w.find("input").setValue("lift 01");
    await w.findAll("button.pick")[1]!.trigger("click");
    expect(w.emitted("pick")![1]![0]).toMatchObject({ name: "Lift 011" });
    expect(rows(w)).toHaveLength(0);
  });

  it("shows the empty slot when nothing matches", async () => {
    const w = mount(ExerciseBrowser, {
      props: { exercises: bigCatalog(), mode: "link", listKey: "e", inputId: "s", label: "Find" },
      slots: { empty: "<p>Nothing here</p>" },
      global: { stubs: { RouterLink: RouterLinkStub } },
    });
    await w.find("input").setValue("zzz");
    expect(w.text()).toContain("Nothing here");
  });

  it("shows no lists before the exercises arrive", () => {
    const w = mountIt({}, []);
    expect(w.findAll("h2")).toHaveLength(0);
    expect(w.text()).not.toContain("No exercises use");
  });
});
