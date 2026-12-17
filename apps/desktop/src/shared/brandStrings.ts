import type { Locale } from "./commands";
import de from "../brand/l10n/proanima-common.de.json";
import en from "../brand/l10n/proanima-common.en.json";
import es from "../brand/l10n/proanima-common.es.json";
import fr from "../brand/l10n/proanima-common.fr.json";
import hi from "../brand/l10n/proanima-common.hi.json";
import ja from "../brand/l10n/proanima-common.ja.json";
import ko from "../brand/l10n/proanima-common.ko.json";
import pt from "../brand/l10n/proanima-common.pt-BR.json";
import ru from "../brand/l10n/proanima-common.ru.json";
import zh from "../brand/l10n/proanima-common.zh-Hans.json";

/**
 * Shared studio strings (brand rule l10n-common): settings sections, About,
 * dialogs. They come translated from the brand and are not rewritten here.
 * The app's own codes map to the brand's BCP 47 files (pt -> pt-BR,
 * zh -> zh-Hans).
 */
export type BrandKey = keyof typeof en;

const BRAND_STRINGS: Record<Locale, Partial<Record<BrandKey, string>>> = {
  ru, en, es, de, fr, pt, zh, ja, ko, hi,
};

/** A brand string in the given language; English when the brand has none (l10n-fallback). */
export function brandText(locale: Locale, key: BrandKey, params: Record<string, string> = {}): string {
  const template = BRAND_STRINGS[locale][key] ?? en[key];
  return Object.entries(params).reduce((text, [name, value]) => text.split(`{${name}}`).join(value), template);
}

/** Names the brand keeps untranslated (l10n-names, about-copyright). */
export const BRAND_NAMES = {
  product: "FocusNook",
  endorsement: "by ProAnima",
  copyright: (year: number) => `© ${year} ProAnima Studio`,
} as const;

const SITE_LANGUAGES: readonly Locale[] = ["en", "ru", "es", "zh"];

/** The product page on the studio site, in the interface language when the site has it. */
export function productSiteUrl(locale: Locale): string {
  const lang = SITE_LANGUAGES.includes(locale) ? locale : "en";
  return `https://proanima.net/${lang}/products/focusnook/`;
}
