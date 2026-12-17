// The assistant's own API (AS-C5), behind device authentication (deviceAuth.ts):
// conversations, the turn stream, the approval feed and the device event stream.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ApprovalFeed } from '../app/approvalFeed.ts';
import { approvalView, type ApprovalResult } from '../app/approvals.ts';
import type { DeviceSession } from '../app/deviceAccess.ts';
import type { DeviceEventBus } from '../app/eventBus.ts';
import { isCanonicalId, type ConversationReader, type TurnRefusal, type TurnService } from '../app/turns.ts';
import type {
  ApiError, ApiErrorCode, ApprovalDecision, ConversationMessage, ConversationSummary, UserTurnRequest,
} from '../contracts/assistantApi.ts';
import { openEventStream } from './sse.ts';
import { checkBody } from './validate.ts';

export type AssistantRoutesDeps = {
  readonly turns: TurnService;
  readonly approvals: ApprovalFeed;
  readonly bus: DeviceEventBus;
  readonly conversations: ConversationReader;
  /**
   * Life of one /v1/events stream: no longer than the device check is cached, so a
   * revoked device stops getting events as soon as it would lose any other request.
   */
  readonly eventStreamLifetimeMs: number;
};

const LIST_LIMIT = 100;
/** Open event streams per account; more is a misbehaving client, not more devices. */
const MAX_EVENT_STREAMS = 20;
const STATUS: Record<ApiErrorCode, number> = {
  unauthenticated: 401, rate_limited: 429, auth_unavailable: 503, invalid_request: 400,
  not_found: 404, conflict: 409, quota_exceeded: 429, internal: 500,
};

function fail(reply: FastifyReply, error: ApiErrorCode, field?: string): FastifyReply {
  return reply.code(STATUS[error]).send((field === undefined ? { error } : { error, field }) satisfies ApiError);
}

function tenantOf(request: FastifyRequest): DeviceSession['tenantId'] {
  if (request.deviceSession === null) throw new Error('device route without a session');
  return request.deviceSession.tenantId;
}

/** The id from the path, or null when it is not one: such a record cannot exist. */
function idParam(request: FastifyRequest): string | null {
  const id = (request.params as { id?: string }).id;
  return id !== undefined && isCanonicalId(id) ? id : null;
}

function withId<T>(request: FastifyRequest, reply: FastifyReply, handle: (id: string) => T): T | FastifyReply {
  const id = idParam(request);
  return id === null ? fail(reply, 'not_found') : handle(id);
}

export function registerAssistantRoutes(scope: FastifyInstance, deps: AssistantRoutesDeps): void {
  registerTurnRoutes(scope, deps);
  registerConversationRoutes(scope, deps);
  registerApprovalRoutes(scope, deps);
  scope.get('/v1/events', (request, reply) => {
    const tenantId = tenantOf(request);
    if (deps.bus.listenerCount(tenantId) >= MAX_EVENT_STREAMS) return fail(reply, 'rate_limited');
    const stream = openEventStream(reply, { maxLifetimeMs: deps.eventStreamLifetimeMs });
    const unsubscribe = deps.bus.subscribe(tenantId, (event) => stream.send(event));
    stream.onClose(unsubscribe);
    return reply;
  });
}

const TURN_REFUSALS: Record<TurnRefusal, [ApiErrorCode, string?]> = {
  invalid_local_time: ['invalid_request', 'localTime'],
  conflict: ['conflict'],
  not_found: ['not_found'],
  quota_exceeded: ['quota_exceeded'],
};

function registerTurnRoutes(scope: FastifyInstance, deps: AssistantRoutesDeps): void {
  /** The answer is a text/event-stream of TurnEvent; leaving does not stop the turn. */
  scope.post('/v1/turns', async (request, reply) => {
    const body = checkBody<UserTurnRequest>('UserTurnRequest', request.body);
    if (!body.ok) return fail(reply, 'invalid_request', body.field);
    const started = await deps.turns.start(tenantOf(request), body.value);
    if (typeof started === 'string') return fail(reply, ...TURN_REFUSALS[started]);
    const stream = openEventStream(reply);
    try {
      await started.run((event) => stream.send(event));
    } catch (err) {
      request.log.error({ err, turnId: started.turnId }, 'turn failed');
    } finally {
      stream.end();
    }
    return reply;
  });

  scope.post('/v1/turns/:id/cancel', (request, reply) =>
    withId(request, reply, (id) => (deps.turns.cancel(tenantOf(request), id) ? reply.code(204).send() : fail(reply, 'not_found'))));
}

function registerConversationRoutes(scope: FastifyInstance, deps: AssistantRoutesDeps): void {
  scope.get('/v1/conversations', async (request) => {
    const list = await deps.conversations.list(tenantOf(request), LIST_LIMIT);
    return list.map((c) => ({
      id: c.id, ...(c.title === null ? {} : { title: c.title }),
      createdAt: c.createdAt.toISOString(), updatedAt: c.updatedAt.toISOString(),
    }) satisfies ConversationSummary);
  });

  scope.get('/v1/conversations/:id/messages', async (request, reply) => {
    const id = idParam(request);
    const messages = id === null ? null : await deps.conversations.messages(tenantOf(request), id, LIST_LIMIT);
    if (messages === null) return fail(reply, 'not_found');
    return messages.map((m) => ({
      id: m.id, conversationId: m.conversationId, role: m.role, text: m.text, createdAt: m.createdAt.toISOString(),
    }) satisfies ConversationMessage);
  });
}

function decided(reply: FastifyReply, result: ApprovalResult): FastifyReply | ReturnType<typeof approvalView> {
  if (result.ok) return approvalView(result.approval);
  return fail(reply, result.refusal === 'not_found' ? 'not_found' : 'conflict');
}

function registerApprovalRoutes(scope: FastifyInstance, deps: AssistantRoutesDeps): void {
  scope.get('/v1/approvals', async (request) =>
    (await deps.approvals.list(tenantOf(request), LIST_LIMIT)).map(approvalView));

  scope.post('/v1/approvals/:id/decision', async (request, reply) => {
    const body = checkBody<ApprovalDecision>('ApprovalDecision', request.body);
    if (!body.ok) return fail(reply, 'invalid_request', body.field);
    const id = idParam(request);
    if (id === null) return fail(reply, 'not_found');
    return decided(reply, await deps.approvals.decide(tenantOf(request), id, body.value));
  });

  scope.post('/v1/approvals/:id/cancel', async (request, reply) =>
    withId(request, reply, async (id) => decided(reply, await deps.approvals.cancel(tenantOf(request), id))));
}
