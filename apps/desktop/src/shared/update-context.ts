import { createContext } from "react";
import type { UpdatesModel } from "./useUpdates";

export const UpdateContext = createContext<{
  updates: UpdatesModel;
  prepareForInstall: () => Promise<boolean>;
} | null>(null);
