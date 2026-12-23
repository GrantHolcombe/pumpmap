// The kind of browser and system, for the demo reports (lib/demo-support.ts): names from a short
// list and major.minor versions, never the browser's full description of itself.
import { isIOS } from "./install";

export interface Device {
  os: "iOS" | "Android" | "Windows" | "macOS" | "Linux" | "Other";
  /** Browsers freeze some of these on purpose: Android says 10, and iOS 26 and later says 18.x. The
   *  browser's version is the one to trust. */
  os_version: string | null;
  browser: "Safari" | "Chrome" | "Edge" | "Firefox" | "Samsung" | "Other";
  /** Null in an app on an iPhone's Home Screen, which leaves it out. */
  browser_version: string | null;
}

/** "17_5_1" and "17.5.1" both become "17.5". */
function version(ua: string, pattern: RegExp): string | null {
  const m = pattern.exec(ua);
  return m ? [m[1], m[2]].filter(Boolean).join(".") : null;
}

export function describeDevice(ua = navigator.userAgent, touchPoints = navigator.maxTouchPoints): Device {
  const ios = isIOS(ua, touchPoints);
  let os: Device["os"] = "Other";
  let os_version: string | null = null;
  if (ios) [os, os_version] = ["iOS", version(ua, /OS (\d{1,3})_(\d{1,3})/)];
  else if (/Android/.test(ua)) [os, os_version] = ["Android", version(ua, /Android (\d{1,3})(?:\.(\d{1,3}))?/)];
  else if (/Windows/.test(ua)) os = "Windows";
  else if (/Macintosh/.test(ua)) os = "macOS";
  else if (/Linux|CrOS/.test(ua)) os = "Linux";

  // Most specific first: nearly all of them also say Chrome or Safari.
  const names: [Device["browser"], RegExp][] = [
    ["Edge", /Edg(?:A|iOS)?\/(\d{1,3})(?:\.(\d{1,3}))?/],
    ["Samsung", /SamsungBrowser\/(\d{1,3})(?:\.(\d{1,3}))?/],
    ["Firefox", /(?:Firefox|FxiOS)\/(\d{1,3})(?:\.(\d{1,3}))?/],
    ["Chrome", /(?:Chrome|CriOS)\/(\d{1,3})(?:\.(\d{1,3}))?/],
    ["Safari", /Version\/(\d{1,3})(?:\.(\d{1,3}))?.*Safari/],
  ];
  for (const [browser, pattern] of names) {
    const browser_version = version(ua, pattern);
    if (browser_version) return { os, os_version, browser, browser_version };
  }
  return { os, os_version, browser: ios ? "Safari" : "Other", browser_version: null };
}
