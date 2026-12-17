import { useCallback, useEffect, useReducer, useRef, type Dispatch, type RefObject } from "react";
import { commands } from "./commands";
import { assistantErrorCode, type TurnUpdate } from "./commands/assistant";
import { chatReducer, EMPTY_CHAT, localClock, type ChatAction, type ChatState } from "./assistantChat";
import { useEventSubscription } from "./useEventSubscription";

/**
 * The assistant chat: opens on the latest conversation, streams the answer, stops it, and
 * reloads from the server when the stream broke (the turn may still have finished there).
 */
export function useAssistantChat() {
  const [state, dispatch] = useReducer(chatReducer, EMPTY_CHAT);
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });
  useConversation(dispatch, stateRef);

  const send = useCallback(async () => {
    const { draft, turn, conversationId } = stateRef.current;
    const text = draft.trim();
    if (text === "" || turn) return;
    const clientTurnId = crypto.randomUUID();
    dispatch({ type: "sent", clientTurnId, text });
    try {
      await commands.assistant.send({ clientTurnId, conversationId, text, ...localClock(new Date()) });
    } catch (error) {
      dispatch({ type: "refused", clientTurnId, code: assistantErrorCode(error) });
    }
  }, []);

  const stop = useCallback(async () => {
    const turnId = stateRef.current.turn?.turnId;
    if (!turnId) return;
    try {
      await commands.assistant.cancelTurn(turnId);
    } catch (error) {
      // The turn ended meanwhile: its own events close it.
      if (assistantErrorCode(error) !== "not_found") dispatch({ type: "error", code: assistantErrorCode(error) });
    }
  }, []);

  const setDraft = useCallback((text: string) => dispatch({ type: "draft", text }), []);
  const startNew = useCallback(() => dispatch({ type: "new" }), []);
  return { state, setDraft, send, stop, startNew };
}

/** Loads the latest conversation once, follows turn events, reloads after a lost stream. */
function useConversation(dispatch: Dispatch<ChatAction>, stateRef: RefObject<ChatState>) {
  const load = useCallback(
    (conversationId: string) =>
      commands.assistant
        .messages(conversationId)
        .then((messages) => dispatch({ type: "loaded", conversationId, messages }))
        .catch((error: unknown) => dispatch({ type: "error", code: assistantErrorCode(error) })),
    [dispatch],
  );

  useEffect(() => {
    commands.assistant
      .conversations()
      .then((list) => (list[0] ? load(list[0].id) : undefined))
      .catch((error: unknown) => dispatch({ type: "error", code: assistantErrorCode(error) }));
  }, [dispatch, load]);

  useEventSubscription(commands.assistant.onTurn, (update: TurnUpdate) => {
    const conversationId = stateRef.current.conversationId;
    dispatch({ type: "update", update });
    if (update.kind === "lost" && conversationId) void load(conversationId);
  });
}
