// Free vs Pro in the app. The API enforces what it stores (custom exercises, routines; see
// backend/app/plans.py) and answers 402 when Pro is needed. Charts are drawn here from the
// user's own logs, so the app gates those, and the body map's trends too. Day and week summaries and the body map are Free
// (Grant, 2026-12-10).
import { reactive } from "vue";
import { ApiError } from "./api";
import type { User } from "./session";

import { FREE_CUSTOM_EXERCISES, PRICES, money, price, type Interval } from "./prices";

export { PRICES, price, type Interval };

/** Yearly against twelve months of monthly, as a whole percent. */
export const YEARLY_SAVING = Math.round((1 - PRICES.year.amount / (PRICES.month.amount * 12)) * 100);

/** The terms right above Subscribe (California's automatic renewal law: clear and conspicuous,
 *  next to the button): that it renews, how often, at what price, no minimum, how to cancel. */
export function renewalNote(i: Interval): string {
  const every = i === "year" ? "every year" : "every month";
  return (
    `Renews automatically ${every} at ${money(PRICES[i].amount)} until you cancel. No minimum term. Cancel ` +
    `anytime in Settings > Manage subscription; you keep Pro until the end of the period you've ` +
    `paid for.`
  );
}

export const PRO_FEATURES = [
  "Est. 1RM and volume charts",
  "Muscle group trends: your last 7 days against your usual",
  "Routines: saved workouts you log in order and share by link",
  "Plate calculator and warm-up sets for barbell lifts",
  `Unlimited custom exercises (Free has ${FREE_CUSTOM_EXERCISES})`,
];

/** Pro features on? A session saved before plans existed has no `pro`: treat it as on, like the
 *  API does until billing is switched on, and App.vue's /api/me refresh corrects it. */
export const hasPro = (user: User | null | undefined) => user?.pro !== false;

/** Show the Plan section in Settings: billing is open to this account, or it has a plan. */
export const showsPlan = (user: User | null | undefined) =>
  !!user && (user.billing_enabled === true || user.plan_source != null);

const dateFmt = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });

/** Settings' plan summary: a title and a detail line. */
export function planSummary(user: User): { title: string; detail: string; warn?: boolean } {
  if (user.plan === "pro" && user.plan_source === "comp") {
    return { title: "Pro", detail: "Complimentary, no payment needed." };
  }
  if (user.plan === "pro") {
    const every = user.plan_interval === "year" ? "Yearly" : "Monthly";
    const date = user.plan_renews_at ? dateFmt.format(new Date(user.plan_renews_at)) : null;
    if (user.plan_status === "past_due") {
      return {
        title: "Pro",
        detail: "Your last payment didn't go through. Update your card in Manage subscription.",
        warn: true,
      };
    }
    if (user.plan_cancel_at_period_end) {
      return { title: "Pro", detail: date ? `Ends ${date}. It won't renew.` : "Won't renew." };
    }
    return { title: "Pro", detail: date ? `${every}, renews ${date}.` : every };
  }
  return { title: "Free", detail: "Logging and your history are free, always." };
}

/** True for the API's "this needs Pro" refusal. */
export const needsPro = (e: unknown) => e instanceof ApiError && e.status === 402;

// The one upgrade dialog (UpgradeDialog.vue, in App.vue). Any screen opens it with the name of
// the feature that was tapped.
export const upgrade = reactive<{ feature: string | null }>({ feature: null });
export function askPro(feature: string) {
  upgrade.feature = feature;
}
export function closeUpgrade() {
  upgrade.feature = null;
}
