import { isLiveTheme, type ResolvedTheme } from "./theme-context";

/** The product id the brand stylesheet keys the accent and the motion tempo on. */
export const BRAND_PRODUCT = "focusnook";

/**
 * Puts the brand attributes on the root element. The brand knows two modes:
 * `data-theme="light|dark"`. A live theme is a dark theme of FocusNook's own
 * (recorded in the brand as a local theme), so it sets `data-theme="dark"`
 * and names itself in `data-live-theme`; `theme.css` overrides surfaces and
 * accent for it. Returns a cleanup that removes the live-theme attribute.
 */
export function applyThemeAttributes(root: HTMLElement, theme: ResolvedTheme): () => void {
  root.setAttribute("data-product", BRAND_PRODUCT);
  if (isLiveTheme(theme)) {
    root.setAttribute("data-theme", "dark");
    root.setAttribute("data-live-theme", theme);
  } else {
    root.setAttribute("data-theme", theme);
    root.removeAttribute("data-live-theme");
  }
  return () => root.removeAttribute("data-live-theme");
}
