export interface LiveBackgroundMotion {
  hidden: boolean;
  reduced: boolean;
  running: boolean;
}

/** Subscribe only for live themes; static themes need no listeners or timers. */
export function observeLiveBackgroundMotion(onChange: (motion: LiveBackgroundMotion) => void) {
  const media = window.matchMedia("(prefers-reduced-motion: reduce)");
  let previous: LiveBackgroundMotion | undefined;
  const update = () => {
    const hidden = document.hidden;
    const reduced = media.matches;
    if (previous?.hidden === hidden && previous.reduced === reduced) return;
    previous = { hidden, reduced, running: !hidden && !reduced };
    onChange(previous);
  };
  document.addEventListener("visibilitychange", update);
  media.addEventListener("change", update);
  update();
  return () => {
    document.removeEventListener("visibilitychange", update);
    media.removeEventListener("change", update);
  };
}
