import { useCallback, useEffect, useState } from "react";
import { commands, type Profile, type ProfilesResponse } from "./commands";

function browserPreviewAccounts(): ProfilesResponse {
  const mode = new URLSearchParams(window.location.search).get("accountPreview");
  if (mode === "setup") {
    return {
      profiles: [{ id: "legacy", displayName: "Профиль", avatarColor: "#f2b463", email: null, accountConfigured: false }],
      activeProfileId: "legacy",
      sessionLocked: false,
    };
  }
  if (mode === "locked") {
    return {
      profiles: [
        { id: "one", displayName: "Ян", avatarColor: "#f2b463", email: "i@example.test", accountConfigured: true },
        { id: "two", displayName: "Вита", avatarColor: "#7cb9e8", email: "vita@example.test", accountConfigured: true },
      ],
      activeProfileId: "one",
      sessionLocked: true,
    };
  }
  return {
    profiles: [{
      id: "preview-account",
      displayName: "Preview",
      avatarColor: "#f2b463",
      email: "preview@example.test",
      accountConfigured: true,
    }],
    activeProfileId: "preview-account",
    sessionLocked: false,
  };
}

async function readProfiles(): Promise<ProfilesResponse> {
  try {
    return await commands.profiles.list();
  } catch (error) {
    if (import.meta.env.DEV) return browserPreviewAccounts();
    throw error;
  }
}

function useProfileState() {
  const [response, setResponse] = useState<ProfilesResponse | null>(null);
  const [loadError, setLoadError] = useState(false);
  const reload = useCallback(async () => {
    setLoadError(false);
    try { setResponse(await readProfiles()); }
    catch { setLoadError(true); }
  }, []);
  useEffect(() => {
    let cancelled = false;
    void readProfiles().then((next) => {
      if (!cancelled) setResponse(next);
    }).catch(() => { if (!cancelled) setLoadError(true); });
    return () => { cancelled = true; };
  }, []);
  return { response, setResponse, loadError, reload };
}

export function useProfiles() {
  const { response, setResponse, loadError, reload } = useProfileState();
  const configureAccount = useCallback(async (displayName: string, email: string, password: string) => {
    setResponse(await commands.profiles.configure(displayName, email, password));
  }, [setResponse]);

  const createAccount = useCallback(async (displayName: string, email: string, password: string) => {
    setResponse(await commands.profiles.create(displayName, email, password));
  }, [setResponse]);

  const switchAccount = useCallback(async (id: string, password: string) => {
    setResponse(await commands.profiles.switchTo(id, password));
  }, [setResponse]);

  const signInExistingAccount = useCallback(async (email: string, password: string) => {
    setResponse(await commands.profiles.signInExisting(email, password));
  }, [setResponse]);

  const logout = useCallback(async () => {
    setResponse(await commands.profiles.logout());
  }, [setResponse]);

  const profiles: Profile[] = response?.profiles ?? [];
  return {
    profiles,
    activeProfileId: response?.activeProfileId ?? null,
    activeProfile: profiles.find((profile) => profile.id === response?.activeProfileId) ?? null,
    sessionLocked: response?.sessionLocked ?? false,
    loading: response === null && !loadError,
    loadError,
    reload,
    configureAccount, createAccount, switchAccount, signInExistingAccount, logout,
  };
}
