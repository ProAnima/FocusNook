import { invoke } from "@tauri-apps/api/core";

export type FeedbackError =
  | "invalid_message"
  | "invalid_email"
  | "rate_limited"
  | "unavailable"
  | "failed";

export const feedbackCommands = {
  /** The message's number, when the hub gave one. */
  async submit(message: string, replyTo: string | null): Promise<string | null> {
    return invoke<string | null>("submit_feedback", { message, replyTo });
  },
};
