// Draining an LlmProvider stream in tests.
import { LlmError, type LlmProvider, type LlmRequest, type LlmTurn } from '../../src/ports/llm.ts';

export async function collectTurn(provider: LlmProvider, request: LlmRequest): Promise<{ deltas: string[]; turn: LlmTurn }> {
  const deltas: string[] = [];
  let turn: LlmTurn | undefined;
  for await (const event of provider.stream(request)) {
    if (event.type === 'text_delta') deltas.push(event.text);
    else turn = event.turn;
  }
  if (!turn) throw new Error('no turn_complete');
  return { deltas, turn };
}

export async function llmFailure(run: Promise<unknown>): Promise<LlmError> {
  try {
    await run;
  } catch (err) {
    if (err instanceof LlmError) return err;
    throw err;
  }
  throw new Error('expected an LlmError');
}

export const MOVE_ITEM_TOOL = {
  name: 'planner_move_item',
  description: 'Move a plan item to another date',
  inputSchema: { type: 'object', properties: { item_id: { type: 'string' } }, required: ['item_id'] },
} as const;
