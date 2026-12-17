// The tool host of a server without planner-bridge (until AS-F6): the assistant can talk
// but has nothing to call. Tests and the live smoke use MemoryPlanner instead.
import type { ToolDescriptor, ToolHost, ToolResult } from '../../ports/tools.ts';

export const NO_TOOLS: ToolHost = {
  descriptors: (): readonly ToolDescriptor[] => [],
  validate: () => false,
  call: (): Promise<ToolResult> => Promise.resolve({ ok: false, code: 'unknown_tool' }),
};
