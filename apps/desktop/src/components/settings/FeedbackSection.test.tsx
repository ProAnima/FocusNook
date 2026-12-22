import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FeedbackSection } from "./FeedbackSection";
import type { FeedbackTranslationKey } from "./FeedbackSection.strings";

const { submit } = vi.hoisted(() => ({ submit: vi.fn() }));
vi.mock("../../shared/commands/feedback", () => ({ feedbackCommands: { submit } }));
const t = (key: FeedbackTranslationKey) => key === "feedback.limit" ? "{count} / {max}" : key;
beforeEach(() => { submit.mockReset().mockResolvedValue(undefined); });

describe("FeedbackSection", () => {
  it("does not send until explicitly submitted and exposes labelled fields", async () => {
    const user = userEvent.setup();
    render(<FeedbackSection t={t} />);
    expect(screen.getByText("feedback.privacy")).toBeVisible();
    expect(screen.getByRole("button", { name: "feedback.send" })).toBeDisabled();
    await user.type(screen.getByLabelText("feedback.message"), "Suggestion");
    expect(submit).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "feedback.send" }));
    expect(submit).toHaveBeenCalledWith("Suggestion", null);
    expect(await screen.findByRole("status")).toHaveTextContent("feedback.sent");
  });

  it("shows the number of the message when there is one", async () => {
    submit.mockResolvedValue("f-12");
    const user = userEvent.setup();
    render(<FeedbackSection t={t} />);
    await user.type(screen.getByLabelText("feedback.message"), "Suggestion");
    await user.click(screen.getByRole("button", { name: "feedback.send" }));
    expect(await screen.findByRole("status")).toHaveTextContent("f-12");
  });

  it("retains entered text and reports a localized actionable failure", async () => {
    submit.mockRejectedValue("unavailable");
    const user = userEvent.setup();
    render(<FeedbackSection t={t} />);
    await user.type(screen.getByLabelText("feedback.message"), "Suggestion");
    await user.click(screen.getByRole("button", { name: "feedback.send" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("feedback.unavailable");
    expect(screen.getByLabelText("feedback.message")).toHaveValue("Suggestion");
  });

  it("counts pasted astral characters accurately and rejects an oversized draft", () => {
    render(<FeedbackSection t={t} />);
    fireEvent.change(screen.getByLabelText("feedback.message"), { target: { value: "🙂".repeat(4001) } });
    expect(screen.getByText("4001 / 4000")).toBeVisible();
    expect(screen.getByRole("button", { name: "feedback.send" })).toBeDisabled();
  });
});
