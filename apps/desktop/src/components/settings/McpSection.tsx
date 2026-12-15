import { useLocale } from "../../shared/useLocale";
import { useMcp } from "../../shared/useMcp";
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

/** Agents (MCP), ADR 0017: hidden in builds without the `mcp` feature. */
export function McpSection() {
  const { t } = useLocale();
  const { status, failed, setAllowed, undo } = useMcp();
  if (!status?.available) return null;

  return (
    <div className="settings-group mcp-section">
      <span className="settings-group-label">{t("settings.mcp")}</span>
      <p className="settings-hint">{t("settings.mcpHint")}</p>
      {SWITCHES.map(({ area, field, label }) => (
        <button
          key={area}
          className="toggle-row"
          role="switch"
          aria-checked={Boolean(status[field])}
          onClick={() => void setAllowed(area, !status[field])}
        >
          <span>{t(label)}</span>
          <span className={`toggle-switch ${status[field] ? "is-on" : ""}`} />
        </button>
      ))}
      {failed && <p className="settings-hint" role="alert">{t("settings.mcpFailed")}</p>}
      <McpConnectHint bridgePath={status.bridgePath} />
      <McpJournal entries={status.journal} onUndo={(seq) => void undo(seq)} />
    </div>
  );
}

function McpConnectHint({ bridgePath }: { bridgePath: string | null }) {
  const { t } = useLocale();
  if (!bridgePath) return <p className="settings-hint">{t("settings.mcpBridgeMissing")}</p>;
  return (
    <div className="mcp-connect">
      <span className="settings-hint">{t("settings.mcpConnectHint")}</span>
      <code className="mcp-command">{`claude mcp add focusnook -- "${bridgePath}"`}</code>
      <span className="settings-hint">{t("settings.mcpConnectOther")}</span>
    </div>
  );
}

function McpJournal({ entries, onUndo }: { entries: McpJournalEntry[]; onUndo: (seq: number) => void }) {
  const { t } = useLocale();
  return (
    <div className="mcp-journal">
      <span className="settings-group-label">{t("settings.mcpJournal")}</span>
      {entries.length === 0 && <p className="settings-hint">{t("settings.mcpJournalEmpty")}</p>}
      <ul>
        {entries.map((entry) => (
          <li key={entry.seq} className="mcp-journal-row">
            <span className="mcp-journal-text">
              <span className="mcp-journal-title">{entry.title ?? t("settings.mcpGone")}</span>
              <span className="mcp-journal-meta">
                {t(KIND_LABEL[entry.kind])} · {entry.client} · {new Date(entry.createdAtMillis).toLocaleString()}
              </span>
            </span>
            {entry.undone || entry.title === null ? (
              <span className="mcp-journal-meta">{entry.undone ? t("settings.mcpUndone") : ""}</span>
            ) : (
              <button className="preset-button" type="button" onClick={() => onUndo(entry.seq)}>
                {t("settings.mcpUndo")}
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
