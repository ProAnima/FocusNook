import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Approval, DeviceEvent, OutgoingTurn, TurnUpdate } from "../../shared/commands/assistant";
import { AssistantView } from "./AssistantView";

const CONVERSATION = "0193a7c2-5b1e-7c3d-9f00-1234567890ab";
const turnListeners: ((update: TurnUpdate) => void)[] = [];
const deviceListeners: ((event: DeviceEvent) => void)[] = [];
const send = vi.fn<(turn: OutgoingTurn) => Promise<void>>();
const decide = vi.fn<(id: string, decision: string, hash: string) => Promise<Approval>>();
const approvals = vi.fn<() => Promise<Approval[]>>();
const conversations = vi.fn();
const cancelTurn = vi.fn<(turnId: string) => Promise<void>>();

vi.mock("../../shared/commands", () => ({
  commands: {
    assistant: {
      conversations: () => conversations(),
      messages: () => Promise.resolve([
        { id: "m1", conversationId: CONVERSATION, role: "user", text: "Привет", createdAt: "2026-12-17T07:00:00.000Z" },
        { id: "m2", conversationId: CONVERSATION, role: "assistant", text: "Здравствуйте!", createdAt: "2026-12-17T07:00:01.000Z" },
      ]),
      send: (turn: OutgoingTurn) => send(turn),
      cancelTurn: (turnId: string) => cancelTurn(turnId),
      approvals: () => approvals(),
      decide: (id: string, decision: string, hash: string) => decide(id, decision, hash),
      cancelApproval: () => Promise.reject("unavailable"),
      watch: () => Promise.resolve(),
      onTurn: (handler: (update: TurnUpdate) => void) => {
        turnListeners.push(handler);
        return Promise.resolve(() => {});
      },
      onDeviceEvent: (handler: (event: DeviceEvent) => void) => {
        deviceListeners.push(handler);
        return Promise.resolve(() => {});
      },
      onEventsConnected: () => Promise.resolve(() => {}),
    },
  },
}));

function mail(patch: Partial<Approval> = {}): Approval {
  return {
    id: "0193a7c2-5b1e-7c3d-9f00-00000000c0de", tool: "email_send", riskClass: "outbound", origin: "user",
    preview: "email_send\nto: boss@example.com\nsubject: Отчёт", payloadHash: "b".repeat(64), state: "proposed",
    createdAt: "2026-12-17T07:00:00.000Z", expiresAt: "2026-12-18T07:00:00.000Z", ...patch,
  };
}

const emitTurn = (update: TurnUpdate) => act(() => turnListeners.forEach((listener) => listener(update)));

describe("AssistantView", () => {
  beforeEach(() => {
    turnListeners.length = 0;
    deviceListeners.length = 0;
    send.mockReset().mockResolvedValue(undefined);
    decide.mockReset();
    cancelTurn.mockReset().mockResolvedValue(undefined);
    approvals.mockReset().mockResolvedValue([]);
    conversations.mockReset().mockResolvedValue([{ id: CONVERSATION, createdAt: "", updatedAt: "" }]);
  });

  it("explains why it cannot work yet", () => {
    render(<AssistantView readiness="signed_out" />);
    expect(screen.getByText(/нужен аккаунт синхронизации/)).toBeInTheDocument();
  });

  it("opens the latest conversation, sends with Enter and streams the answer", async () => {
    render(<AssistantView readiness="ready" />);
    expect(await screen.findByText("Здравствуйте!")).toBeInTheDocument();
    const input = screen.getByRole("textbox", { name: "Сообщение ассистенту" });
    fireEvent.change(input, { target: { value: "Что сегодня?" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    const turn = send.mock.calls[0]![0];
    expect(turn).toMatchObject({ conversationId: CONVERSATION, text: "Что сегодня?" });
    expect(turn.localTime).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    expect(input).toHaveValue("");

    const tagged = (event: Extract<TurnUpdate, { kind: "event" }>["event"]): TurnUpdate => ({ kind: "event", clientTurnId: turn.clientTurnId, event });
    emitTurn(tagged({ type: "turn_started", turnId: "t1", conversationId: CONVERSATION }));
    emitTurn(tagged({ type: "text_delta", turnId: "t1", text: "Две задачи." }));
    expect(screen.getByText("Две задачи.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Остановить" }));
    expect(cancelTurn).toHaveBeenCalledWith("t1");
    emitTurn(tagged({ type: "turn_completed", turnId: "t1", stopReason: "end_turn" }));
    expect(screen.getByRole("button", { name: "Отправить" })).toBeDisabled();
  });

  it("gives the text back when the assistant refuses the turn", async () => {
    send.mockRejectedValue("quota_exceeded");
    render(<AssistantView readiness="ready" />);
    const input = screen.getByRole("textbox", { name: "Сообщение ассистенту" });
    fireEvent.change(input, { target: { value: "Ещё вопрос" } });
    fireEvent.click(screen.getByRole("button", { name: "Отправить" }));
    expect(await screen.findByText(/Дневной лимит ассистента исчерпан/)).toBeInTheDocument();
    expect(input).toHaveValue("Ещё вопрос");
  });

  it("decides a card with its hash and shows what happened on any device", async () => {
    approvals.mockResolvedValue([mail()]);
    decide.mockResolvedValue(mail({ state: "approved" }));
    render(<AssistantView readiness="ready" />);
    const card = await screen.findByRole("article", { name: "Отправка: email_send" });
    expect(card).toHaveTextContent("to: boss@example.com");
    fireEvent.click(screen.getByRole("button", { name: "Подтвердить" }));
    await waitFor(() => expect(decide).toHaveBeenCalledWith(mail().id, "approve", "b".repeat(64)));
    expect(await screen.findByRole("button", { name: "Отменить" })).toBeInTheDocument();
    act(() => deviceListeners.forEach((listener) => listener({ type: "approval_updated", approval: mail({ state: "done" }) })));
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
    expect(screen.getByText("Выполнено")).toBeInTheDocument();
  });

  it("reloads the cards when one changed meanwhile", async () => {
    approvals.mockResolvedValueOnce([mail()]).mockResolvedValueOnce([]);
    decide.mockRejectedValue("conflict");
    render(<AssistantView readiness="ready" />);
    fireEvent.click(await screen.findByRole("button", { name: "Отклонить" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Карточка уже изменилась");
    await waitFor(() => expect(screen.queryByRole("article")).not.toBeInTheDocument());
    expect(approvals).toHaveBeenCalledTimes(2);
  });
});
