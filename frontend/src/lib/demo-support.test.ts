// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canRetry, hasWebGL2, loadFailure, reportDemo, resetDemoSupport } from "./demo-support";

const send = vi.hoisted(() => vi.fn());
vi.mock("./api", () => ({ api: { reportDemo: send } }));

const loseContext = vi.fn();
const webgl = (on: boolean) =>
  vi
    .spyOn(HTMLCanvasElement.prototype, "getContext")
    .mockReturnValue((on ? { getExtension: () => ({ loseContext }) } : null) as never);

beforeEach(() => {
  resetDemoSupport();
  send.mockReset().mockResolvedValue(undefined);
});
afterEach(() => vi.restoreAllMocks());

describe("hasWebGL2", () => {
  it("says whether it's there, and lets go of the one it made", () => {
    webgl(true);
    expect(hasWebGL2()).toBe(true);
    expect(loseContext).toHaveBeenCalled();
  });
  it("is no when it's off (Lockdown Mode) or throws, and asks again next time", () => {
    webgl(false);
    expect(hasWebGL2()).toBe(false);
    webgl(true);
    expect(hasWebGL2()).toBe(true);
  });
});

it("tells a browser that's too old from a download that failed", () => {
  expect(loadFailure(new SyntaxError("Unexpected token '{'"))).toBe("unreadable");
  expect(loadFailure(new TypeError("Importing a module script failed."))).toBe("download");
  expect(loadFailure(new Error("mannequin: 503"))).toBe("download");
  expect((["no-3d", "download", "unreadable", "other"] as const).filter(canRetry)).toEqual(["download", "other"]);
});

describe("reportDemo", () => {
  it("sends each outcome once a visit, with the kind of browser and nothing else", async () => {
    webgl(false);
    reportDemo("no-3d");
    reportDemo("no-3d");
    reportDemo("download");
    expect(send.mock.calls.map(([body]) => body.outcome)).toEqual(["no-3d", "download"]);
    expect(Object.keys(send.mock.calls[0]![0]).sort()).toEqual([
      "browser",
      "browser_version",
      "build",
      "os",
      "os_version",
      "outcome",
      "webgl2",
    ]);
  });
  it("stays quiet when it can't be sent, and tries again with the next demo", async () => {
    webgl(true);
    send.mockRejectedValueOnce(new Error("offline"));
    reportDemo("shown");
    await new Promise((r) => setTimeout(r));
    reportDemo("shown");
    expect(send).toHaveBeenCalledTimes(2);
  });
});
