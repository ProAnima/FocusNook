// The approval state machine of ADR 0007 as pure functions. Storage, hashing and the
// call itself live in app/approvals.ts; this file only says which step is allowed.
//
//   proposed ──approve──► approved ──(cancel window)──► executing ──► done | failed
//      ├──reject──► rejected        ├──cancel──► cancelled
//      │                            └──(payload changed)──► failed
//      ├──supersede──► superseded
//      └──(ttl)──► expired
import type { RiskClass } from './toolPolicy.ts';
import type { RunChannel } from './runLimits.ts';

export const APPROVAL_STATES = [
  'proposed', 'approved', 'executing', 'done', 'failed', 'rejected', 'superseded', 'expired', 'cancelled',
] as const;
export type ApprovalState = (typeof APPROVAL_STATES)[number];

/** Why a step was refused. Decided by code, shown to the client as a code. */
export const APPROVAL_REFUSALS = ['not_found', 'wrong_state', 'expired', 'hash_mismatch', 'too_early', 'window_closed'] as const;
export type ApprovalRefusal = (typeof APPROVAL_REFUSALS)[number];

export type ApprovalTimings = {
  /** Life of a card: short in a voice call, a day otherwise (docs/assistant-agent.md §6). */
  readonly ttlMs: Readonly<Record<RunChannel, number>>;
  /** Pause between "yes" and the call, for actions that cannot be taken back. */
  readonly cancelWindowMs: number;
};

export const DEFAULT_APPROVAL_TIMINGS: ApprovalTimings = {
  ttlMs: { text: 24 * 60 * 60_000, voice: 10 * 60_000 },
  cancelWindowMs: 10_000,
};

/** The part of an approval the rules look at. */
export type ApprovalFacts = {
  readonly state: ApprovalState;
  readonly riskClass: RiskClass;
  readonly payloadHash: string;
  readonly expiresAt: Date;
  readonly executeAfter: Date | null;
};

export type ApprovalStep =
  | { readonly type: 'approve'; readonly payloadHash: string }
  | { readonly type: 'reject'; readonly payloadHash: string }
  | { readonly type: 'supersede' }
  | { readonly type: 'cancel' }
  | { readonly type: 'expire' }
  | { readonly type: 'start'; readonly payloadHash: string }
  | { readonly type: 'finish'; readonly ok: boolean }
  /** The stored payload no longer matches its hash: the approval can never run. */
  | { readonly type: 'void' };

export type ApprovalChange = { readonly state: ApprovalState; readonly executeAfter?: Date };

export type StepResult =
  | { readonly ok: true; readonly change: ApprovalChange }
  | { readonly ok: false; readonly refusal: ApprovalRefusal };

const refuse = (refusal: ApprovalRefusal): StepResult => ({ ok: false, refusal });
const to = (state: ApprovalState, executeAfter?: Date): StepResult =>
  ({ ok: true, change: executeAfter === undefined ? { state } : { state, executeAfter } });

export function expiresAt(createdAt: Date, channel: RunChannel, timings: ApprovalTimings): Date {
  return new Date(createdAt.getTime() + timings.ttlMs[channel]);
}

/** Only what cannot be taken back waits; reversible changes have their own undo. */
export function cancelWindowMs(risk: RiskClass, timings: ApprovalTimings): number {
  return risk === 'outbound' || risk === 'destructive' ? timings.cancelWindowMs : 0;
}

/** A proposed card past its life can only expire. */
export function isStale(a: ApprovalFacts, now: Date): boolean {
  return a.state === 'proposed' && now.getTime() >= a.expiresAt.getTime();
}

export function step(a: ApprovalFacts, s: ApprovalStep, now: Date, timings: ApprovalTimings): StepResult {
  switch (s.type) {
    case 'approve':
      if (a.state !== 'proposed') return refuse('wrong_state');
      if (isStale(a, now)) return refuse('expired');
      if (s.payloadHash !== a.payloadHash) return refuse('hash_mismatch');
      return to('approved', new Date(now.getTime() + cancelWindowMs(a.riskClass, timings)));
    case 'reject':
      if (a.state !== 'proposed') return refuse('wrong_state');
      return s.payloadHash === a.payloadHash ? to('rejected') : refuse('hash_mismatch');
    case 'supersede':
      return a.state === 'proposed' ? to('superseded') : refuse('wrong_state');
    case 'expire':
      return isStale(a, now) ? to('expired') : refuse('wrong_state');
    case 'cancel':
      if (a.state !== 'approved') return refuse('wrong_state');
      return beforeExecution(a, now) ? to('cancelled') : refuse('window_closed');
    case 'start':
      if (a.state !== 'approved') return refuse('wrong_state');
      if (beforeExecution(a, now)) return refuse('too_early');
      return s.payloadHash === a.payloadHash ? to('executing') : refuse('hash_mismatch');
    case 'finish':
      return a.state === 'executing' ? to(s.ok ? 'done' : 'failed') : refuse('wrong_state');
    case 'void':
      return a.state === 'approved' ? to('failed') : refuse('wrong_state');
  }
}

function beforeExecution(a: ApprovalFacts, now: Date): boolean {
  return a.executeAfter !== null && now.getTime() < a.executeAfter.getTime();
}
