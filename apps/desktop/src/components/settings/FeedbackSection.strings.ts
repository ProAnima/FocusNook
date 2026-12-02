export type FeedbackTranslationKey =
  | "feedback.title"
  | "feedback.privacy"
  | "feedback.message"
  | "feedback.replyTo"
  | "feedback.limit"
  | "feedback.send"
  | "feedback.sending"
  | "feedback.sent"
  | "feedback.invalidMessage"
  | "feedback.invalidEmail"
  | "feedback.rateLimited"
  | "feedback.unavailable"
  | "feedback.failed";

export type FeedbackTranslate = (key: FeedbackTranslationKey) => string;
