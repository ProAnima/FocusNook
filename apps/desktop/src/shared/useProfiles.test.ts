import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useProfiles } from "./useProfiles";

const { list, signInExisting } = vi.hoisted(() => ({ list: vi.fn(), signInExisting: vi.fn() }));
vi.mock("./commands", () => ({ commands: { profiles: { list, signInExisting } } }));

const fresh = {
  profiles: [{ id: "fresh", displayName: "Профиль", email: null, accountConfigured: false, avatarColor: "#f2b463" }],
  activeProfileId: "fresh", sessionLocked: false,
};

afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });

describe("useProfiles", () => {
  it("keeps the first-launch gate when existing sign-in fails", async () => {
    list.mockResolvedValue(fresh);
    signInExisting.mockRejectedValue({ code: "invalidCredentials" });
    const { result } = renderHook(useProfiles);
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => {
      await expect(result.current.signInExistingAccount("existing@example.test", "WrongPassword123"))
        .rejects.toEqual({ code: "invalidCredentials" });
    });
    expect(result.current.activeProfile?.accountConfigured).toBe(false);
  });

  it("uses the authenticated profile returned by the Rust command", async () => {
    list.mockResolvedValue(fresh);
    signInExisting.mockResolvedValue({ ...fresh, profiles: [{ ...fresh.profiles[0], displayName: "Existing", email: "existing@example.test", accountConfigured: true }] });
    const { result } = renderHook(useProfiles);
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => { await result.current.signInExistingAccount("existing@example.test", "ExistingPass123"); });
    expect(result.current.activeProfile?.email).toBe("existing@example.test");
    expect(result.current.activeProfile?.accountConfigured).toBe(true);
  });

  it("reports production vault failures instead of showing a fake preview account", async () => {
    vi.stubEnv("DEV", false);
    list.mockRejectedValueOnce(new Error("synthetic vault error")).mockResolvedValue(fresh);
    const { result } = renderHook(useProfiles);
    await waitFor(() => expect(result.current.loadError).toBe(true));
    expect(result.current.profiles).toHaveLength(0);
    expect(result.current.loading).toBe(false);
    await act(async () => { await result.current.reload(); });
    expect(result.current.loadError).toBe(false);
    expect(result.current.activeProfileId).toBe("fresh");
  });
});
