import { useEffect, useState } from "react";
import { stepTarget, TOUR_STEPS, visibleSteps, type TourStep } from "../../shared/tour/tourSteps";

function find(target: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-tour="${target}"]`);
}

const present = (target: string) => find(target) !== null;

/** Frames to wait for the day view before the steps are read anyway (about half a second). */
const MAX_WAIT_FRAMES = 30;

/**
 * The steps whose part of the window is there. They are read once the day view
 * is shown: the shell switches to it when the tour opens (useTourOpens), and
 * that render can come after the tour's first frame, as from Settings.
 */
export function useVisibleTourSteps(): TourStep[] | null {
  const [steps, setSteps] = useState<TourStep[] | null>(null);
  useEffect(() => {
    let frames = 0;
    let frame = 0;
    const read = () => {
      frames += 1;
      if (!present("day") && frames < MAX_WAIT_FRAMES) frame = requestAnimationFrame(read);
      else setSteps(visibleSteps(TOUR_STEPS, present));
    };
    frame = requestAnimationFrame(read);
    return () => cancelAnimationFrame(frame);
  }, []);
  return steps;
}

export type TourLayout = {
  /** The part the step describes, or null for a card in the middle. */
  target: DOMRect | null;
  /** The window card: on the desktop the page is wider than it (room for the folder rail). */
  frame: DOMRect | null;
};

/** Rings the part of the window a step describes and tells where it and the window card are. */
export function useTourHighlight(step: TourStep | undefined): TourLayout {
  const [layout, setLayout] = useState<TourLayout>({ target: null, frame: null });
  useEffect(() => {
    const target = step ? stepTarget(step, present) : null;
    const element = target ? find(target) : null;
    element?.classList.add("tour-target");
    element?.scrollIntoView?.({ block: "nearest" });
    const update = () =>
      setLayout({
        target: element ? element.getBoundingClientRect() : null,
        frame: document.querySelector(".overlay-shell")?.getBoundingClientRect() ?? null,
      });
    // Measured on the next frame, after the scroll above has moved the part into view.
    const frame = requestAnimationFrame(update);
    window.addEventListener("resize", update);
    return () => {
      cancelAnimationFrame(frame);
      element?.classList.remove("tour-target");
      window.removeEventListener("resize", update);
    };
  }, [step]);
  return layout;
}
