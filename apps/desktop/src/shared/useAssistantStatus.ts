import { useEffect, useState } from "react";
import { commands } from "./commands";
import type { AssistantStatus } from "./commands/assistant";

const HIDDEN: AssistantStatus = { available: false };

/**
 * Whether this build has the assistant and where the person stands; hidden on any error.
 * Asked again when the active profile changes: the token belongs to the profile.
 */
export function useAssistantStatus(profileId: string | null): AssistantStatus {
  const [status, setStatus] = useState<AssistantStatus>(HIDDEN);
  useEffect(() => {
    let live = true;
    commands.assistant
      .status()
      .then((next) => live && setStatus(next))
      .catch(() => live && setStatus(HIDDEN));
    return () => {
      live = false;
    };
  }, [profileId]);
  return status;
}
