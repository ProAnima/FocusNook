import { useCallback } from "react";
import { brandText, type BrandKey } from "./brandStrings";
import { useLocale } from "./useLocale";

/** Shared studio strings (src/brand/l10n) in the current interface language. */
export function useBrandText() {
  const { locale } = useLocale();
  return useCallback(
    (key: BrandKey, params?: Record<string, string>) => brandText(locale, key, params),
    [locale],
  );
}
