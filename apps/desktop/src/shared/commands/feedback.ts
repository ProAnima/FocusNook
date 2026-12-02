import { invoke } from "@tauri-apps/api/core";

export type FeedbackError =
  | "invalid_message"
  | "invalid_email"
  | "rate_limited"
  | "unavailable"
  | "failed";

export const feedbackCommands = {
  async submit(message: string, replyTo: string | null): Promise<void> {
    await invoke("submit_feedback", { message, replyTo });
  },
};
