// Planner tools for the certification run, straight from the AS-F2 contract
// (contracts/assistant/planner-tools): the same schemas the bridge will serve, with
// internal $refs inlined (providers want self-contained schemas), plus input validation.
import { readFileSync } from 'node:fs';
import { Ajv2020, type ValidateFunction } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import type { LlmToolSpec } from '../src/ports/llm.ts';

type Schema = { $id: string; $defs: Record<string, Record<string, unknown>> };

const SCHEMA_URL = new URL('../../../contracts/assistant/planner-tools/planner-tools.schema.json', import.meta.url);
const schema = JSON.parse(readFileSync(SCHEMA_URL, 'utf8')) as Schema;

/** Tool name → its input definition and what the model is told about it. */
const TOOLS: Record<string, { input: string; description: string }> = {
  plan_items_list: { input: 'PlanItemsListInput', description: 'List plan items planned between two dates (inclusive).' },
  plan_items_create: { input: 'PlanItemsCreateInput', description: 'Create a plan item for a date.' },
  plan_items_move: { input: 'PlanItemsMoveInput', description: 'Plan an existing item for another date.' },
  plan_items_set_status: { input: 'PlanItemsSetStatusInput', description: 'Set the status of an item; progressPercent only with status partial.' },
  plan_items_rename: { input: 'PlanItemsRenameInput', description: 'Rename an item.' },
  notes_search: { input: 'NotesSearchInput', description: 'Full-text search over the user\'s notes.' },
  notes_create: { input: 'NotesCreateInput', description: 'Create a note.' },
  reminders_list: { input: 'RemindersListInput', description: 'List reminders that fire between two UTC moments.' },
  reminders_create: { input: 'RemindersCreateInput', description: "Create a reminder at the user's local wall-clock time, YYYY-MM-DDTHH:MM without an offset." },
};

export const MUTATING_TOOLS: ReadonlySet<string> = new Set([
  'plan_items_create', 'plan_items_move', 'plan_items_set_status', 'plan_items_rename', 'notes_create', 'reminders_create',
]);

function inline(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(inline);
  if (node === null || typeof node !== 'object') return node;
  const record = node as Record<string, unknown>;
  const ref = record['$ref'];
  if (typeof ref === 'string' && ref.startsWith('#/$defs/')) return inline(schema.$defs[ref.slice('#/$defs/'.length)]);
  return Object.fromEntries(Object.entries(record).map(([key, value]) => [key, inline(value)]));
}

export const PLANNER_TOOLS: readonly LlmToolSpec[] = Object.entries(TOOLS).map(([name, tool]) => {
  const { description: _ignored, ...input } = inline(schema.$defs[tool.input]) as Record<string, unknown>;
  void _ignored;
  return { name, description: tool.description, inputSchema: input };
});

const ajv = new Ajv2020({ strict: true, allErrors: true });
addFormats.default(ajv);
ajv.addSchema(schema);
const validators = new Map<string, ValidateFunction>(
  Object.entries(TOOLS).map(([name, tool]) => {
    const validate = ajv.getSchema(`${schema.$id}#/$defs/${tool.input}`);
    if (!validate) throw new Error(`no schema for ${tool.input}`);
    return [name, validate];
  }),
);

/** What the agent loop (AS-C3) will do before running a call: validate against the contract. */
export function inputIsValid(tool: string, input: unknown): boolean {
  const validate = validators.get(tool);
  return validate !== undefined && validate(input) === true;
}
