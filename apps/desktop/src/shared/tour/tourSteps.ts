import type { TranslationKey } from "../translations";

/**
 * One step of the first-run tour (brand rule set-first-run): a main part of
 * the window, found by its `data-tour` attribute. The first target on screen
 * is shown; a step with no targets is a closing card in the middle.
 */
export type TourStep = {
  id: string;
  targets: readonly string[];
  title: TranslationKey;
  body: TranslationKey;
};

export const TOUR_STEPS: readonly TourStep[] = [
  { id: "day", targets: ["day"], title: "tour.dayTitle", body: "tour.dayBody" },
  { id: "add", targets: ["add"], title: "tour.addTitle", body: "tour.addBody" },
  { id: "notes", targets: ["tab-notes"], title: "tour.notesTitle", body: "tour.notesBody" },
  { id: "reminders", targets: ["tab-reminders"], title: "tour.remindersTitle", body: "tour.remindersBody" },
  { id: "zen", targets: ["zen"], title: "tour.zenTitle", body: "tour.zenBody" },
  { id: "pin", targets: ["pin"], title: "tour.pinTitle", body: "tour.pinBody" },
  { id: "settings", targets: ["settings", "tab-settings"], title: "tour.settingsTitle", body: "tour.settingsBody" },
  // The brand puts the statistics question last; FocusNook collects none and says so.
  { id: "privacy", targets: [], title: "tour.privacyTitle", body: "tour.privacyBody" },
];

/** The steps whose part of the window is there (the phone has no pin or focus mode). */
export function visibleSteps(steps: readonly TourStep[], present: (target: string) => boolean): TourStep[] {
  return steps.filter((step) => step.targets.length === 0 || step.targets.some(present));
}

/** The part of the window a step points at, or null for a card in the middle. */
export function stepTarget(step: TourStep, present: (target: string) => boolean): string | null {
  return step.targets.find(present) ?? null;
}

export type CardPlacement = "center" | "below" | "above";

/** Where the card goes: away from the part it describes, so it never covers it. */
export function cardPlacement(target: { top: number; bottom: number } | null, viewportHeight: number): CardPlacement {
  if (!target) return "center";
  return (target.top + target.bottom) / 2 < viewportHeight / 2 ? "below" : "above";
}
