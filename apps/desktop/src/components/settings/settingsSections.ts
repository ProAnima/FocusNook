/**
 * Settings sections in the studio order (brand rule set-order): General,
 * Appearance, the product's own sections (notes, agents), Keyboard shortcuts, Account,
 * Updates, Privacy, Advanced, About. A section with nothing to show is hidden.
 */
export const SETTINGS_SECTIONS = [
  "general",
  "appearance",
  "notes",
  "agents",
  "hotkeys",
  "account",
  "updates",
  "privacy",
  "advanced",
  "about",
] as const;

export type SettingsSectionKey = (typeof SETTINGS_SECTIONS)[number];

export interface SectionAvailability {
  isDesktop: boolean;
  /** The build has the local MCP server (`mcp` feature, Windows desktop only). */
  agents?: boolean;
}

/**
 * Keyboard shortcuts exist on the desktop only (Ctrl+, and the global
 * shortcut); Agents only in builds with the MCP server.
 */
export function visibleSections({ isDesktop, agents = false }: SectionAvailability): SettingsSectionKey[] {
  return SETTINGS_SECTIONS.filter((key) => {
    if (key === "hotkeys") return isDesktop;
    if (key === "agents") return isDesktop && agents;
    return true;
  });
}

export interface SettingsView {
  /** The list of sections is on screen. */
  showList: boolean;
  /** The open section, or null while only the list is shown. */
  page: SettingsSectionKey | null;
}

/**
 * Wide windows show the list and a section side by side (the first section
 * when none is picked). Narrow ones - the overlay card and the phone - show
 * the list first and a section on its own after a tap, with a way back.
 */
export function settingsView(
  selected: SettingsSectionKey | null,
  wide: boolean,
  visible: readonly SettingsSectionKey[],
): SettingsView {
  const picked = selected && visible.includes(selected) ? selected : null;
  if (wide) return { showList: true, page: picked ?? visible[0] ?? null };
  return picked ? { showList: false, page: picked } : { showList: true, page: null };
}
