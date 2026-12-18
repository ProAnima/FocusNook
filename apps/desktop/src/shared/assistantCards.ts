// The approval cards of the account as a pure reducer (AS-C6). Open cards wait for the
// person; a card that reaches an end state moves to a short "recent" list so the person
// sees what happened (sent, failed, cancelled), from this device or any other.
import type { Approval, ApprovalState } from "./commands/assistant";

export const OPEN_STATES: readonly ApprovalState[] = ["proposed", "approved", "executing"];
const RECENT_KEPT = 3;

export interface CardsState {
  open: Approval[];
  recent: Approval[];
}

export const NO_CARDS: CardsState = { open: [], recent: [] };

export function isOpen(card: Approval): boolean {
  return OPEN_STATES.includes(card.state);
}

/** The full list from the server replaces the open cards; recent ones stay. */
export function loadedCards(state: CardsState, cards: Approval[]): CardsState {
  const open = cards.filter(isOpen).sort(byCreation);
  const openIds = new Set(open.map((card) => card.id));
  return { open, recent: state.recent.filter((card) => !openIds.has(card.id)) };
}

/** One card changed, here or on another device. */
export function cardChanged(state: CardsState, card: Approval): CardsState {
  const open = state.open.filter((c) => c.id !== card.id);
  const recent = state.recent.filter((c) => c.id !== card.id);
  if (isOpen(card)) return { open: [...open, card].sort(byCreation), recent };
  return { open, recent: [card, ...recent].slice(0, RECENT_KEPT) };
}

function byCreation(a: Approval, b: Approval): number {
  return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
}
