import { describe, expect, it } from "vitest";
import type { Locale } from "./commands";
import { LOCALES, translate, type TranslationKey } from "./translations";
import { de } from "./translations/de";
import { en } from "./translations/en";
import { es } from "./translations/es";
import { fr } from "./translations/fr";
import { hi } from "./translations/hi";
import { ja } from "./translations/ja";
import { ko } from "./translations/ko";
import { pt } from "./translations/pt";
import { ru } from "./translations/ru";
import { zh } from "./translations/zh";

const ACCOUNT_KEYS: TranslationKey[] = [
  "account.welcome",
  "account.setupHint",
  "account.choose",
  "account.passwordHint",
  "account.confirmPassword",
  "account.add",
  "account.logout",
  "account.error",
  "account.syncHint",
  "account.syncConsent",
  "account.syncAdvanced",
  "settings.accountSyncTitle",
  "settings.accountSyncHint",
];

const THEME_COPY_KEYS: TranslationKey[] = [
  "settings.section.notes",
  "settings.section.account",
  "settings.allSections",
  "about.copied",
  "privacy.statistics",
  "privacy.updates",
  "settings.liveThemes",
  "settings.themeAuroraDesc",
  "settings.themeSunsetDesc",
  "settings.themeOceanDesc",
  "settings.themeForestDesc",
  "settings.themeGlacierDesc",
  "settings.themeNebulaDesc",
  "settings.themeEmberDesc",
  "settings.themePrismDesc",
  // Filled in for de, es, fr, pt, zh, ja, ko and hi in December 2026.
  "day.markDone",
  "notes.add",
  "reminders.countdownMinutes",
  "reminders.countdownHoursOnly",
  "reminders.countdownHours",
  "settings.microphoneTestStart",
  "settings.syncServerPrivacyConsent",
  "settings.syncSecureNote",
];

const DICTIONARIES: Record<Locale, Record<string, string>> = { ru, en, es, de, fr, pt, zh, ja, ko, hi };

const placeholders = (value: string) => [...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("locale completeness", () => {
  // Every locale is a full `Dictionary` (tsc enforces it); this keeps the
  // guarantee at runtime too, so a cast or a spread of English cannot hide a gap.
  it.each(LOCALES)("%s has exactly the keys of en", (locale) => {
    expect(Object.keys(DICTIONARIES[locale]).sort()).toEqual(Object.keys(en).sort());
  });

  it.each(LOCALES)("%s keeps every placeholder and the typographic ellipsis", (locale) => {
    for (const [key, value] of Object.entries(DICTIONARIES[locale])) {
      expect(value.trim(), `${locale}:${key}`).not.toBe("");
      expect(placeholders(value), `${locale}:${key}`).toEqual(placeholders(en[key as keyof typeof en]));
      expect(value, `${locale}:${key}`).not.toContain("...");
    }
  });

  it.each(LOCALES)("%s binds countdown units to their numbers", (locale) => {
    const keys = ["reminders.countdownMinutes", "reminders.countdownHoursOnly", "reminders.countdownHours"] as const;
    for (const key of keys) {
      expect(DICTIONARIES[locale][key], `${locale}:${key}`).not.toMatch(/\}\u0020/);
    }
  });
});

describe("account localization", () => {
  it("has native account copy for every advertised non-English locale", () => {
    const localized = LOCALES.filter((locale): locale is Exclude<Locale, "en"> => locale !== "en");
    for (const locale of localized) {
      for (const key of ACCOUNT_KEYS) {
        expect(translate(locale, key), `${locale}:${key}`).not.toBe(translate("en", key));
      }
    }
  });

  it("has native theme descriptions for every advertised non-English locale", () => {
    const localized = LOCALES.filter((locale): locale is Exclude<Locale, "en"> => locale !== "en");
    for (const locale of localized) {
      for (const key of THEME_COPY_KEYS) {
        expect(translate(locale, key), `${locale}:${key}`).not.toBe(translate("en", key));
      }
    }
  });
});
