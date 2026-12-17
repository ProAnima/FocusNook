import { useEffect, useState } from "react";
import { Mic, RefreshCw } from "lucide-react";
import { commands, type Locale, type NoteFolderSort } from "../../shared/commands";
import { LOCALES, LOCALE_LABELS } from "../../shared/translations";
import { useLocale } from "../../shared/useLocale";
import { useMicrophoneSettings } from "../../shared/useMicrophoneSettings";
import type { ShortcutInfo } from "../../shared/useLayerToggle";
import { SelectGroup } from "./SelectGroup";

const LOCALE_OPTIONS = LOCALES.map((value) => ({ value: value as Locale, label: LOCALE_LABELS[value] }));

export function LanguageSection() {
  const { locale, setLocale, t } = useLocale();
  return (
    <SelectGroup
      label={t("settings.language")}
      options={LOCALE_OPTIONS}
      selected={locale}
      selectedLabel={LOCALE_LABELS[locale]}
      onSelect={setLocale}
    />
  );
}

export function AutostartSection() {
  const [autostart, setAutostart] = useState(false);
  const { t } = useLocale();

  useEffect(() => {
    commands.settings
      .getAutostart()
      .then(setAutostart)
      .catch(() => {
        // Вне Tauri автостарт недоступен — оставляем выключенным.
      });
  }, []);

  async function toggle() {
    const next = !autostart;
    setAutostart(next);
    try {
      await commands.settings.setAutostart(next);
    } catch {
      setAutostart(!next);
    }
  }

  return (
    <label className="pa-row settings-toggle-row">
      <span className="pa-row-text">
        <b>{t("settings.autostart")}</b>
        <span>{t("settings.autostartLabel")}</span>
      </span>
      <input
        type="checkbox"
        className="pa-toggle"
        role="switch"
        checked={autostart}
        onChange={() => void toggle()}
        aria-label={t("settings.autostartLabel")}
      />
    </label>
  );
}

export function MicrophoneSection() {
  const { t } = useLocale();
  const mic = useMicrophoneSettings();
  const options = [
    { value: null as string | null, label: t("settings.microphoneDefault") },
    ...mic.devices.map((device) => ({ value: device.deviceId as string | null, label: device.label })),
  ];
  const selectedLabel = options.find((option) => option.value === mic.selectedDeviceId)?.label ?? t("settings.microphoneDefault");

  return (
    <SelectGroup
      label={t("settings.microphone")}
      options={options}
      selected={mic.selectedDeviceId}
      selectedLabel={selectedLabel}
      onSelect={(deviceId) => void mic.setSelectedDeviceId(deviceId)}
      leadingIcon={<Mic size={14} />}
      trailing={
        <button
          className="icon-button"
          type="button"
          onClick={() => void mic.refresh()}
          title={t("settings.microphoneRefresh")}
          aria-label={t("settings.microphoneRefresh")}
        >
          <RefreshCw size={14} />
        </button>
      }
    >
      <MicrophoneControls mic={mic} />
    </SelectGroup>
  );
}

function MicrophoneControls({ mic }: { mic: ReturnType<typeof useMicrophoneSettings> }) {
  const { t } = useLocale();
  return (
    <div className="microphone-controls">
      {mic.permissionNeeded && (
        <button className="pa-btn pa-btn--secondary" type="button" onClick={() => void mic.requestPermission()} disabled={mic.loading}>
          {t("settings.microphonePermission")}
        </button>
      )}
      <div className={`microphone-test ${mic.testing ? "is-active" : ""}`}>
        <button className="pa-btn pa-btn--secondary" type="button" onClick={() => void mic.toggleMicrophoneTest()}>
          {mic.testing ? t("settings.microphoneTestStop") : t("settings.microphoneTestStart")}
        </button>
        <div className="microphone-meter" aria-label={t("settings.microphoneLevel")}>
          <span style={{ transform: `scaleX(${Math.max(0.03, mic.testLevel)})` }} />
        </div>
      </div>
      {mic.testFailed && <p className="pa-help pa-help--err">{t("settings.microphoneTestFailed")}</p>}
    </div>
  );
}

export function NoteFoldersSection() {
  const { t } = useLocale();
  const [sort, setSort] = useState<NoteFolderSort>("recent");

  useEffect(() => {
    commands.settings.getNoteFolderSort().then(setSort).catch(() => setSort("recent"));
  }, []);

  async function select(nextSort: NoteFolderSort) {
    setSort(nextSort);
    await commands.settings.setNoteFolderSort(nextSort).catch(() => setSort(sort));
  }

  const choices: [NoteFolderSort, string][] = [
    ["recent", t("settings.noteFolderSortRecent")],
    ["name", t("settings.noteFolderSortName")],
  ];

  return (
    <div className="pa-row">
      <div className="pa-row-text"><b>{t("settings.noteFolders")}</b></div>
      <div className="pa-seg settings-seg" role="group" aria-label={t("settings.noteFolderSort")}>
        {choices.map(([value, label]) => (
          <button key={value} type="button" aria-pressed={sort === value} onClick={() => void select(value)}>
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function DiagnosticsSection() {
  const { t } = useLocale();
  const [savedPath, setSavedPath] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  async function handleExport() {
    setFailed(false);
    setSavedPath(null);
    try {
      setSavedPath(await commands.diagnostics.export());
    } catch {
      setFailed(true);
    }
  }

  return (
    <div className="pa-row settings-row-wrap">
      <div className="pa-row-text">
        <b>{t("settings.diagnostics")}</b>
        {savedPath && <span className="settings-path">{t("settings.diagnosticsSaved")}: {savedPath}</span>}
        {failed && <span className="pa-help pa-help--err" role="alert">{t("settings.diagnosticsError")}</span>}
      </div>
      <button className="pa-btn pa-btn--secondary" type="button" onClick={() => void handleExport()}>
        {t("settings.exportDiagnostics")}
      </button>
    </div>
  );
}

function KeysRow({ label, hint, keys }: { label: string; hint?: string; keys: readonly string[] }) {
  return (
    <div className="pa-row settings-row-wrap">
      <div className="pa-row-text">
        <b>{label}</b>
        {hint && <span>{hint}</span>}
      </div>
      <span className="settings-keys" aria-label={keys.join(" + ")}>
        {keys.map((key) => <kbd key={key} className="pa-kbd">{key}</kbd>)}
      </span>
    </div>
  );
}

/** The global "show on top" shortcut, and Ctrl+, for the settings (brand rule set-shortcut). */
export function ShortcutSection({ info }: { info: ShortcutInfo | null }) {
  const { t } = useLocale();
  const keys = info?.shortcut.split("+").map((key) => key.trim().toUpperCase());
  return (
    <>
      {info && keys && (
        <KeysRow label={t("settings.shortcutLabel")} hint={info.isFallback ? t("settings.shortcutFallback") : undefined} keys={keys} />
      )}
      <KeysRow label={t("settings.shortcutOpenSettings")} keys={["CTRL", ","]} />
    </>
  );
}
