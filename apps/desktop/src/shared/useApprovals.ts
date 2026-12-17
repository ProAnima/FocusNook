import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { commands } from "./commands";
import { assistantErrorCode, type Approval, type AssistantErrorCode, type DeviceEvent } from "./commands/assistant";
import { cardChanged, loadedCards, NO_CARDS, type CardsState } from "./assistantCards";
import { useEventSubscription } from "./useEventSubscription";

type SetCards = Dispatch<SetStateAction<CardsState>>;
type SetError = Dispatch<SetStateAction<AssistantErrorCode | null>>;

/**
 * Approval cards of the account. A decision on another device arrives as an event and
 * closes the card here too. Nothing is decided optimistically: the server's state machine
 * is the answer, and a card that changed meanwhile reloads the list.
 */
export function useApprovals() {
  const [cards, setCards] = useState<CardsState>(NO_CARDS);
  const [error, setError] = useState<AssistantErrorCode | null>(null);

  const refresh = useCallback(() => {
    commands.assistant
      .approvals()
      .then((list) => setCards((prev) => loadedCards(prev, list)))
      .catch((failure: unknown) => setError(assistantErrorCode(failure)));
  }, []);

  useEffect(() => {
    void commands.assistant.watch().catch(() => {});
    refresh();
  }, [refresh]);
  useEventSubscription(commands.assistant.onDeviceEvent, (event: DeviceEvent) => {
    setCards((prev) => cardChanged(prev, event.approval));
  });
  useEventSubscription(commands.assistant.onEventsConnected, refresh);

  return { cards, error, ...useCardActions(setCards, setError, refresh) };
}

function useCardActions(setCards: SetCards, setError: SetError, refresh: () => void) {
  const [busy, setBusy] = useState<string | null>(null);
  const act = useCallback(
    async (card: Approval, run: () => Promise<Approval>) => {
      setBusy(card.id);
      setError(null);
      try {
        const changed = await run();
        setCards((prev) => cardChanged(prev, changed));
      } catch (failure) {
        const code = assistantErrorCode(failure);
        setError(code);
        if (code === "conflict" || code === "not_found") refresh();
      } finally {
        setBusy(null);
      }
    },
    [setCards, setError, refresh],
  );
  const decide = useCallback(
    (card: Approval, decision: "approve" | "reject") =>
      act(card, () => commands.assistant.decide(card.id, decision, card.payloadHash)),
    [act],
  );
  const cancel = useCallback((card: Approval) => act(card, () => commands.assistant.cancelApproval(card.id)), [act]);
  return { busy, decide, cancel };
}
