import { useCallback, useState } from "react";
import { commands, type DataExportSummary } from "./commands";

export type DataExportState =
  | { phase: "idle" }
  | { phase: "busy" }
  | { phase: "done"; summary: DataExportSummary }
  | { phase: "failed" };

/** "Выгрузить мои данные" (brand rule set-data): runs the export and keeps its outcome. */
export function useDataExport() {
  const [state, setState] = useState<DataExportState>({ phase: "idle" });

  const run = useCallback(async () => {
    setState({ phase: "busy" });
    try {
      setState({ phase: "done", summary: await commands.dataExport.exportUserData() });
    } catch {
      setState({ phase: "failed" });
    }
  }, []);

  return { state, run };
}
