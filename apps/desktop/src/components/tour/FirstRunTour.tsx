import { useEffect, useRef, useState, type CSSProperties } from "react";
import { cardPlacement } from "../../shared/tour/tourSteps";
import { useBrandText } from "../../shared/useBrandText";
import { useLocale } from "../../shared/useLocale";
import { useTour } from "../../shared/useTour";
import { useTourHighlight, useVisibleTourSteps, type TourLayout } from "./useTourDom";

/** The first-run tour (brand rule set-first-run), shown while it is open. */
export function FirstRunTour() {
  const { open, finish } = useTour();
  return open ? <TourCard onFinish={finish} /> : null;
}

const GAP = 10;

/** Inside the window card, beside the part it describes. */
function cardStyle(placement: ReturnType<typeof cardPlacement>, { target, frame }: TourLayout): CSSProperties {
  const sides: CSSProperties = frame ? { left: frame.left + 8, right: window.innerWidth - frame.right + 8 } : {};
  if (!target || placement === "center") return sides;
  return placement === "below"
    ? { ...sides, top: target.bottom + GAP }
    : { ...sides, bottom: window.innerHeight - target.top + GAP };
}

/** Escape skips the tour, as "Пропустить" does. */
function useEscape(onEscape: () => void) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onEscape();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onEscape]);
}

function TourCard({ onFinish }: { onFinish: () => void }) {
  const { t } = useLocale();
  const b = useBrandText();
  const steps = useVisibleTourSteps();
  const [index, setIndex] = useState(0);
  const step = steps?.[index];
  const layout = useTourHighlight(step);
  const primary = useRef<HTMLButtonElement>(null);
  useEffect(() => primary.current?.focus(), [step]);
  useEscape(onFinish);
  if (!steps || !step) return null;

  const last = index === steps.length - 1;
  const placement = cardPlacement(layout.target, window.innerHeight);
  return (
    <section
      className={`pa-dialog tour-card tour-card--${placement}`}
      style={cardStyle(placement, layout)}
      role="dialog"
      aria-modal="false"
      aria-labelledby="tour-title"
      aria-describedby="tour-body"
    >
      <div className="tour-head">
        <span className="pa-help">{b("tour.step", { n: String(index + 1), total: String(steps.length) })}</span>
        <button className="pa-btn pa-btn--ghost tour-skip" type="button" onClick={onFinish}>{b("tour.skip")}</button>
      </div>
      <h3 id="tour-title">{t(step.title)}</h3>
      <p id="tour-body">{t(step.body)}</p>
      <div className="tour-foot">
        <div className="tour-dots" aria-hidden="true">
          {steps.map((item, i) => <span key={item.id} className={`pa-step${i <= index ? " pa-step--done" : ""}`} />)}
        </div>
        <div className="pa-dialog-actions">
          {index > 0 && (
            <button className="pa-btn pa-btn--secondary" type="button" onClick={() => setIndex(index - 1)}>{b("tour.back")}</button>
          )}
          <button ref={primary} className="pa-btn pa-btn--primary" type="button" onClick={() => (last ? onFinish() : setIndex(index + 1))}>
            {last ? b("tour.done") : b("tour.next")}
          </button>
        </div>
      </div>
    </section>
  );
}
