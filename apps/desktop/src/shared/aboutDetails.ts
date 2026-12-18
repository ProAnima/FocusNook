import { BRAND_NAMES } from "./brandStrings";

/** The operating system in words, from the user agent: no versions, no device names. */
export function describePlatform(userAgent: string): string {
  if (/android/i.test(userAgent)) return "Android";
  if (/windows/i.test(userAgent)) return "Windows";
  if (/iphone|ipad/i.test(userAgent)) return "iOS";
  if (/mac os x|macintosh/i.test(userAgent)) return "macOS";
  if (/linux/i.test(userAgent)) return "Linux";
  return "unknown";
}

/**
 * What "Copy details" puts on the clipboard (brand rule about-details):
 * version, system and language, to paste into a message to the studio.
 * Nothing about the person or their data.
 */
export function aboutDetails({ version, platform, locale }: { version: string | null; platform: string; locale: string }): string {
  return [
    `${BRAND_NAMES.product} ${version ?? "unknown"}`,
    `System: ${platform}`,
    `Language: ${locale}`,
  ].join("\n");
}
