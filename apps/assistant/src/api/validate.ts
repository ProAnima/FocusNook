// Request bodies are checked against the contract schema (contracts/assistant/api) before
// any handler sees them; a failure names the field, never echoes the value.
import { Ajv2020, type ValidateFunction } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { ASSISTANT_API_SCHEMA } from '../contracts/assistantApiSchema.ts';

const ajv = new Ajv2020({ strict: true, allErrors: false });
addFormats.default(ajv);
ajv.addSchema(ASSISTANT_API_SCHEMA);

const cache = new Map<string, ValidateFunction>();

function validatorOf(type: string): ValidateFunction {
  let validate = cache.get(type);
  if (!validate) {
    validate = ajv.getSchema(`${ASSISTANT_API_SCHEMA.$id}#/$defs/${type}`);
    if (!validate) throw new Error(`no contract type ${type}`);
    cache.set(type, validate);
  }
  return validate;
}

export type Checked<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly field: string };

export function checkBody<T>(type: string, body: unknown): Checked<T> {
  const validate = validatorOf(type);
  if (validate(body)) return { ok: true, value: body as T };
  const error = validate.errors?.[0];
  const missing = error?.params && 'missingProperty' in error.params ? String(error.params['missingProperty']) : '';
  const field = (error?.instancePath ?? '').replace(/^\//u, '') || missing || 'body';
  return { ok: false, field: field.slice(0, 100) };
}
