# ProAnima Brand in FocusNook

Copies of the studio brand, version **2.13.22** (`proanima-brand`, commit `06f21196`).
They are generated there; do not edit them here. To update, copy the same files
from a newer brand checkout and run the gates.

| Here | From the brand |
|---|---|
| `proanima.css` | `dist/css/proanima.css` — `--pa-*` tokens, light/dark, product accents and tempo |
| `proanima-palettes.css` | `dist/css/proanima-palettes.css` — the shared palettes; FocusNook offers `proanima` (default) and `graphite` |
| `proanima-components.css` | `dist/css/proanima-components.css` — `.pa-*` components |
| `l10n/proanima-common.<code>.json` | `dist/l10n/` — shared strings (settings sections, About, dialogs), the ten languages FocusNook ships |
| `fonts/*.woff2` | `fonts/*.ttf` converted to WOFF2 with fontTools (`TTFont(src).flavor = "woff2"`), licences `OFL-*.txt` |

How the app uses them:

- `<html data-product="focusnook">` picks the product accent (`#6EADFE` dark, `#316FBB` light) and the Daily tempo.
- `ThemeProvider` puts `data-theme="light|dark"` on `<html>`. A live theme sets `data-theme="dark"` and
  `data-live-theme="<id>"`; `src/theme.css` overrides the surfaces and accent for it (the eight live themes
  are FocusNook's own themes, recorded in the brand under `palettes.local.focusnook`).
- App styles use `var(--pa-*)` directly. `src/styles/tokens.css` keeps only the few derived values the brand
  has no name for (soft tints, control fills); each is a `color-mix` of brand tokens.
- The palette (Settings → Appearance) sets `data-palette="graphite"` next to `data-theme`; the default
  `proanima` sets no attribute. A live theme drops the palette attribute: the palette selectors are more
  specific than the live-theme rules and would override them.
- Not taken (yet): `proanima-motion.css` (brand notes), `pa-icons.js` (icons come from `lucide-react`,
  same Lucide set). The notes the app uses so far live in `src/styles/motion.css` on brand tokens:
  popovers rise in, checkmarks draw (`DrawnCheck`), long processes pulse the `pa-core` dot from
  `proanima-components.css`.
