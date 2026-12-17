// State of the assistant chat (AS-C6) as a pure reducer, so every turn outcome is tested
// without a window. The server keeps no messages of a failed or refused turn, so neither
// does the screen: the person's text goes back into the input instead.
import type {
  AssistantErrorCode,
  ConversationMessage,
  TurnFailureCode,
  TurnStopReason,
  TurnUpdate,
} from "./commands/assistant";

export interface ChatLine {
  id: string;
  role: "user" | "assistant";
  text: string;
}

export type ChatNotice =
  | { kind: "error"; code: AssistantErrorCode }
  | { kind: "failed"; code: TurnFailureCode }
  | { kind: "stopped"; reason: Exclude<TurnStopReason, "end_turn"> }
  | { kind: "lost" };

export interface ChatTurn {
  clientTurnId: string;
  turnId: string | null;
  text: string;
  /** The assistant's answer so far. */
  answer: string;
  /** A tool is running (the planner, a card being prepared). */
  working: boolean;
}

export interface ChatState {
  conversationId: string | null;
  lines: ChatLine[];
  turn: ChatTurn | null;
  notice: ChatNotice | null;
  draft: string;
}

export type ChatAction =
  | { type: "loaded"; conversationId: string; messages: ConversationMessage[] }
  | { type: "draft"; text: string }
  | { type: "sent"; clientTurnId: string; text: string }
  | { type: "refused"; clientTurnId: string; code: AssistantErrorCode }
  | { type: "update"; update: TurnUpdate }
  | { type: "error"; code: AssistantErrorCode }
  | { type: "new" };

export const EMPTY_CHAT: ChatState = { conversationId: null, lines: [], turn: null, notice: null, draft: "" };

export function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case "loaded":
      // A turn of this screen is running: its lines come from its own events.
      if (state.turn) return state;
      return { ...state, conversationId: action.conversationId, lines: action.messages.map(lineOf) };
    case "draft":
      return { ...state, draft: action.text };
    case "sent":
      return {
        ...state,
        draft: "",
        notice: null,
        turn: { clientTurnId: action.clientTurnId, turnId: null, text: action.text, answer: "", working: false },
      };
    case "refused":
      if (state.turn?.clientTurnId !== action.clientTurnId) return state;
      return { ...giveBack(state, state.turn), notice: { kind: "error", code: action.code } };
    case "update":
      return applyUpdate(state, action.update);
    case "error":
      return { ...state, notice: { kind: "error", code: action.code } };
    case "new":
      return state.turn ? state : { ...EMPTY_CHAT, draft: state.draft };
  }
}

function lineOf(message: ConversationMessage): ChatLine {
  return { id: message.id, role: message.role, text: message.text };
}

/** The turn left nothing on the server: drop it and put the text back if the input is empty. */
function giveBack(state: ChatState, turn: ChatTurn): ChatState {
  return { ...state, turn: null, draft: state.draft === "" ? turn.text : state.draft };
}

function applyUpdate(state: ChatState, update: TurnUpdate): ChatState {
  const turn = state.turn;
  if (!turn || turn.clientTurnId !== update.clientTurnId) return state;
  if (update.kind === "lost") return { ...state, turn: null, notice: { kind: "lost" } };
  const event = update.event;
  switch (event.type) {
    case "turn_started":
      return { ...state, conversationId: event.conversationId, turn: { ...turn, turnId: event.turnId } };
    case "text_delta":
      return { ...state, turn: { ...turn, answer: turn.answer + event.text, working: false } };
    case "tool_started":
      return { ...state, turn: { ...turn, working: true } };
    case "tool_finished":
    case "approval_requested":
      return state;
    case "turn_completed":
      return completed(state, turn, event.stopReason);
    case "turn_failed":
      return { ...giveBack(state, turn), notice: { kind: "failed", code: event.error } };
  }
}

function completed(state: ChatState, turn: ChatTurn, reason: TurnStopReason): ChatState {
  const answer = turn.answer.trim();
  const lines: ChatLine[] = [...state.lines, { id: `${turn.clientTurnId}:user`, role: "user", text: turn.text }];
  if (answer !== "") lines.push({ id: `${turn.clientTurnId}:assistant`, role: "assistant", text: answer });
  return { ...state, lines, turn: null, notice: reason === "end_turn" ? null : { kind: "stopped", reason } };
}

/** The person's wall clock for the assistant: `YYYY-MM-DDTHH:MM` and `+03:00`. */
export function localClock(now: Date): { localTime: string; utcOffset: string } {
  const pad = (n: number) => String(n).padStart(2, "0");
  const localTime = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const east = -now.getTimezoneOffset();
  const sign = east >= 0 ? "+" : "-";
  const utcOffset = `${sign}${pad(Math.floor(Math.abs(east) / 60))}:${pad(Math.abs(east) % 60)}`;
  return { localTime, utcOffset };
}
