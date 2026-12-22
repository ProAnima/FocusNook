import { createContext } from "react";

export type TourState = {
  /** The first-run tour is on screen. */
  open: boolean;
  /** "Показать тур": opens it again, whether or not it was done. */
  start: () => void;
  /** Done or skipped: closes it and remembers that, so it does not open by itself again. */
  finish: () => void;
};

/** Outside a TourProvider (tests, the reminder window) there is no tour. */
export const TourContext = createContext<TourState>({ open: false, start: () => {}, finish: () => {} });
