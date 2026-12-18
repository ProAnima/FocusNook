import type { Palette } from "./commands";
import { isLiveTheme, type ResolvedTheme } from "./theme-context";

/** The product id the brand stylesheet keys the accent and the motion tempo on. */
export const BRAND_PRODUCT = "focusnook";

/** The palette proanima.css draws without a `data-palette` attribute. */
export const DEFAULT_PALETTE: Palette = "proanima";

/**
 * Puts the brand attributes on the root element. The brand knows two modes:
 * `data-theme="light|dark"`, and a palette for their surfaces in
 * `data-palette` (none for the default). A live theme is a dark theme of
 * FocusNook's own (recorded in the brand as a local theme), so it sets
 * `data-theme="dark"`, names itself in `data-live-theme` and drops the
 * palette: `theme.css` paints its surfaces and accent, and the palette rules
 * are more specific than the live-theme rules. Returns a cleanup that removes
 * the live-theme and palette attributes.
 */
export function applyThemeAttributes(
  root: HTMLElement,
  theme: ResolvedTheme,
  palette: Palette = DEFAULT_PALETTE,
): () => void {
  root.setAttribute("data-product", BRAND_PRODUCT);
  const live = isLiveTheme(theme);
  root.setAttribute("data-theme", live ? "dark" : theme);
  if (live) root.setAttribute("data-live-theme", theme);
  else root.removeAttribute("data-live-theme");
  if (!live && palette !== DEFAULT_PALETTE) root.setAttribute("data-palette", palette);
  else root.removeAttribute("data-palette");
  syncThemeColor(root);
  return () => {
    root.removeAttribute("data-live-theme");
    root.removeAttribute("data-palette");
  };
}

/**
 * Brand rule sys-edge-bars: the browser and phone chrome take the canvas of
 * the current theme through `<meta name="theme-color">`.
 */
export function syncThemeColor(root: HTMLElement): void {
  const canvas = getComputedStyle(root).getPropertyValue("--pa-canvas").trim();
  if (!canvas) return;
  const doc = root.ownerDocument;
  let meta = doc.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) {
    meta = doc.createElement("meta");
    meta.name = "theme-color";
    doc.head.appendChild(meta);
  }
  meta.content = canvas;
}
