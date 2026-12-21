import { commands, type Locale } from "./commands";
import type { SetupChoice } from "./commands/settings";
import { systemLocale } from "./systemLocale";
import { LOCALES } from "./translations";

/**
 * The installer's language when it has not been applied yet (brand rule
 * `inst-handoff`): each choice, known by its `writtenAt`, is applied once.
 */
export function freshSetupLocale(choice: SetupChoice | null, taken: number | null): Locale | null {
  if (!choice || choice.writtenAt === taken) return null;
  return LOCALES.find((locale) => locale === choice.locale) ?? null;
}

/**
 * The language the window starts in: a new choice from the Windows installer,
 * else the saved one, else the system language (brand rule `set-defaults`; not
 * saved, so it follows the system until the person picks one). The choice is
 * recorded as taken before it is saved as the language, so it never overrides
 * a later change in the settings.
 */
export async function startupLocale(system: () => Locale = systemLocale): Promise<Locale> {
  const settings = commands.settings;
  const saved = await settings.getLocale();
  const choice = await settings.readSetupChoice().catch(() => null);
  const fresh = choice && freshSetupLocale(choice, await settings.getSetupHandoff());
  if (!choice || !fresh) return saved ?? system();
  await settings.setSetupHandoff(choice.writtenAt);
  await settings.setLocale(fresh);
  return fresh;
}
