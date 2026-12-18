import { describe, expect, it } from "vitest";
import { cardChanged, loadedCards, NO_CARDS } from "./assistantCards";
import type { Approval } from "./commands/assistant";

function card(id: string, patch: Partial<Approval> = {}): Approval {
  return {
    id, tool: "email_send", riskClass: "outbound", origin: "user", preview: "to: a@b.c",
    payloadHash: "a".repeat(64), state: "proposed", createdAt: `2026-12-17T07:00:0${id}.000Z`,
    expiresAt: "2026-12-18T07:00:00.000Z", ...patch,
  };
}

describe("approval cards", () => {
  it("keeps open cards oldest first and moves ended ones to recent", () => {
    let state = loadedCards(NO_CARDS, [card("2"), card("1"), card("3", { state: "done" })]);
    expect(state.open.map((c) => c.id)).toEqual(["1", "2"]);
    state = cardChanged(state, card("1", { state: "approved" }));
    expect(state.open.map((c) => [c.id, c.state])).toEqual([["1", "approved"], ["2", "proposed"]]);
    state = cardChanged(state, card("1", { state: "done" }));
    expect(state.open.map((c) => c.id)).toEqual(["2"]);
    expect(state.recent.map((c) => [c.id, c.state])).toEqual([["1", "done"]]);
  });

  it("keeps the last three ended cards and never a card twice", () => {
    let state = NO_CARDS;
    for (const id of ["1", "2", "3", "4"]) state = cardChanged(state, card(id, { state: "rejected" }));
    state = cardChanged(state, card("4", { state: "rejected" }));
    expect(state.recent.map((c) => c.id)).toEqual(["4", "3", "2"]);
    expect(loadedCards(state, [card("3")]).recent.map((c) => c.id)).toEqual(["4", "2"]);
  });
});
