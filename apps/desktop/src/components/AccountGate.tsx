import { useState, type FormEvent } from "react";
import { LockKeyhole, LogIn, Plus, UserRound } from "lucide-react";
import type { Profile } from "../shared/commands";
import { useLocale } from "../shared/useLocale";
import { ExistingAccountSignIn } from "./ExistingAccountSignIn";
import { LiveBackground } from "./LiveBackground";
import type { ResolvedTheme } from "../shared/theme-context";
import { runWithUpdateDraftGuard, useUpdateDraftGuard } from "../shared/useUpdateDraftGuard";

interface AccountGateProps {
  theme?: ResolvedTheme;
  accounts: Profile[];
  activeAccount: Profile | null;
  setupRequired: boolean;
  onConfigure: (name: string, email: string, password: string) => Promise<void>;
  onCreate: (name: string, email: string, password: string) => Promise<void>;
  onSignIn: (id: string, password: string) => Promise<void>;
  onExistingSignIn: (email: string, password: string) => Promise<void>;
}

function AccountList({
  accounts,
  selectedId,
  onSelect,
}: {
  accounts: Profile[];
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  const { t } = useLocale();
  return (
    <div className="account-list" role="radiogroup" aria-label={t("account.choose")}>
      {accounts.filter((account) => account.accountConfigured || account.localOnly).map((account) => (
        <button
          key={account.id}
          type="button"
          role="radio"
          aria-checked={selectedId === account.id}
          className={`account-option ${selectedId === account.id ? "is-active" : ""}`}
          onClick={() => onSelect(account.id)}
        >
          <span className="account-avatar" style={{ background: account.avatarColor }}>
            {account.displayName.charAt(0).toUpperCase()}
          </span>
          <span><strong>{account.displayName}</strong><small>{account.localOnly ? t("account.localOnly") : account.email}</small></span>
        </button>
      ))}
    </div>
  );
}

export function AccountGate({
  accounts, activeAccount, setupRequired,
  onConfigure, onCreate, onSignIn, onExistingSignIn,
  theme,
}: AccountGateProps) {
  const { t } = useLocale();
  const [createMode, setCreateMode] = useState(setupRequired);
  const [existingMode, setExistingMode] = useState(false);
  const [selectedId, setSelectedId] = useState(activeAccount?.id ?? accounts[0]?.id ?? "");
  const [initialName] = useState(activeAccount?.accountConfigured ? "" : activeAccount?.displayName ?? "");
  const [name, setName] = useState(initialName);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useUpdateDraftGuard(name !== initialName || email.length > 0 || password.length > 0 || confirmation.length > 0 || busy);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (createMode && password !== confirmation) {
      setError(t("account.mismatch"));
      return;
    }
    setBusy(true);
    try {
      if (createMode) {
        const action = setupRequired ? onConfigure : onCreate;
        await runWithUpdateDraftGuard(() => action(name.trim(), email.trim(), password));
      } else if (selectedId) {
        await runWithUpdateDraftGuard(() => onSignIn(selectedId, password));
      }
    } catch {
      setError(t("account.error"));
    } finally {
      setBusy(false);
    }
  }

  if (existingMode) return <ExistingAccountSignIn theme={theme} onSignIn={onExistingSignIn} onBack={() => setExistingMode(false)} />;

  return (
    <div className="account-gate">
      {theme && <LiveBackground theme={theme} />}
      <div className="account-card">
        <div className="account-mark"><LockKeyhole size={22} /></div>
        <h1>{createMode ? t("account.welcome") : t("account.choose")}</h1>
        {setupRequired && (
          <button className="account-existing-link" type="button" disabled={busy} onClick={() => setExistingMode(true)}>
            <LogIn size={16} />{t("account.existing")}
          </button>
        )}
        {createMode && <p>{t("account.setupHint")}</p>}
        <form onSubmit={(event) => void submit(event)}>
          {!createMode && (
            <AccountList accounts={accounts} selectedId={selectedId} onSelect={setSelectedId} />
          )}
          {createMode && (
            <>
              <label>{t("account.name")}<input value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" required /></label>
              <label>{t("account.email")}<input value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" inputMode="email" type="email" required /></label>
            </>
          )}
          <label>{t("account.password")}<input value={password} onChange={(event) => setPassword(event.target.value)} autoComplete={createMode ? "new-password" : "current-password"} type="password" minLength={createMode ? 10 : undefined} required /></label>
          {createMode && (
            <label>{t("account.confirmPassword")}<input value={confirmation} onChange={(event) => setConfirmation(event.target.value)} autoComplete="new-password" type="password" minLength={10} required /><small>{t("account.passwordHint")}</small></label>
          )}
          {error && <span className="account-form-error" role="alert">{error}</span>}
          <button className="account-primary" type="submit" disabled={busy}>
            {createMode ? <UserRound size={16} /> : <LockKeyhole size={16} />}
            {createMode ? t("account.create") : t("account.signIn")}
          </button>
          {!setupRequired && (
            <button className="account-secondary" type="button" onClick={() => { setCreateMode((value) => !value); setError(null); }}>
              <Plus size={15} />{createMode ? t("account.choose") : t("account.add")}
            </button>
          )}
        </form>
      </div>
    </div>
  );
}
