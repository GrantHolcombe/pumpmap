import { describe, expect, it } from "vitest";
import { describeDevice } from "./device";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)";

describe("describeDevice", () => {
  it.each([
    ["iPhone Safari", `${IPHONE} Version/17.5 Mobile/15E148 Safari/604.1`, 5, ["iOS", "17.5", "Safari", "17.5"]],
    ["iPhone Home Screen app", `${IPHONE} Mobile/15E148`, 5, ["iOS", "17.5", "Safari", null]],
    ["iPhone Chrome", `${IPHONE} CriOS/126.0.6478.54 Mobile/15E148 Safari/604.1`, 5, ["iOS", "17.5", "Chrome", "126.0"]],
    [
      "iPad, which says it's a Mac",
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
      5,
      ["iOS", null, "Safari", "18.1"],
    ],
    [
      "Android Chrome",
      "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36",
      5,
      ["Android", "10", "Chrome", "143.0"],
    ],
    [
      "Samsung Internet",
      "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36",
      5,
      ["Android", "10", "Samsung", "27.0"],
    ],
    [
      "Edge on Windows",
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0",
      0,
      ["Windows", null, "Edge", "143.0"],
    ],
    ["nothing it knows", "curl/8.0", 0, ["Other", null, "Other", null]],
  ] as const)("%s", (_, ua, touch, [os, os_version, browser, browser_version]) => {
    expect(describeDevice(ua, touch)).toEqual({ os, os_version, browser, browser_version });
  });
});
