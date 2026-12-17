// The text of an approval card, built by code from the payload (docs/assistant-agent.md
// §6): what the model says about an action is never what the person approves. One line
// per argument, keys in canonical order, strings verbatim, other values as JSON.
import { canonicalJson } from './canonicalJson.ts';

/** Contract limit of `Approval.preview`. */
export const PREVIEW_MAX_CHARS = 20_000;

export function approvalPreview(tool: string, input: unknown): string {
  const lines = [tool];
  if (input !== null && typeof input === 'object' && !Array.isArray(input)) {
    const record = input as Record<string, unknown>;
    for (const key of Object.keys(record).sort()) {
      if (record[key] === undefined) continue;
      lines.push(`${key}: ${valueText(record[key])}`);
    }
  } else {
    lines.push(canonicalJson(input));
  }
  return clip(lines.join('\n'));
}

// Line breaks and bidi controls could draw a fake argument line or reorder the text the
// person reads; such strings are shown quoted with those characters escaped.
// JSON.stringify leaves these as they are; they are escaped by hand.
const UNSAFE = /[\u2028\u2029\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu;

function isTricky(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return new RegExp(UNSAFE.source, 'u').test(value);
}

function valueText(value: unknown): string {
  if (typeof value !== 'string') return canonicalJson(value);
  if (!isTricky(value)) return value;
  return JSON.stringify(value).replace(UNSAFE, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

/** Never silently: a cut card says how much is hidden. */
function clip(text: string): string {
  if (text.length <= PREVIEW_MAX_CHARS) return text;
  const tail = `\n… (+${text.length} chars in total)`;
  return text.slice(0, PREVIEW_MAX_CHARS - tail.length) + tail;
}
