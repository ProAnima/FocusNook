import { Component, type ErrorInfo, type ReactNode } from "react";
import { RotateCw } from "lucide-react";
import { LocaleContext } from "../shared/locale-context";

type Props = { children: ReactNode; onReload?: () => void };
type State = { failed: boolean };

/**
 * Without a boundary one render error blanks the whole window. This shows
 * what happened in plain words and how to go on; data lives in Rust and is
 * not touched. Only the component stack goes to the console — never the
 * error message, which may quote a task or note.
 */
export class AppErrorBoundary extends Component<Props, State> {
  static contextType = LocaleContext;
  declare context: React.ContextType<typeof LocaleContext>;
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    const kind = error instanceof Error ? error.name : typeof error;
    console.error(`render failed (${kind})`, info.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const { t } = this.context;
    const reload = this.props.onReload ?? (() => window.location.reload());
    return (
      <main className="app-error" role="alert">
        <div className="pa-empty">
          <h4>{t("app.errorTitle")}</h4>
          <p>{t("app.errorBody")}</p>
          <button type="button" className="pa-btn pa-btn--primary" onClick={reload}>
            <RotateCw size={16} aria-hidden="true" />
            {t("app.errorReload")}
          </button>
        </div>
      </main>
    );
  }
}
