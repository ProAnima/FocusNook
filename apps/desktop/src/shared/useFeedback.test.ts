import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useFeedback } from "./useFeedback";

const { submit } = vi.hoisted(() => ({ submit: vi.fn() }));
vi.mock("./commands/feedback", () => ({ feedbackCommands: { submit } }));

beforeEach(() => { submit.mockReset().mockResolvedValue("f-12"); });

describe("useFeedback", () => {
  it("submits only the typed fields, trims them and clears after acceptance", async () => {
    const { result } = renderHook(useFeedback);
    act(() => { result.current.setMessage("  Suggestion  "); result.current.setReplyTo(" a@example.com "); });
    await act(() => result.current.submit());
    expect(submit).toHaveBeenCalledWith("Suggestion", "a@example.com");
    expect(result.current.message).toBe("");
    expect(result.current.replyTo).toBe("");
    expect(result.current.status).toBe("sent");
    expect(result.current.reference).toBe("f-12");
  });

  it("counts Unicode scalar values and refuses blank or over-limit messages", async () => {
    const { result } = renderHook(useFeedback);
    await act(() => result.current.submit());
    expect(result.current.error).toBe("invalid_message");
    act(() => result.current.setMessage("🙂".repeat(4000)));
    expect(result.current.count).toBe(4000);
    expect(result.current.valid).toBe(true);
    act(() => result.current.setMessage("🙂".repeat(4001)));
    await act(() => result.current.submit());
    expect(submit).not.toHaveBeenCalled();
  });

  it("blocks duplicate submissions while pending", async () => {
    let finish!: () => void;
    submit.mockReturnValue(new Promise<void>((resolve) => { finish = resolve; }));
    const { result } = renderHook(useFeedback);
    act(() => result.current.setMessage("Suggestion"));
    let pending!: Promise<void>;
    act(() => { pending = result.current.submit(); void result.current.submit(); });
    expect(result.current.status).toBe("sending");
    expect(submit).toHaveBeenCalledTimes(1);
    await act(async () => { finish(); await pending; });
  });

  it.each(["invalid_email", "rate_limited", "unavailable", "failed"] as const)(
    "preserves the draft on %s without retrying", async (error) => {
      submit.mockRejectedValue(error);
      const { result } = renderHook(useFeedback);
      act(() => { result.current.setMessage("Suggestion"); result.current.setReplyTo("a@example.com"); });
      await act(() => result.current.submit());
      expect(result.current.error).toBe(error);
      expect(result.current.message).toBe("Suggestion");
      expect(result.current.replyTo).toBe("a@example.com");
      expect(submit).toHaveBeenCalledTimes(1);
    },
  );

  it("never surfaces untrusted exception text", async () => {
    submit.mockRejectedValue(new Error("Private relay response"));
    const { result } = renderHook(useFeedback);
    act(() => result.current.setMessage("Suggestion"));
    await act(() => result.current.submit());
    expect(result.current.error).toBe("failed");
  });
});
