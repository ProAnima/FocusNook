// The assistant's own API (AS-C5), behind device authentication (deviceAuth.ts):
// conversations, the turn stream, the approval feed and the device event stream.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ApprovalFeed } from '../app/approvalFeed.ts';
import { approvalView, type ApprovalResult } from '../app/approvals.ts';
import type { DeviceSession } from '../app/deviceAccess.ts';
import type { DeviceEventBus } from '../app/eventBus.ts';
import type { ConversationReader, TurnRefusal, TurnService } from '../app/turns.ts';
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
};

const LIST_LIMIT = 100;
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

function idParam(request: FastifyRequest): string {
  return (request.params as { id?: string }).id ?? '';
}

export function registerAssistantRoutes(scope: FastifyInstance, deps: AssistantRoutesDeps): void {
  registerTurnRoutes(scope, deps);
  registerConversationRoutes(scope, deps);
  registerApprovalRoutes(scope, deps);
  scope.get('/v1/events', (request, reply) => {
    const stream = openEventStream(reply);
    const unsubscribe = deps.bus.subscribe(tenantOf(request), (event) => stream.send(event));
    stream.onClose(unsubscribe);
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
    deps.turns.cancel(tenantOf(request), idParam(request)) ? reply.code(204).send() : fail(reply, 'not_found'));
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
    const messages = await deps.conversations.messages(tenantOf(request), idParam(request), LIST_LIMIT);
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
    return decided(reply, await deps.approvals.decide(tenantOf(request), idParam(request), body.value));
  });

  scope.post('/v1/approvals/:id/cancel', async (request, reply) =>
    decided(reply, await deps.approvals.cancel(tenantOf(request), idParam(request))));
}
