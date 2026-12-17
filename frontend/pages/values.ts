// Numbers the articles quote ({{freshnessHalfLife}}, {{restDefault}}, ...), taken from the app's own
// code so an article can't drift from what the app does. The plugin (plugin.ts) loads the modules
// through Vite; the tests pass them in directly.
import type * as Prices from "../src/lib/prices.ts";
import type * as Rest from "../src/lib/rest.ts";
import type * as Summary from "../src/lib/summary.ts";
import { PagesError, type Values } from "./render.ts";

type PriceValues = Pick<typeof Prices, "PRICES" | "FREE_CUSTOM_EXERCISES" | "money">;

/** Prices and the Free limit, as the Terms and Refunds quote them. */
export function planValues(prices: PriceValues): Values {
  return {
    proMonthlyPrice: prices.money(prices.PRICES.month.amount),
    proYearlyPrice: prices.money(prices.PRICES.year.amount),
    freeCustomExercises: String(prices.FREE_CUSTOM_EXERCISES),
  };
}

/**
 * Facts the Privacy Policy and Terms state about the server, read from its source (paths from the
 * repo root), so a change there can't leave a page saying something else. A pattern that no
 * longer matches stops the build: fix the pattern here, and check the page still tells the truth.
 * The Free limit must be the same in the app and the API.
 */
export function serverValues(read: (file: string) => string, freeCustomExercises: string): Values {
  const grab = (file: string, pattern: RegExp, what: string) => {
    const found = pattern.exec(read(file))?.[1];
    if (!found) throw new PagesError(`Couldn't find ${what} in ${file}; update pages/values.ts`);
    return found;
  };
  const apiLimit = grab("backend/app/plans.py", /^FREE_CUSTOM_EXERCISES = (\d+)/m, "FREE_CUSTOM_EXERCISES");
  if (apiLimit !== freeCustomExercises) {
    throw new PagesError(
      `Free custom exercises: ${freeCustomExercises} in src/lib/prices.ts but ${apiLimit} in backend/app/plans.py`,
    );
  }
  return {
    signinCodeMinutes: grab("backend/app/auth.py", /^CODE_MINUTES = (\d+)/m, "CODE_MINUTES"),
    // Sign-in code records (hashed code, time, requesting IP) are cleared once a day old.
    signinRecordDays: grab("backend/app/auth.py", /delete\(c\)\.where\(c\.created_at < now - timedelta\(days=(\d+)\)\)/, "the sign-in record cleanup"),
    tokenDays: grab("backend/app/config.py", /token_days: int = (\d+)/, "token_days"),
    logRetentionDays: grab("infra/api.yaml", /RetentionInDays: (\d+)/, "the log retention"),
  };
}

type SummaryValues = Pick<typeof Summary, "freshness" | "ACUTE_DAYS" | "ACUTE_LAMBDA" | "FRESHNESS_HALF_LIFE" | "CHRONIC_DAYS" | "CHRONIC_LAMBDA" | "TREND_CUTOFFS" | "SECONDARY_WEIGHT" | "FULL_BODY_WEIGHT">;
type RestValues = Pick<
  typeof Rest,
  "DEFAULT_REST" | "EXTRA_REST" | "MAX_REST" | "MIN_REST" | "REST_PRESETS" | "formatClock"
>;

export function codeValues(summary: SummaryValues, rest: RestValues): Values {
  const round = (n: number) => String(Math.round(n * 100) / 100);
  return {
    acuteDays: String(summary.ACUTE_DAYS),
    acuteLambda: round(summary.ACUTE_LAMBDA),
    chronicDays: String(summary.CHRONIC_DAYS),
    chronicLambda: round(summary.CHRONIC_LAMBDA),
    trendWellBelow: round(summary.TREND_CUTOFFS.wellBelow),
    trendBelow: round(summary.TREND_CUTOFFS.below),
    trendAbove: round(summary.TREND_CUTOFFS.above),
    trendWellAbove: round(summary.TREND_CUTOFFS.wellAbove),
    freshnessDecay: round(1 - summary.ACUTE_LAMBDA),
    secondaryWeight: round(summary.SECONDARY_WEIGHT),
    fullBodyWeight: round(summary.FULL_BODY_WEIGHT),
    freshnessHalfLife: String(Math.round(summary.FRESHNESS_HALF_LIFE * 10) / 10),
    // freshness0 ... freshness6: what a set counts for, 0 to 6 days before; freshnessBar0 ...
    // freshnessBar6: the same as a percentage, for the decay chart's bar heights.
    ...Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [`freshness${d}`, round(summary.freshness(d))])),
    ...Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [`freshnessBar${d}`, String(Math.round(summary.freshness(d) * 100))])),
    restDefault: rest.formatClock(rest.DEFAULT_REST),
    restMin: `${rest.MIN_REST} seconds`,
    restMax: `${rest.MAX_REST / 60} minutes`,
    restExtra: String(rest.EXTRA_REST),
    restPresets: rest.REST_PRESETS.map((p) => `${rest.formatClock(p.seconds)} ${p.hint.toLowerCase()}`).join(", "),
  };
}
