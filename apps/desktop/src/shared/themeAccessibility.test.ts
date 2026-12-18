import { describe, expect, it } from "vitest";
// @ts-expect-error Vitest runs in Node; the frontend intentionally does not ship Node typings.
import { readFileSync } from "node:fs";
import { LIVE_THEME_MODES } from "./themeCatalog";

const brandCss = readFileSync("src/brand/proanima.css", "utf8");
const paletteCss = readFileSync("src/brand/proanima-palettes.css", "utf8");
const liveCss = readFileSync("src/theme.css", "utf8");

function luminance(hex: string) {
  const channels = [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16) / 255);
  const linear = channels.map((value) => value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrast(first: string, second: string) {
  const values = [luminance(first), luminance(second)];
  return (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05);
}

function block(css: string, selector: string) {
  const selectorStart = css.indexOf(`${selector} {`);
  const blockStart = css.indexOf("{", selectorStart);
  const blockEnd = css.indexOf("}", blockStart);
  if (selectorStart < 0 || blockEnd < 0) throw new Error(`missing CSS block for ${selector}`);
  return css.slice(blockStart + 1, blockEnd);
}

function color(source: string, token: string) {
  const match = source.match(new RegExp(`--${token}:\\s*(#[0-9a-f]{6})`, "i"));
  if (!match) throw new Error(`missing color token ${token}`);
  return match[1];
}

const accents = block(brandCss, '[data-product="focusnook"]');
const MODES = {
  dark: { tokens: block(brandCss, ":root"), accent: color(accents, "pa-accent-dark") },
  light: { tokens: block(brandCss, ':root[data-theme="light"]'), accent: color(accents, "pa-accent-light") },
  // Graphite keeps the product accent (brand: accent "product").
  "graphite dark": {
    tokens: block(paletteCss, ':root[data-palette="graphite"]:not([data-theme="light"])'),
    accent: color(accents, "pa-accent-dark"),
  },
  "graphite light": {
    tokens: block(paletteCss, ':root[data-palette="graphite"][data-theme="light"]'),
    accent: color(accents, "pa-accent-light"),
  },
};

describe("brand theme accessibility", () => {
  for (const [mode, { tokens, accent }] of Object.entries(MODES)) {
    it(`${mode}: text and the FocusNook accent read on the overlay card`, () => {
      const card = color(tokens, "pa-surface-2");
      expect(contrast(card, color(tokens, "pa-ink"))).toBeGreaterThanOrEqual(7);
      expect(contrast(card, color(tokens, "pa-muted"))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(card, accent)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(accent, color(tokens, "pa-on-accent"))).toBeGreaterThanOrEqual(4.5);
    });
  }

  for (const mode of LIVE_THEME_MODES) {
    it(`${mode}: live theme defines a readable canvas, text and accent`, () => {
      const tokens = block(liveCss, `:root[data-live-theme="${mode}"]`);
      const canvas = color(tokens, "pa-canvas");
      expect(contrast(canvas, color(tokens, "pa-ink"))).toBeGreaterThanOrEqual(7);
      expect(contrast(canvas, color(tokens, "pa-muted"))).toBeGreaterThanOrEqual(4.5);
      // Buttons put the canvas colour on the accent (--pa-on-accent: var(--pa-canvas)).
      expect(contrast(color(tokens, "pa-accent"), canvas)).toBeGreaterThanOrEqual(4.5);
    });
  }
});
