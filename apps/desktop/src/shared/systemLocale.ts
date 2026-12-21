import type { Locale } from "./commands";
import { LOCALES } from "./translations";

/**
 * The interface language "as in the system" (brand rule set-defaults): the
 * first system language FocusNook speaks, matched by its primary subtag
 * (`pt-BR` -> `pt`, `zh-Hans-CN` -> `zh`); English when none matches
 * (l10n-fallback).
 */
export function systemLocale(languages: readonly string[] = systemLanguages()): Locale {
  for (const tag of languages) {
    const primary = tag.split(/[-_]/)[0]?.toLowerCase();
    const match = LOCALES.find((locale) => locale === primary);
    if (match) return match;
  }
  return "en";
}

function systemLanguages(): readonly string[] {
  if (typeof navigator === "undefined") return [];
  if (navigator.languages?.length) return navigator.languages;
  return navigator.language ? [navigator.language] : [];
}
