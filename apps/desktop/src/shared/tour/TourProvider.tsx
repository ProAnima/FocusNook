import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { commands } from "../commands";
import { TourContext } from "./tour-context";

/**
 * The first-run tour (brand rule set-first-run): opens by itself once, until it
 * is done or skipped; "Показать тур" in the settings opens it again.
 */
export function TourProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    commands.settings
      .getTourDone()
      .then((done) => {
        if (!cancelled && !done) setOpen(true);
      })
      .catch(() => {
        // Without the settings store (browser preview) the tour does not open by itself.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const start = useCallback(() => setOpen(true), []);
  const finish = useCallback(() => {
    setOpen(false);
    void commands.settings.setTourDone(true).catch(() => {
      // Not remembered: the tour opens again next time, which is harmless.
    });
  }, []);

  const value = useMemo(() => ({ open, start, finish }), [open, start, finish]);
  return <TourContext.Provider value={value}>{children}</TourContext.Provider>;
}
