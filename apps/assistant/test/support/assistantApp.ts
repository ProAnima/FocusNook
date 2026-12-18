// The assistant API wired for tests: PGlite store, a fake model, the in-memory planner
// plus a mail tool that records sends, timers run by hand, a clock moved by hand.
import { sha256Hex } from '../../src/adapters/crypto/digest.ts';
import { FakeLlm, type FakeScript } from '../../src/adapters/llm/fake.ts';
import { MemoryPlanner } from '../../src/adapters/tools/memoryPlanner.ts';
import { ApprovalFeed } from '../../src/app/approvalFeed.ts';
import { DeviceEventBus } from '../../src/app/eventBus.ts';
import { TurnService } from '../../src/app/turns.ts';
import type { UserTurnRequest } from '../../src/contracts/assistantApi.ts';
import type { ApprovalTimings } from '../../src/domain/approval.ts';
import type { TenantId } from '../../src/domain/tenant.ts';
import type { LlmProvider } from '../../src/ports/llm.ts';
import type { ToolCallOptions, ToolDescriptor, ToolHost, ToolResult } from '../../src/ports/tools.ts';
import { createStoreFixture, type StoreFixture } from './store.ts';

const MAIL: ToolDescriptor = {
  name: 'email_send', description: 'Send an e-mail from the person\'s account; needs their confirmation in the app.', risk: 'outbound',
  inputSchema: {
    type: 'object', required: ['to'],
    properties: { to: { type: 'string' }, subject: { type: 'string' }, body: { type: 'string' } },
  },
};

/** The planner plus `email_send`, which only records what it was asked to send. */
export class TestAccount implements ToolHost {
  readonly planner = new MemoryPlanner({ utcOffsetMinutes: 180 });
  readonly sent: { input: unknown; options: ToolCallOptions | undefined }[] = [];
  descriptors() { return [...this.planner.descriptors(), MAIL]; }
  validate(tool: string, input: unknown) {
    return tool === MAIL.name ? typeof input === 'object' && input !== null : this.planner.validate(tool, input);
  }
  call(tool: string, input: unknown, signal: AbortSignal, options?: ToolCallOptions): Promise<ToolResult> {
    if (tool !== MAIL.name) return this.planner.call(tool, input, signal);
    this.sent.push({ input, options });
    return Promise.resolve({ ok: true, content: '{"status":"sent"}' });
  }
}

export type AssistantAppOptions = {
  readonly script: FakeScript;
  readonly dailyTokenQuota?: number;
  readonly timings?: ApprovalTimings;
  readonly noModel?: boolean;
  /** A real provider for the live smoke (evals/api.ts) instead of the fake model. */
  readonly llm?: LlmProvider;
  readonly model?: string;
  /** The model lookup throws (a keyring or database fault). */
  readonly brokenModelLookup?: boolean;
};

export type AssistantApp = Awaited<ReturnType<typeof createAssistantApp>>;

export async function createAssistantApp(options: AssistantAppOptions) {
  const fx: StoreFixture = await createStoreFixture();
  const tenant = await fx.store.tenants.ensure('user-a');
  const other = await fx.store.tenants.ensure('user-b');
  const llm = new FakeLlm(options.script);
  const account = new TestAccount();
  const clock = { now: new Date('2026-12-17T07:00:00Z'), advance(ms: number) { this.now = new Date(this.now.getTime() + ms); } };
  const timers: { run: () => Promise<void>; ms: number }[] = [];
  const errors: unknown[] = [];
  const bus = new DeviceEventBus();
  const approvals = new ApprovalFeed({
    store: fx.store.approvals, audit: fx.store.auditLog, sha256Hex, now: () => clock.now, tools: () => account, bus,
    setTimer: (run, ms) => void timers.push({ run, ms }), onError: (err) => void errors.push(err),
    ...(options.timings ? { timings: options.timings } : {}),
  });
  const turns = new TurnService({
    conversations: fx.store.conversations, tools: () => account, rules: () => Promise.resolve([]), approvals,
    resolveModel: () => options.brokenModelLookup ? Promise.reject(new Error('keyring down')) : Promise.resolve(options.noModel ? null : { provider: options.llm ?? llm, model: options.llm ? options.model ?? '' : 'fake-model', credentialId: 'c1' }),
    usage: fx.store.usageLedger, dailyTokenQuota: options.dailyTokenQuota ?? 1_000_000, now: () => clock.now,
    marker: () => 'feedface', sleep: async () => {},
  });
  /** Runs the timers set so far (the executor's cancel-window waits). */
  async function runTimers(): Promise<void> {
    // Wait for the runs themselves, not for a guess at how long they take (slow CI).
    await Promise.all(timers.splice(0).map((timer) => timer.run()));
  }
  return { fx, tenant: tenant.id, other: other.id, llm, account, clock, bus, approvals, turns, timers, runTimers, errors };
}

let clientTurns = 0;

/** A UserTurnRequest with a fresh clientTurnId. */
export function turnRequest(text: string, patch: Partial<UserTurnRequest> = {}): UserTurnRequest {
  clientTurns += 1;
  const id = `0193a7c2-5b1e-7c3d-9f00-${String(clientTurns).padStart(12, '0')}`;
  return { clientTurnId: id, text, localTime: '2026-12-17T10:00', utcOffset: '+03:00', ...patch };
}

export type { TenantId };
