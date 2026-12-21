import { useEffect, useState } from "react";
import { commands } from "./commands";
import { aboutDetails, describePlatform } from "./aboutDetails";
import { legalUrl, productSiteUrl } from "./brandStrings";
import { useLocale } from "./useLocale";

export type CopyState = "idle" | "copied" | "failed";

/** Data and actions of the About section: version, links (product, privacy, legal), "Copy details". */
export function useAbout() {
  const { locale } = useLocale();
  const [version, setVersion] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<CopyState>("idle");

  useEffect(() => {
    let cancelled = false;
    commands.app.version()
      .then((value) => { if (!cancelled) setVersion(value); })
      .catch(() => {
        // Outside Tauri (browser preview, tests) there is no version: the row says so.
      });
    return () => { cancelled = true; };
  }, []);

  async function copyDetails() {
    const text = aboutDetails({ version, platform: describePlatform(navigator.userAgent), locale });
    try {
      await navigator.clipboard.writeText(text);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  }

  return {
    version,
    year: new Date().getFullYear(),
    copyState,
    copyDetails,
    openSite: () => void commands.app.openUrl(productSiteUrl(locale)).catch(() => {}),
    openPrivacy: () => void commands.legal.openPrivacy().catch(() => {}),
    openLegal: () => void commands.app.openUrl(legalUrl(locale)).catch(() => {}),
  };
}
