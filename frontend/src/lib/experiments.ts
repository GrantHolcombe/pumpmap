// UI experiments for beta testers (Settings > Beta). Each has a default that everyone else always
// gets. A beta tester's choices are saved on their account (app_user.experiments), so they follow
// them across devices. Retiring an experiment: make the winner the default, delete the other
// variants' code, and remove it here.
import { computed } from "vue";
import { session } from "./session";

export interface Experiment {
  id: string;
  label: string;
  description: string;
  variants: { id: string; label: string }[];
  default: string;
}

export const EXPERIMENTS = [
  {
    id: "after-log",
    label: "After logging",
    description: "What the form does once a set is logged, so it's obvious it saved.",
    variants: [
      { id: "clear-fill", label: "Clear, with “Fill from last”" },
      { id: "clear", label: "Clear" },
      { id: "keep-flash", label: "Keep values, big “Logged ✓”" },
      { id: "confirm-card", label: "Confirmation card" },
    ],
    default: "clear-fill",
  },
  {
    id: "weight-pills",
    label: "Quick-pick weights",
    description: "One-tap weight buttons under the weight field.",
    variants: [
      { id: "scaled", label: "Scaled to the exercise" },
      { id: "fixed", label: "Fixed 25 · 50 · 75 · 100" },
      { id: "off", label: "Off" },
    ],
    default: "scaled",
  },
  {
    id: "pr-celebration",
    label: "New PR celebration",
    description: "How the full-screen “New PR!” with confetti goes away.",
    variants: [
      { id: "auto", label: "Clears itself after 3 seconds" },
      { id: "tap", label: "Stays until you tap “Nice!”" },
    ],
    default: "auto",
  },
  {
    id: "acute-window",
    label: "Acute load window",
    description: "Which days this week's body map covers. Past weeks always run Monday to Sunday.",
    variants: [
      { id: "week", label: "This week, Monday to today" },
      { id: "rolling", label: "The last 7 days" },
    ],
    default: "week",
  },
] as const satisfies readonly Experiment[];

export type ExperimentId = (typeof EXPERIMENTS)[number]["id"];
export type VariantOf<I extends ExperimentId> = Extract<(typeof EXPERIMENTS)[number], { id: I }>["variants"][number]["id"];

/** The variant to show: a beta tester's valid choice, otherwise the default. Pure, for tests. */
export function resolveVariant<I extends ExperimentId>(
  id: I,
  user: { beta?: boolean; experiments?: Record<string, string> } | null | undefined,
): VariantOf<I> {
  const experiment = EXPERIMENTS.find((e) => e.id === id)!;
  const chosen = user?.beta ? user.experiments?.[id] : undefined;
  const valid = experiment.variants.some((v) => v.id === chosen);
  return (valid ? chosen : experiment.default) as VariantOf<I>;
}

/** Reactive variant for a component: `const afterLog = useExperiment("after-log")`. */
export function useExperiment<I extends ExperimentId>(id: I) {
  return computed(() => resolveVariant(id, session.user));
}
