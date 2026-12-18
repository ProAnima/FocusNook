// TypeScript types from the JSON Schemas in contracts/assistant (ADR 0010). Used by
// scripts/generate-contracts.ts (writes the files) and by src/contracts/contracts.test.ts
// (fails when the committed files are not what the schemas produce).
import { readFile } from 'node:fs/promises';
import { compile } from 'json-schema-to-typescript';

export const CONTRACTS_DIR = new URL('../../../contracts/assistant/', import.meta.url);
export const OUTPUT_DIR = new URL('../src/contracts/', import.meta.url);

/** Schema (relative to contracts/assistant) → generated file (relative to src/contracts). */
export const TARGETS = [
  { schema: 'api/assistant-api.schema.json', output: 'assistantApi.ts' },
  { schema: 'planner-tools/planner-tools.schema.json', output: 'plannerTools.ts' },
] as const;

const BANNER = (schema: string): string =>
  `// GENERATED from contracts/assistant/${schema} — do not edit.\n` +
  '// Regenerate: npm run contracts:generate (apps/assistant). ADR 0010.\n/* eslint-disable */';

export async function generate(target: (typeof TARGETS)[number]): Promise<string> {
  const schema = JSON.parse(await readFile(new URL(target.schema, CONTRACTS_DIR), 'utf8')) as Record<string, unknown>;
  // The root only holds $defs: emit every definition, not a root type.
  const { $defs, ...root } = schema;
  const code = await compile({ ...root, type: 'object', properties: {}, additionalProperties: false, $defs }, '__Root', {
    bannerComment: BANNER(target.schema),
    unreachableDefinitions: true,
    additionalProperties: false,
    strictIndexSignatures: true,
    format: true,
    style: { singleQuote: true, printWidth: 120 },
  });
  // Drop the empty root interface; keep the definitions.
  return code.replace(/export interface __Root \{\}\n?/, '');
}

/** Schemas the core needs at run time (tool input validation), embedded as modules. */
export const SCHEMA_TARGETS = [
  { schema: 'planner-tools/planner-tools.schema.json', output: 'plannerToolsSchema.ts', name: 'PLANNER_TOOLS_SCHEMA' },
  { schema: 'api/assistant-api.schema.json', output: 'assistantApiSchema.ts', name: 'ASSISTANT_API_SCHEMA' },
] as const;

export async function generateSchemaModule(target: (typeof SCHEMA_TARGETS)[number]): Promise<string> {
  const schema = JSON.parse(await readFile(new URL(target.schema, CONTRACTS_DIR), 'utf8')) as unknown;
  return `${BANNER(target.schema)}\n\nexport const ${target.name} = ${JSON.stringify(schema, null, 2)} as const;\n`;
}
