// UI experiments for beta testers (Settings > Beta). Each has a default that everyone else always
// gets. A beta tester's choices are saved on their account (app_user.experiments), so they follow
// them across devices. Retiring an experiment: make the winner the only behavior, delete the other
// variants' code, and remove it here. Choices for experiments no longer listed are ignored, and
// dropped the next time the tester saves a choice.
//
// The first three were decided 2026-12-15 (confirmation card after logging, quick-pick weights
// scaled to the exercise, PR celebration clears itself). Running: how the plate calculator shows
// and what warm-up suggestions do (Grant, 2026-12-15), and how long Your exercises is before "Show
// all" (2026-12-22). With none, Settings hides Beta. To start one, add it here and read it with
// `useExperiment("its-id")`.
import { computed } from "vue";
import { session } from "./session";

export interface Experiment {
  id: string;
  label: string;
  description: string;
  variants: { id: string; label: string }[];
  default: string;
}

type Choices = { beta?: boolean; experiments?: Record<string, string> } | null | undefined;

export const EXPERIMENTS: readonly Experiment[] = [
  {
    id: "plates-display",
    label: "Plate calculator",
    description: "On barbell exercises: the plates per side always showing under the weight, or behind a Plates button.",
    variants: [
      { id: "line", label: "Under the weight" },
      { id: "button", label: "Plates button" },
    ],
    default: "line",
  },
  {
    id: "warmup-sets",
    label: "Warm-up suggestions",
    description: "In the plate calculator: one tap adds the suggested warm-ups as sets, or they're listed as a guide only.",
    variants: [
      { id: "add", label: "One tap adds them" },
      { id: "show", label: "Guide only" },
    ],
    default: "add",
  },
  {
    id: "your-exercises-length",
    label: "Your exercises",
    description: "In the exercise list: how many of the exercises you've logged show, most used first, before a Show all button.",
    variants: [
      { id: "5", label: "5" },
      { id: "10", label: "10" },
      { id: "20", label: "20" },
      { id: "all", label: "All" },
    ],
    default: "all",
  },
];

/** The variant to show: a beta tester's valid choice, otherwise the default. Pure, for tests. */
export function resolveVariant(experiment: Experiment, user: Choices): string {
  const chosen = user?.beta ? user.experiments?.[experiment.id] : undefined;
  return experiment.variants.some((v) => v.id === chosen) ? chosen! : experiment.default;
}

/** A tester's choices with retired experiments dropped, so old values don't linger. */
export function currentChoices(experiments: Record<string, string> | undefined, list = EXPERIMENTS) {
  return Object.fromEntries(Object.entries(experiments ?? {}).filter(([id]) => list.some((e) => e.id === id)));
}

/** Reactive variant for a component: `const layout = useExperiment("home-layout")`. */
export function useExperiment(id: string) {
  const experiment = EXPERIMENTS.find((e) => e.id === id);
  if (!experiment) throw new Error(`Unknown experiment ${id}`);
  return computed(() => resolveVariant(experiment, session.user));
}
