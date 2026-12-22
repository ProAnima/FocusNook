import { useContext, useEffect, useRef } from "react";
import { TourContext } from "./tour/tour-context";

/** The first-run tour: whether it is open, "Показать тур" and done/skip. */
export function useTour() {
  return useContext(TourContext);
}

/**
 * Runs `onOpen` each time the tour opens, so the shell can show the parts the
 * tour points at (the day view, tabs, header) instead of settings or focus mode.
 */
export function useTourOpens(onOpen: () => void) {
  const { open } = useTour();
  const callback = useRef(onOpen);
  useEffect(() => {
    callback.current = onOpen;
  });
  useEffect(() => {
    if (open) callback.current();
  }, [open]);
}
