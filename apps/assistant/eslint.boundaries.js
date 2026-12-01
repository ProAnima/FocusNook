// Layer boundaries of the assistant core (docs/assistant-architecture.md §5).
// Kept separate from eslint.config.js so test/architecture/layers.test.ts lints probe
// imports against exactly these rules.
//
//   domain  — pure rules, imports nothing (no packages, no other layer)
//   ports   — interfaces; may use domain types
//   app     — use cases; domain + ports only
//   adapters— implement ports; never app or the entry layers
//   api, workers, voice — entry layers; call app only
//   config, log — infrastructure helpers used by the composition root (src/main.ts)
//   contracts — types generated from contracts/assistant (ADR 0010); import nothing
// Provider SDKs are allowed only in their own adapter (or entry layer for transports).

const ALL_LAYERS = ['domain', 'ports', 'app', 'adapters', 'api', 'workers', 'voice', 'config', 'log', 'contracts'];

const FORBIDDEN_LAYERS = {
  domain: ALL_LAYERS.filter((layer) => layer !== 'domain'),
  ports: ['app', 'adapters', 'api', 'workers', 'voice', 'config', 'log'],
  app: ['adapters', 'api', 'workers', 'voice', 'config', 'log'],
  adapters: ['app', 'api', 'workers', 'voice'],
  api: ['domain', 'ports', 'adapters', 'workers', 'voice', 'config'],
  workers: ['domain', 'ports', 'adapters', 'api', 'voice', 'config'],
  voice: ['domain', 'ports', 'adapters', 'api', 'workers', 'config'],
  config: ALL_LAYERS.filter((layer) => layer !== 'config'),
  log: ALL_LAYERS.filter((layer) => !['log', 'config'].includes(layer)),
  contracts: ALL_LAYERS.filter((layer) => layer !== 'contracts'),
};

// Package → the only directories (under src/) allowed to import it.
const PACKAGE_HOMES = {
  '@anthropic-ai/sdk': ['adapters/llm'],
  openai: ['adapters/llm'],
  pg: ['adapters/store'],
  'pg-boss': ['adapters/queue'],
  '@modelcontextprotocol/sdk': ['adapters/tools'],
  '@livekit/agents': ['voice'],
  'livekit-server-sdk': ['adapters/voice', 'voice'],
  fastify: ['api'],
  pino: ['log'],
  // HTTP with a pinned, checked DNS lookup: the SSRF guard (adapters/net/guardedFetch.ts).
  undici: ['adapters/net'],
  // Test-only in-memory PostgreSQL (test/support/database.ts): never in src/.
  '@electric-sql/pglite': [],
};

// Sub-directories with their own package allowances, most specific last.
const ZONES = [
  ...Object.keys(FORBIDDEN_LAYERS).map((layer) => ({ dir: layer, layer })),
  { dir: 'adapters/llm', layer: 'adapters' },
  { dir: 'adapters/store', layer: 'adapters' },
  { dir: 'adapters/queue', layer: 'adapters' },
  { dir: 'adapters/tools', layer: 'adapters' },
  { dir: 'adapters/voice', layer: 'adapters' },
  { dir: 'adapters/net', layer: 'adapters' },
];

function layerPattern(layers) {
  return {
    regex: `(^|/)(${layers.join('|')})/`,
    message: 'Layer boundary: see the layer table in apps/assistant/AGENTS.md.',
  };
}

function packagePatterns(dir, layer) {
  if (layer === 'domain') {
    return [{ regex: '^[^.]', message: 'domain is pure: no packages, Node built-ins or I/O.' }];
  }
  return Object.entries(PACKAGE_HOMES)
    .filter(([, homes]) => !homes.includes(dir))
    .map(([name, homes]) => ({
      group: [name, `${name}/*`],
      message:
        homes.length === 0
          ? `${name} is for tests only (test/support).`
          : `${name} is allowed only in src/${homes.join(', src/')}.`,
    }));
}

/** @type {import('eslint').Linter.Config[]} */
export const boundaries = ZONES.map(({ dir, layer }) => ({
  files: [`src/${dir}/**/*.ts`],
  ignores: ['src/**/*.test.ts'],
  rules: {
    'no-restricted-imports': [
      'error',
      { patterns: [layerPattern(FORBIDDEN_LAYERS[layer]), ...packagePatterns(dir, layer)] },
    ],
  },
}));
