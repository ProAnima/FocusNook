import { invoke } from "@tauri-apps/api/core";
import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { load, type Store } from "@tauri-apps/plugin-store";
import type { Locale, NoteFolderSort, Palette, ThemeMode } from "./types";

/**
 * The app preferences kept in settings.json. "Сбросить настройки" removes
 * them; tasks, notes, reminders and the account live elsewhere and stay.
 */
export const PREFERENCE_KEYS = ["theme", "palette", "locale", "microphoneDeviceId", "noteFolderSort"] as const;

/**
 * The language picked in the Windows installer (`inst-handoff`); `writtenAt`
 * (Unix seconds) tells one choice from the next.
 */
export type SetupChoice = { locale: Locale; writtenAt: number };

/**
 * The `writtenAt` of the last installer choice applied. Not a preference: a
 * reset keeps it, so the same choice is not applied again.
 */
const SETUP_HANDOFF_KEY = "setupHandoff";

/**
 * Whether the first-run tour was finished or skipped (brand rule
 * set-first-run). Not a preference: a reset keeps it.
 */
const TOUR_DONE_KEY = "tour.firstRunDone";

let storePromise: Promise<Store> | null = null;

function settingsStore() {
  if (!storePromise) {
    storePromise = load("settings.json", { autoSave: true, defaults: {} });
  }
  return storePromise;
}

export const settingsCommands = {
  async getTheme(): Promise<ThemeMode | null> {
    const store = await settingsStore();
    const value = await store.get<ThemeMode>("theme");
    return value ?? null;
  },
  async setTheme(theme: ThemeMode) {
    const store = await settingsStore();
    await store.set("theme", theme);
  },
  async getPalette(): Promise<Palette | null> {
    const store = await settingsStore();
    const value = await store.get<string>("palette");
    return value === "proanima" || value === "graphite" ? value : null;
  },
  async setPalette(palette: Palette) {
    const store = await settingsStore();
    await store.set("palette", palette);
  },
  async getAutostart(): Promise<boolean> {
    return isEnabled();
  },
  async setAutostart(value: boolean) {
    if (value) {
      await enable();
    } else {
      await disable();
    }
  },
  async getLocale(): Promise<Locale | null> {
    const store = await settingsStore();
    const value = await store.get<Locale>("locale");
    return value ?? null;
  },
  async setLocale(locale: Locale) {
    const store = await settingsStore();
    await store.set("locale", locale);
  },
  readSetupChoice(): Promise<SetupChoice | null> {
    return invoke<SetupChoice | null>("read_setup_choice");
  },
  async getSetupHandoff(): Promise<number | null> {
    const store = await settingsStore();
    const value = await store.get<number>(SETUP_HANDOFF_KEY);
    return typeof value === "number" ? value : null;
  },
  async setSetupHandoff(writtenAt: number) {
    const store = await settingsStore();
    await store.set(SETUP_HANDOFF_KEY, writtenAt);
  },
  async getTourDone(): Promise<boolean> {
    const store = await settingsStore();
    return (await store.get<boolean>(TOUR_DONE_KEY)) === true;
  },
  async setTourDone(done: boolean) {
    const store = await settingsStore();
    await store.set(TOUR_DONE_KEY, done);
  },
  async getMicrophoneDeviceId(): Promise<string | null> {
    const store = await settingsStore();
    const value = await store.get<string>("microphoneDeviceId");
    return value ?? null;
  },
  async setMicrophoneDeviceId(deviceId: string | null) {
    const store = await settingsStore();
    await store.set("microphoneDeviceId", deviceId);
  },
  async getNoteFolderSort(): Promise<NoteFolderSort> {
    const store = await settingsStore();
    const value = await store.get<NoteFolderSort>("noteFolderSort");
    return value === "name" ? "name" : "recent";
  },
  async setNoteFolderSort(value: NoteFolderSort) {
    const store = await settingsStore();
    await store.set("noteFolderSort", value);
  },
  /** Forgets every stored preference, so each one falls back to its default. */
  async resetPreferences() {
    const store = await settingsStore();
    for (const key of PREFERENCE_KEYS) await store.delete(key);
  },
};
