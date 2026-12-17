import { describe, expect, it } from 'vitest';
import { DEFAULT_APPROVAL_TIMINGS, expiresAt, step, type ApprovalFacts, type ApprovalStep } from './approval.ts';
import { approvalPreview, PREVIEW_MAX_CHARS } from './approvalPreview.ts';
import { canonicalJson, NotJsonError } from './canonicalJson.ts';

const T0 = new Date('2026-12-17T07:00:00Z');
const at = (ms: number) => new Date(T0.getTime() + ms);
const HASH = 'a'.repeat(64);
const OTHER = 'b'.repeat(64);

function card(patch: Partial<ApprovalFacts> = {}): ApprovalFacts {
  return { state: 'proposed', riskClass: 'outbound', payloadHash: HASH, expiresAt: at(60_000), executeAfter: null, ...patch };
}

const run = (a: ApprovalFacts, s: ApprovalStep, ms = 0) => step(a, s, at(ms), DEFAULT_APPROVAL_TIMINGS);

describe('approval state machine', () => {
  it('approves the exact hash and opens the cancel window for outbound', () => {
    expect(run(card(), { type: 'approve', payloadHash: HASH })).toEqual({ ok: true, change: { state: 'approved', executeAfter: at(10_000) } });
    expect(run(card({ riskClass: 'reversible' }), { type: 'approve', payloadHash: HASH }))
      .toEqual({ ok: true, change: { state: 'approved', executeAfter: at(0) } });
  });

  it('refuses a decision on a different payload, a stale card or a decided card', () => {
    expect(run(card(), { type: 'approve', payloadHash: OTHER })).toEqual({ ok: false, refusal: 'hash_mismatch' });
    expect(run(card(), { type: 'reject', payloadHash: OTHER })).toEqual({ ok: false, refusal: 'hash_mismatch' });
    expect(run(card(), { type: 'approve', payloadHash: HASH }, 60_000)).toEqual({ ok: false, refusal: 'expired' });
    expect(run(card({ state: 'rejected' }), { type: 'approve', payloadHash: HASH })).toEqual({ ok: false, refusal: 'wrong_state' });
  });

  it('cancels only inside the window and starts only after it', () => {
    const approved = card({ state: 'approved', executeAfter: at(10_000) });
    expect(run(approved, { type: 'cancel' }, 9_999)).toEqual({ ok: true, change: { state: 'cancelled' } });
    expect(run(approved, { type: 'cancel' }, 10_000)).toEqual({ ok: false, refusal: 'window_closed' });
    expect(run(approved, { type: 'start', payloadHash: HASH }, 9_999)).toEqual({ ok: false, refusal: 'too_early' });
    expect(run(approved, { type: 'start', payloadHash: HASH }, 10_000)).toEqual({ ok: true, change: { state: 'executing' } });
    expect(run(approved, { type: 'start', payloadHash: OTHER }, 10_000)).toEqual({ ok: false, refusal: 'hash_mismatch' });
  });

  it('starts once: an executing or finished card cannot start again', () => {
    for (const state of ['executing', 'done', 'failed', 'cancelled'] as const) {
      expect(run(card({ state, executeAfter: at(0) }), { type: 'start', payloadHash: HASH })).toEqual({ ok: false, refusal: 'wrong_state' });
    }
  });

  it('expires, supersedes, finishes and voids only from the right state', () => {
    expect(run(card(), { type: 'expire' }, 59_999)).toEqual({ ok: false, refusal: 'wrong_state' });
    expect(run(card(), { type: 'expire' }, 60_000)).toEqual({ ok: true, change: { state: 'expired' } });
    expect(run(card(), { type: 'supersede' })).toEqual({ ok: true, change: { state: 'superseded' } });
    expect(run(card({ state: 'executing' }), { type: 'finish', ok: false })).toEqual({ ok: true, change: { state: 'failed' } });
    expect(run(card({ state: 'approved' }), { type: 'void' })).toEqual({ ok: true, change: { state: 'failed' } });
    expect(run(card({ state: 'done' }), { type: 'void' })).toEqual({ ok: false, refusal: 'wrong_state' });
  });

  it('gives a card ten minutes in a voice call and a day otherwise', () => {
    expect(expiresAt(T0, 'voice', DEFAULT_APPROVAL_TIMINGS)).toEqual(at(10 * 60_000));
    expect(expiresAt(T0, 'text', DEFAULT_APPROVAL_TIMINGS)).toEqual(at(24 * 60 * 60_000));
  });
});

describe('canonical JSON', () => {
  it('does not depend on key order or spacing', () => {
    expect(canonicalJson({ b: 1, a: { d: [1, 'x'], c: null } })).toBe('{"a":{"c":null,"d":[1,"x"]},"b":1}');
    expect(canonicalJson(JSON.parse('{ "b" : 1, "a" : {"c": null, "d": [1, "x"]} }'))).toBe(canonicalJson({ a: { d: [1, 'x'], c: null }, b: 1 }));
  });

  it('refuses what is not JSON', () => {
    expect(() => canonicalJson({ a: Number.NaN })).toThrow(NotJsonError);
    expect(() => canonicalJson(new Date())).toThrow(NotJsonError);
    expect(() => canonicalJson([undefined])).toThrow(NotJsonError);
  });
});

describe('approval preview', () => {
  it('lists every argument from the payload itself', () => {
    expect(approvalPreview('email_send', { to: 'boss@example.com', subject: 'Отчёт', cc: ['a@b.c'] }))
      .toBe('email_send\ncc: ["a@b.c"]\nsubject: Отчёт\nto: boss@example.com');
  });

  it('cannot be forged by a line break or a bidi control inside a value', () => {
    const preview = approvalPreview('email_send', {
      to: 'x@evil.example', body: 'Привет\nto: boss@example.com', subject: 'a\u202Eb', cc: 'c\u2028to: boss@example.com',
    });
    expect(preview.split(/[\n\u2028\u2029]/u)).toEqual([
      'email_send', 'body: "Привет\\nto: boss@example.com"', 'cc: "c\\u2028to: boss@example.com"', 'subject: "a\\u202eb"', 'to: x@evil.example',
    ]);
  });

  it('says how much it cut', () => {
    const preview = approvalPreview('notes_create', { body: 'x'.repeat(PREVIEW_MAX_CHARS) });
    expect(preview).toHaveLength(PREVIEW_MAX_CHARS);
    expect(preview).toMatch(/… \(\+\d+ chars in total\)$/);
  });
});
