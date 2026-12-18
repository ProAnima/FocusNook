import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { useLocale } from "../../shared/useLocale";
import { useMcp } from "../../shared/useMcp";
import { INTL_LOCALE_TAG } from "../../shared/translations";
import type { McpArea, McpJournalEntry, McpStatus } from "../../shared/commands/mcp";
import type { TranslationKey } from "../../shared/translations/types";
import "./McpSection.css";

const SWITCHES: { area: McpArea; field: keyof McpStatus; label: TranslationKey }[] = [
  { area: "planItems", field: "allowPlanItems", label: "settings.mcpAllowPlanItems" },
  { area: "notes", field: "allowNotes", label: "settings.mcpAllowNotes" },
  { area: "reminders", field: "allowReminders", label: "settings.mcpAllowReminders" },
];

const KIND_LABEL: Record<McpJournalEntry["kind"], TranslationKey> = {
  plan_item: "settings.mcpKindTask",
  note: "settings.mcpKindNote",
  reminder: "settings.mcpKindReminder",
};

/** How long the "copied" mark stays on a copy button. */
const COPIED_MS = 1600;

/**
 * Settings → Agents (MCP), ADR 0017. Agents only read until a switch here is
 * on (brand sec-ai-mcp); everything they add is listed with an undo. Shown
 * only in builds with the `mcp` feature (settingsSections hides the section).
 */
export function McpSection() {
  const { t } = useLocale();
  const { status, failed, setAllowed, undo } = useMcp();
  if (!status?.available) return null;
  return (
    <>
      <section className="pa-section" aria-labelledby="mcp-write-title">
        <p className="pa-help mcp-intro">{t("settings.mcpHint")}</p>
        <h3 className="pa-section-title" id="mcp-write-title">{t("settings.mcpWrite")}</h3>
        <div className="pa-group">
          {SWITCHES.map(({ area, field, label }) => (
            <label key={area} className="pa-row settings-toggle-row">
              <span className="pa-row-text"><b>{t(label)}</b></span>
              <input type="checkbox" className="pa-toggle" role="switch" checked={Boolean(status[field])}
                onChange={() => void setAllowed(area, !status[field])} aria-label={t(label)} />
            </label>
          ))}
        </div>
        {failed && <p className="pa-help pa-help--err" role="alert">{t("settings.mcpFailed")}</p>}
      </section>
      <McpConnect bridgePath={status.bridgePath} />
      <McpJournal entries={status.journal} onUndo={(seq) => void undo(seq)} />
    </>
  );
}

function McpConnect({ bridgePath }: { bridgePath: string | null }) {
  const { t } = useLocale();
  return (
    <section className="pa-section" aria-labelledby="mcp-connect-title">
      <h3 className="pa-section-title" id="mcp-connect-title">{t("settings.mcpConnect")}</h3>
      <div className="pa-group">
        {bridgePath ? (
          <>
            <CommandRow title={t("settings.mcpConnectHint")} value={`claude mcp add focusnook -- "${bridgePath}"`} />
            <CommandRow title={t("settings.mcpConnectOther")} value={bridgePath} />
          </>
        ) : (
          <p className="pa-row"><span className="pa-row-text"><span>{t("settings.mcpBridgeMissing")}</span></span></p>
        )}
      </div>
    </section>
  );
}

function CommandRow({ title, value }: { title: string; value: string }) {
  return (
    <div className="pa-row mcp-command-row">
      <span className="pa-row-text">
        <b>{title}</b>
        <code className="mcp-command">{value}</code>
      </span>
      <CopyButton value={value} label={title} />
    </div>
  );
}

/** The brand copy button (pa-copy): the icon turns into a check and says so. */
function CopyButton({ value, label }: { value: string; label: string }) {
  const { t } = useLocale();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), COPIED_MS);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const copy = () => {
    navigator.clipboard.writeText(value).then(() => setCopied(true), () => setCopied(false));
  };
  return (
    <button type="button" className="pa-copy" onClick={copy} aria-label={`${t("settings.mcpCopy")}: ${label}`}
      data-copied={copied ? t("settings.mcpCopied") : undefined}>
      <Copy className="pa-copy-icon" aria-hidden="true" />
      <Check className="pa-copy-done" aria-hidden="true" />
      {copied && <span className="visually-hidden" role="status">{t("settings.mcpCopied")}</span>}
    </button>
  );
}

function McpJournal({ entries, onUndo }: { entries: McpJournalEntry[]; onUndo: (seq: number) => void }) {
  const { t } = useLocale();
  return (
    <section className="pa-section" aria-labelledby="mcp-journal-title">
      <h3 className="pa-section-title" id="mcp-journal-title">{t("settings.mcpJournal")}</h3>
      <div className="pa-group">
        {entries.length === 0 && (
          <p className="pa-row"><span className="pa-row-text"><span>{t("settings.mcpJournalEmpty")}</span></span></p>
        )}
        {entries.length > 0 && (
          <ul className="mcp-journal">
            {entries.map((entry) => <JournalRow key={entry.seq} entry={entry} onUndo={onUndo} />)}
          </ul>
        )}
      </div>
    </section>
  );
}

function JournalRow({ entry, onUndo }: { entry: McpJournalEntry; onUndo: (seq: number) => void }) {
  const { t, locale } = useLocale();
  const when = new Intl.DateTimeFormat(INTL_LOCALE_TAG[locale], { dateStyle: "medium", timeStyle: "short" })
    .format(new Date(entry.createdAtMillis));
  const title = entry.title ?? t("settings.mcpGone");
  return (
    <li className={`pa-row mcp-journal-row${entry.undone || entry.title === null ? " is-gone" : ""}`}>
      <span className="pa-row-text">
        <b>{title}</b>
        {/* The client name is what the agent said about itself: shown as text only. */}
        <span>{t(KIND_LABEL[entry.kind])} · {entry.client} · {when}</span>
      </span>
      {entry.undone && <span className="pa-help">{t("settings.mcpUndone")}</span>}
      {!entry.undone && entry.title !== null && (
        <button className="pa-btn pa-btn--secondary" type="button" onClick={() => onUndo(entry.seq)}
          aria-label={`${t("settings.mcpUndo")}: ${title}`}>
          {t("settings.mcpUndo")}
        </button>
      )}
    </li>
  );
}
