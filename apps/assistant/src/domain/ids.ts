// Identifiers on the wire: a UUID in canonical lower-case form, the `Id` of the contract.
// One spelling per id, so an id compares equal wherever it is used as a key.
const CANONICAL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function isCanonicalId(value: string): boolean {
  return CANONICAL_ID.test(value);
}
