import { describe, expect, it } from "vitest";
import { chatReducer, EMPTY_CHAT, localClock, type ChatAction, type ChatState } from "./assistantChat";
import type { TurnEvent } from "./commands/assistant";

const ID = "c1";
const event = (e: TurnEvent): ChatAction => ({ type: "update", update: { kind: "event", clientTurnId: ID, event: e } });
const run = (actions: ChatAction[], from: ChatState = EMPTY_CHAT) => actions.reduce(chatReducer, from);
const sent: ChatAction[] = [
  { type: "draft", text: "Что сегодня?" },
  { type: "sent", clientTurnId: ID, text: "Что сегодня?" },
  event({ type: "turn_started", turnId: "t1", conversationId: "conv" }),
];

describe("assistant chat state", () => {
  it("streams an answer into the log and keeps both lines when the turn completes", () => {
    const streaming = run([...sent, event({ type: "text_delta", turnId: "t1", text: "Две " }), event({ type: "text_delta", turnId: "t1", text: "задачи." })]);
    expect(streaming.turn).toMatchObject({ turnId: "t1", answer: "Две задачи." });
    expect(streaming.draft).toBe("");
    const done = chatReducer(streaming, event({ type: "turn_completed", turnId: "t1", stopReason: "end_turn" }));
    expect(done.conversationId).toBe("conv");
    expect(done.turn).toBeNull();
    expect(done.notice).toBeNull();
    expect(done.lines.map((l) => [l.role, l.text])).toEqual([["user", "Что сегодня?"], ["assistant", "Две задачи."]]);
  });

  it("a failed or refused turn leaves nothing and gives the text back", () => {
    const failed = run([...sent, event({ type: "turn_failed", turnId: "t1", error: "model_auth" })]);
    expect(failed).toMatchObject({ lines: [], turn: null, draft: "Что сегодня?", notice: { kind: "failed", code: "model_auth" } });
    const refused = run([sent[0]!, sent[1]!, { type: "refused", clientTurnId: ID, code: "quota_exceeded" }]);
    expect(refused).toMatchObject({ turn: null, draft: "Что сегодня?", notice: { kind: "error", code: "quota_exceeded" } });
  });

  it("says why it stopped and marks a broken stream as lost", () => {
    const cancelled = run([...sent, event({ type: "turn_completed", turnId: "t1", stopReason: "cancelled" })]);
    expect(cancelled.notice).toEqual({ kind: "stopped", reason: "cancelled" });
    expect(cancelled.lines).toHaveLength(1); // the question stays; there was no answer
    const lost = run([...sent, { type: "update", update: { kind: "lost", clientTurnId: ID } }]);
    expect(lost).toMatchObject({ turn: null, notice: { kind: "lost" } });
  });

  it("ignores events of other turns and keeps the running turn over a reload", () => {
    const busy = run(sent);
    const other = chatReducer(busy, { type: "update", update: { kind: "lost", clientTurnId: "someone-else" } });
    expect(other).toBe(busy);
    expect(chatReducer(busy, { type: "loaded", conversationId: "conv", messages: [] })).toBe(busy);
    expect(chatReducer(busy, { type: "new" })).toBe(busy);
  });

  it("marks tool work and clears it when text comes", () => {
    const working = run([...sent, event({ type: "tool_started", turnId: "t1", callId: "k", tool: "plan_items_list", riskClass: "read" })]);
    expect(working.turn?.working).toBe(true);
    expect(chatReducer(working, event({ type: "text_delta", turnId: "t1", text: "Ок" })).turn?.working).toBe(false);
  });
});

describe("localClock", () => {
  it("formats the wall clock and the offset east of UTC", () => {
    const at = new Date(2026, 11, 7, 9, 5);
    const { localTime, utcOffset } = localClock(at);
    expect(localTime).toBe("2026-12-07T09:05");
    const east = -at.getTimezoneOffset();
    const expected = `${east >= 0 ? "+" : "-"}${String(Math.floor(Math.abs(east) / 60)).padStart(2, "0")}:${String(Math.abs(east) % 60).padStart(2, "0")}`;
    expect(utcOffset).toBe(expected);
    expect(utcOffset).toMatch(/^[+-]\d{2}:\d{2}$/);
  });
});
