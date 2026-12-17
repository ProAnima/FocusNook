// Contract tests, TypeScript side (AS-F2, ADR 0010): the committed types are exactly what
// the schemas generate, and the shared fixtures in contracts/assistant/fixtures validate
// (or, under invalid/, fail) against the schemas. The Rust side reads the same fixtures
// (contracts/assistant/rust/tests/fixtures.rs).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { describe, expect, it } from 'vitest';
import { CONTRACTS_DIR, generate, generateSchemaModule, OUTPUT_DIR, SCHEMA_TARGETS, TARGETS } from '../../scripts/contractsCodegen.ts';

const GROUPS = { api: TARGETS[0].schema, 'planner-tools': TARGETS[1].schema } as const;
type Group = keyof typeof GROUPS;

type Schema = { $id: string; $defs: Record<string, unknown> };

function readJson(url: URL): unknown {
  return JSON.parse(readFileSync(url, 'utf8')) as unknown;
}

function schemaOf(group: Group): Schema {
  return readJson(new URL(GROUPS[group], CONTRACTS_DIR)) as Schema;
}

function validator() {
  const ajv = new Ajv2020({ strict: true, allErrors: true });
  addFormats.default(ajv);
  for (const group of Object.keys(GROUPS) as Group[]) ajv.addSchema(schemaOf(group));
  return ajv;
}

/** JSON files of a directory, recursively when asked. */
function jsonFiles(dir: URL, recursive: boolean): URL[] {
  return readdirSync(dir).flatMap((name) => {
    const entry = new URL(name, dir);
    if (statSync(entry).isDirectory()) return recursive ? jsonFiles(new URL(`${name}/`, dir), true) : [];
    return name.endsWith('.json') ? [entry] : [];
  });
}

function fixtureTypes(group: Group): string[] {
  const dir = new URL(`fixtures/${group}/`, CONTRACTS_DIR);
  return readdirSync(dir).filter((name) => statSync(new URL(name, dir)).isDirectory());
}

describe('generated contract types', () => {
  it.each(TARGETS)('$output is what $schema generates (run npm run contracts:generate)', async (target) => {
    const committed = readFileSync(new URL(target.output, OUTPUT_DIR), 'utf8').replaceAll('\r\n', '\n');
    expect(committed).toBe(await generate(target));
  });

  it.each(SCHEMA_TARGETS)('$output embeds $schema (run npm run contracts:generate)', async (target) => {
    const committed = readFileSync(new URL(target.output, OUTPUT_DIR), 'utf8').replaceAll('\r\n', '\n');
    expect(committed).toBe(await generateSchemaModule(target));
  });
});

describe.each(Object.keys(GROUPS) as Group[])('fixtures: %s', (group) => {
  const ajv = validator();
  const schema = schemaOf(group);

  it('every fixture directory names a schema definition', () => {
    const unknown = fixtureTypes(group).filter((name) => !(name in schema.$defs));
    expect(unknown).toEqual([]);
  });

  it.each(fixtureTypes(group))('%s: valid fixtures pass, invalid ones fail', (type) => {
    const validate = ajv.getSchema(`${schema.$id}#/$defs/${type}`);
    if (!validate) throw new Error(`no schema for ${type}`);
    const dir = new URL(`fixtures/${group}/${type}/`, CONTRACTS_DIR);
    const valid = jsonFiles(dir, false);
    expect(valid.length).toBeGreaterThan(0);
    for (const file of valid) {
      expect({ file: file.pathname, ok: validate(readJson(file)), errors: validate.errors ?? null }).toMatchObject({ ok: true });
    }
    const invalidDir = new URL('invalid/', dir);
    const invalid = (() => {
      try {
        return jsonFiles(invalidDir, true);
      } catch {
        return []; // expected: not every type has invalid cases
      }
    })();
    for (const file of invalid) expect({ file: file.pathname, ok: validate(readJson(file)) }).toEqual({ file: file.pathname, ok: false });
  });
});
