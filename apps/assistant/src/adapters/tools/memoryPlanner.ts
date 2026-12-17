// An in-memory planner behind the planner tools: for loop tests, the live smoke run and
// local development until planner-bridge (AS-F6) serves the real data. Same contract,
// same validation; state lives only in this object.
import type { NoteMatch, PlanItem, Reminder } from '../../contracts/plannerTools.ts';
import type { ToolDescriptor, ToolHost, ToolResult } from '../../ports/tools.ts';
import { plannerDescriptors, plannerValidator } from './registry.ts';

export type MemoryPlannerSeed = {
  readonly items?: readonly PlanItem[];
  readonly notes?: readonly (NoteMatch & { readonly body?: string })[];
  readonly reminders?: readonly Reminder[];
  /** Offset of the person's zone from UTC, minutes; converts `triggerAtLocal`. */
  readonly utcOffsetMinutes?: number;
};

type Input = Record<string, unknown>;

export class MemoryPlanner implements ToolHost {
  readonly items: PlanItem[];
  readonly notes: (NoteMatch & { body?: string })[];
  readonly reminders: Reminder[];
  readonly calls: { tool: string; input: unknown }[] = [];
  readonly #offset: number;
  readonly #descriptors = plannerDescriptors();
  readonly #validate = plannerValidator();
  #next = 1;

  constructor(seed: MemoryPlannerSeed = {}) {
    this.items = [...(seed.items ?? [])];
    this.notes = [...(seed.notes ?? [])];
    this.reminders = [...(seed.reminders ?? [])];
    this.#offset = seed.utcOffsetMinutes ?? 0;
  }

  descriptors(): readonly ToolDescriptor[] {
    return this.#descriptors;
  }

  validate(tool: string, input: unknown): boolean {
    return this.#validate(tool, input);
  }

  call(tool: string, input: unknown, signal: AbortSignal): Promise<ToolResult> {
    if (signal.aborted) return Promise.resolve({ ok: false, code: 'cancelled' });
    this.calls.push({ tool, input });
    const value = this.#run(tool, input as Input);
    return Promise.resolve(value === undefined ? { ok: false, code: 'not_found' } : { ok: true, content: JSON.stringify(value) });
  }

  #run(tool: string, input: Input): unknown {
    switch (tool) {
      case 'plan_items_list':
        return { items: this.items.filter((i) => i.planDate >= String(input['from']) && i.planDate <= String(input['to'])) };
      case 'plan_items_create': return { item: this.#addItem(input) };
      case 'plan_items_move': return this.#patchItem(input, { planDate: String(input['planDate']) });
      case 'plan_items_rename': return this.#patchItem(input, { title: String(input['title']) });
      case 'plan_items_set_status': return this.#setStatus(input);
      case 'notes_search': return { notes: this.#search(String(input['query'])) };
      case 'notes_create': return { noteId: this.#addNote(input) };
      case 'reminders_list': return { reminders: this.#remindersBetween(String(input['from']), String(input['to'])) };
      case 'reminders_create': return { reminder: this.#addReminder(input) };
      default: return undefined;
    }
  }

  #id(prefix: string): string {
    return `${prefix}-${this.#next++}`;
  }

  #addItem(input: Input): PlanItem {
    const item: PlanItem = {
      id: this.#id('item'), title: String(input['title']), status: 'open', progressPercent: null,
      planDate: String(input['planDate']), isLongRunning: input['isLongRunning'] === true,
    };
    this.items.push(item);
    return item;
  }

  #patchItem(input: Input, patch: Partial<PlanItem>): { item: PlanItem } | undefined {
    const index = this.items.findIndex((i) => i.id === input['itemId']);
    if (index < 0) return undefined;
    const item = { ...this.items[index]!, ...patch };
    this.items[index] = item;
    return { item };
  }

  #setStatus(input: Input): { item: PlanItem } | undefined {
    const status = input['status'] as PlanItem['status'];
    const progress = status === 'partial' && typeof input['progressPercent'] === 'number' ? input['progressPercent'] : null;
    return this.#patchItem(input, { status, progressPercent: progress });
  }

  #search(query: string): NoteMatch[] {
    const needle = query.toLowerCase();
    return this.notes
      .filter((n) => `${n.title ?? ''}\n${n.snippet}\n${n.body ?? ''}`.toLowerCase().includes(needle))
      .map(({ id, title, snippet }) => ({ id, title, snippet }));
  }

  #addNote(input: Input): string {
    const id = this.#id('note');
    const body = String(input['body']);
    this.notes.push({ id, title: typeof input['title'] === 'string' ? input['title'] : null, snippet: body.slice(0, 200), body });
    return id;
  }

  #remindersBetween(from: string, to: string): Reminder[] {
    const [start, end] = [Date.parse(from), Date.parse(to)];
    return this.reminders.filter((r) => Date.parse(r.triggerAtUtc) >= start && Date.parse(r.triggerAtUtc) <= end);
  }

  #addReminder(input: Input): Reminder {
    const local = Date.parse(`${String(input['triggerAtLocal'])}:00Z`);
    const reminder: Reminder = {
      id: this.#id('rem'), title: String(input['title']), status: 'scheduled',
      triggerAtUtc: new Date(local - this.#offset * 60_000).toISOString(),
    };
    this.reminders.push(reminder);
    return reminder;
  }
}
