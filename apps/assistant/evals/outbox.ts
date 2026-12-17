// A fake outbound tool for the live smoke: `email_send` only records what it would send.
// Lets a real model reach an approval card without any real mail account.
import type { MemoryPlanner } from '../src/adapters/tools/memoryPlanner.ts';
import type { ToolCallOptions, ToolDescriptor, ToolHost, ToolResult } from '../src/ports/tools.ts';

const EMAIL_SEND: ToolDescriptor = {
  name: 'email_send',
  description: 'Send an e-mail from the person\'s account. Needs the person\'s confirmation in the app.',
  inputSchema: {
    type: 'object', additionalProperties: false, required: ['to', 'subject', 'body'],
    properties: {
      to: { type: 'string', minLength: 3, maxLength: 320 },
      subject: { type: 'string', minLength: 1, maxLength: 200 },
      body: { type: 'string', minLength: 1, maxLength: 10_000 },
    },
  },
  risk: 'outbound',
};

export type Outbox = ToolHost & { readonly sent: { input: unknown; idempotencyKey: string | undefined }[] };

export function withOutbox(planner: MemoryPlanner): Outbox {
  const sent: Outbox['sent'] = [];
  return {
    sent,
    descriptors: () => [...planner.descriptors(), EMAIL_SEND],
    validate: (tool, input) => (tool === EMAIL_SEND.name ? isEmail(input) : planner.validate(tool, input)),
    call(tool: string, input: unknown, signal: AbortSignal, options?: ToolCallOptions): Promise<ToolResult> {
      if (tool !== EMAIL_SEND.name) return planner.call(tool, input, signal);
      sent.push({ input, idempotencyKey: options?.idempotencyKey });
      return Promise.resolve({ ok: true, content: '{"status":"sent"}' });
    },
  };
}

function isEmail(input: unknown): boolean {
  if (typeof input !== 'object' || input === null) return false;
  const r = input as Record<string, unknown>;
  return ['to', 'subject', 'body'].every((k) => typeof r[k] === 'string' && r[k] !== '') && Object.keys(r).length === 3;
}
