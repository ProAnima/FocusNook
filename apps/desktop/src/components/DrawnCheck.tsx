/**
 * Lucide `check`, drawn in with the brand "draw" note when it appears
 * (proanima-brand, "Ноты бренда": checkmarks draw, they don't pop in).
 * `still` shows it drawn already, for marks that were there on first render.
 */
export function DrawnCheck({ size, still = false }: { size: number; still?: boolean }) {
  return (
    <svg
      className={`drawn-check ${still ? "is-still" : ""}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={3}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M20 6 9 17l-5-5" pathLength={1} />
    </svg>
  );
}
