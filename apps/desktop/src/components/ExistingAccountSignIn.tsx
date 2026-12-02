import { ArrowLeft, LogIn } from "lucide-react";
import { useExistingAccountSignIn } from "../shared/useExistingAccountSignIn";
import { useLocale } from "../shared/useLocale";
import type { ResolvedTheme } from "../shared/theme-context";
import { LiveBackground } from "./LiveBackground";

type Props = {
  theme?: ResolvedTheme;
  onSignIn: (email: string, password: string) => Promise<void>;
  onBack: () => void;
};

export function ExistingAccountSignIn({ onSignIn, onBack, theme }: Props) {
  const { t } = useLocale();
  const form = useExistingAccountSignIn(onSignIn);
  return (
    <div className="account-gate">
      {theme && <LiveBackground theme={theme} />}
      <div className="account-card">
        <div className="account-mark"><LogIn size={22} /></div>
        <h1>{t("account.existingTitle")}</h1>
        <p>{t("account.existingHint")}</p>
        <form onSubmit={(event) => { event.preventDefault(); void form.submit(); }} aria-busy={form.busy}>
          <label>{t("account.email")}<input type="email" inputMode="email" autoComplete="username" autoFocus required disabled={form.busy} value={form.email} onChange={(event) => form.setEmail(event.target.value)} /></label>
          <label>{t("account.password")}<input type="password" autoComplete="current-password" required disabled={form.busy} value={form.password} onChange={(event) => form.setPassword(event.target.value)} /></label>
          {form.error && <span className="account-form-error" role="alert">{form.error}</span>}
          <button className="account-primary" type="submit" disabled={form.busy}>
            <LogIn size={16} />{form.busy ? t("account.signingIn") : t("account.signIn")}
          </button>
          <button className="account-secondary" type="button" disabled={form.busy} onClick={onBack}>
            <ArrowLeft size={15} />{t("account.backToCreate")}
          </button>
        </form>
      </div>
    </div>
  );
}
