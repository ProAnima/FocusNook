import { useContext } from "react";
import { UpdateContext } from "./update-context";

export function useAppUpdates() {
  const context = useContext(UpdateContext);
  if (!context) throw new Error("UpdateProvider is required");
  return context;
}
