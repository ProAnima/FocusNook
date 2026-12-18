// GENERATED from contracts/assistant/planner-tools/planner-tools.schema.json — do not edit.
// Regenerate: npm run contracts:generate (apps/assistant). ADR 0010.
/* eslint-disable */

/**
 * This interface was referenced by `FocusNookPlannerToolsPlannerBridgeMCP`'s JSON-Schema
 * via the `definition` "ItemId".
 */
export type ItemId = string;
/**
 * Calendar date in the user's time zone.
 *
 * This interface was referenced by `FocusNookPlannerToolsPlannerBridgeMCP`'s JSON-Schema
 * via the `definition` "LocalDate".
 */
export type LocalDate = string;
/**
 * This interface was referenced by `FocusNookPlannerToolsPlannerBridgeMCP`'s JSON-Schema
 * via the `definition` "UtcTimestamp".
 */
export type UtcTimestamp = string;
/**
 * Wall-clock time in the user's time zone, without an offset: YYYY-MM-DDTHH:MM. The planner converts it to UTC; the model never does.
 *
 * This interface was referenced by `FocusNookPlannerToolsPlannerBridgeMCP`'s JSON-Schema
 * via the `definition` "LocalDateTime".
 */
export type LocalDateTime = string;
/**
 * This interface was referenced by `FocusNookPlannerToolsPlannerBridgeMCP`'s JSON-Schema
 * via the `definition` "PlanItemStatus".
 */
export type PlanItemStatus = 'open' | 'done' | 'partial' | 'deferred';

/**
 * Inputs and outputs of the planner MCP tools served by crates/planner-bridge (ADR 0005). Tool names use underscores, not dots: model providers accept only [a-zA-Z0-9_-] in tool names. Source of truth for the TypeScript and Rust types (docs/adr/0010-assistant-contract-codegen.md).
 */
export interface FocusNookPlannerToolsPlannerBridgeMCP {}
/**
 * This interface was referenced by `FocusNookPlannerToolsPlannerBridgeMCP`'s JSON-Schema
 * via the `definition` "PlanItem".
 */
export interface PlanItem {
  id: ItemId;
  title: string;
  status: PlanItemStatus;
  progressPercent: number | null;
  planDate: LocalDate;
  isLongRunning: boolean;
}
/**
 * This interface was referenced by `FocusNookPlannerToolsPlannerBridgeMCP`'s JSON-Schema
 * via the `definition` "PlanItemResult".
 */
export interface PlanItemResult {
  item: PlanItem;
}
/**
 * plan_items_list (read): items planned between two dates, inclusive.
 *
 * This interface was referenced by `FocusNookPlannerToolsPlannerBridgeMCP`'s JSON-Schema
 * via the `definition` "PlanItemsListInput".
 */
export interface PlanItemsListInput {
  from: LocalDate;
  to: LocalDate;
}
/**
 * This interface was referenced by `FocusNookPlannerToolsPlannerBridgeMCP`'s JSON-Schema
 * via the `definition` "PlanItemsListOutput".
 */
export interface PlanItemsListOutput {
  /**
   * @maxItems 1000
   */
  items: PlanItem[];
}
/**
 * plan_items_create (reversible).
 *
 * This interface was referenced by `FocusNookPlannerToolsPlannerBridgeMCP`'s JSON-Schema
 * via the `definition` "PlanItemsCreateInput".
 */
export interface PlanItemsCreateInput {
  title: string;
  planDate: LocalDate;
  isLongRunning?: boolean;
}
/**
 * plan_items_move (reversible): plan an item for another date.
 *
 * This interface was referenced by `FocusNookPlannerToolsPlannerBridgeMCP`'s JSON-Schema
 * via the `definition` "PlanItemsMoveInput".
 */
export interface PlanItemsMoveInput {
  itemId: ItemId;
  planDate: LocalDate;
}
/**
 * plan_items_set_status (reversible). progressPercent only with status partial.
 *
 * This interface was referenced by `FocusNookPlannerToolsPlannerBridgeMCP`'s JSON-Schema
 * via the `definition` "PlanItemsSetStatusInput".
 */
export interface PlanItemsSetStatusInput {
  itemId: ItemId;
  status: PlanItemStatus;
  progressPercent?: number;
}
/**
 * plan_items_rename (reversible).
 *
 * This interface was referenced by `FocusNookPlannerToolsPlannerBridgeMCP`'s JSON-Schema
 * via the `definition` "PlanItemsRenameInput".
 */
export interface PlanItemsRenameInput {
  itemId: ItemId;
  title: string;
}
/**
 * notes_search (read).
 *
 * This interface was referenced by `FocusNookPlannerToolsPlannerBridgeMCP`'s JSON-Schema
 * via the `definition` "NotesSearchInput".
 */
export interface NotesSearchInput {
  query: string;
  limit?: number;
}
/**
 * This interface was referenced by `FocusNookPlannerToolsPlannerBridgeMCP`'s JSON-Schema
 * via the `definition` "NoteMatch".
 */
export interface NoteMatch {
  id: ItemId;
  title: string | null;
  snippet: string;
}
/**
 * This interface was referenced by `FocusNookPlannerToolsPlannerBridgeMCP`'s JSON-Schema
 * via the `definition` "NotesSearchOutput".
 */
export interface NotesSearchOutput {
  /**
   * @maxItems 50
   */
  notes: NoteMatch[];
}
/**
 * notes_create (reversible).
 *
 * This interface was referenced by `FocusNookPlannerToolsPlannerBridgeMCP`'s JSON-Schema
 * via the `definition` "NotesCreateInput".
 */
export interface NotesCreateInput {
  title?: string;
  body: string;
}
/**
 * This interface was referenced by `FocusNookPlannerToolsPlannerBridgeMCP`'s JSON-Schema
 * via the `definition` "NotesCreateOutput".
 */
export interface NotesCreateOutput {
  noteId: ItemId;
}
/**
 * This interface was referenced by `FocusNookPlannerToolsPlannerBridgeMCP`'s JSON-Schema
 * via the `definition` "Reminder".
 */
export interface Reminder {
  id: ItemId;
  title: string;
  triggerAtUtc: UtcTimestamp;
  /**
   * As the planner stores it (e.g. pending, fired, dismissed).
   */
  status: string;
}
/**
 * reminders_list (read): reminders that fire between two moments.
 *
 * This interface was referenced by `FocusNookPlannerToolsPlannerBridgeMCP`'s JSON-Schema
 * via the `definition` "RemindersListInput".
 */
export interface RemindersListInput {
  from: UtcTimestamp;
  to: UtcTimestamp;
}
/**
 * This interface was referenced by `FocusNookPlannerToolsPlannerBridgeMCP`'s JSON-Schema
 * via the `definition` "RemindersListOutput".
 */
export interface RemindersListOutput {
  /**
   * @maxItems 1000
   */
  reminders: Reminder[];
}
/**
 * reminders_create (reversible). The time is local to the user; see LocalDateTime.
 *
 * This interface was referenced by `FocusNookPlannerToolsPlannerBridgeMCP`'s JSON-Schema
 * via the `definition` "RemindersCreateInput".
 */
export interface RemindersCreateInput {
  title: string;
  triggerAtLocal: LocalDateTime;
}
/**
 * This interface was referenced by `FocusNookPlannerToolsPlannerBridgeMCP`'s JSON-Schema
 * via the `definition` "ReminderResult".
 */
export interface ReminderResult {
  reminder: Reminder;
}
