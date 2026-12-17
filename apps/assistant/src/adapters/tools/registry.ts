// The core's tool registry (ADR 0007): every tool the loop may show a model, with the
// risk class WE assign (never the server's word) and its input schema from the contract.
// A tool absent here is `outbound` (domain/toolPolicy.ts). AM2: every entry has a class.
import { Ajv2020, type ValidateFunction } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { PLANNER_TOOLS_SCHEMA } from '../../contracts/plannerToolsSchema.ts';
import type { RiskClass } from '../../domain/toolPolicy.ts';
import type { ToolDescriptor } from '../../ports/tools.ts';

type Entry = { readonly input: string; readonly risk: RiskClass; readonly description: string };

/** Planner tools (contracts/assistant/planner-tools), served by planner-bridge after AS-F6. */
export const PLANNER_TOOL_REGISTRY: Readonly<Record<string, Entry>> = {
  plan_items_list: { input: 'PlanItemsListInput', risk: 'read', description: 'List plan items planned between two local dates (YYYY-MM-DD), inclusive.' },
  reminders_list: { input: 'RemindersListInput', risk: 'read', description: 'List reminders that fire between two UTC moments.' },
  notes_search: { input: 'NotesSearchInput', risk: 'read', description: "Full-text search over the user's notes." },
  plan_items_create: { input: 'PlanItemsCreateInput', risk: 'reversible', description: 'Create a plan item for a local date (YYYY-MM-DD).' },
  plan_items_move: { input: 'PlanItemsMoveInput', risk: 'reversible', description: 'Plan an existing item for another local date.' },
  plan_items_set_status: { input: 'PlanItemsSetStatusInput', risk: 'reversible', description: 'Set the status of an item; progressPercent only with status partial.' },
  plan_items_rename: { input: 'PlanItemsRenameInput', risk: 'reversible', description: 'Rename an item.' },
  notes_create: { input: 'NotesCreateInput', risk: 'reversible', description: 'Create a note.' },
  reminders_create: { input: 'RemindersCreateInput', risk: 'reversible', description: "Create a reminder at the user's local wall-clock time, YYYY-MM-DDTHH:MM without an offset." },
};

type Defs = Readonly<Record<string, unknown>>;
const DEFS = PLANNER_TOOLS_SCHEMA.$defs as unknown as Defs;
const SCHEMA_ID = PLANNER_TOOLS_SCHEMA.$id;

function inline(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(inline);
  if (node === null || typeof node !== 'object') return node;
  const record = node as Record<string, unknown>;
  const ref = record['$ref'];
  if (typeof ref === 'string' && ref.startsWith('#/$defs/')) return inline(DEFS[ref.slice('#/$defs/'.length)]);
  return Object.fromEntries(Object.entries(record).map(([key, value]) => [key, inline(value)]));
}

/** Descriptors in registry order (stable: part of the cached prompt prefix). */
export function plannerDescriptors(): readonly ToolDescriptor[] {
  return Object.entries(PLANNER_TOOL_REGISTRY).map(([name, entry]) => {
    const { description: _contractNote, ...inputSchema } = inline(DEFS[entry.input]) as Record<string, unknown>;
    void _contractNote;
    return { name, description: entry.description, inputSchema, risk: entry.risk };
  });
}

/** Validators for the planner tools; an unknown tool never validates. */
export function plannerValidator(): (tool: string, input: unknown) => boolean {
  const ajv = new Ajv2020({ strict: true, allErrors: true });
  addFormats.default(ajv);
  ajv.addSchema(PLANNER_TOOLS_SCHEMA);
  const validators = new Map<string, ValidateFunction>();
  for (const [name, entry] of Object.entries(PLANNER_TOOL_REGISTRY)) {
    const validate = ajv.getSchema(`${SCHEMA_ID}#/$defs/${entry.input}`);
    if (!validate) throw new Error(`planner-tools contract has no ${entry.input}`);
    validators.set(name, validate);
  }
  return (tool, input) => validators.get(tool)?.(input) === true;
}
