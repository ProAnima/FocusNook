// Composition root: the only module that wires adapters into the application layer.
//   node dist/main.js                    — serve (applies pending migrations first)
//   node dist/main.js rotate-master-key  — re-wrap tenant keys with the active master key
import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Logger } from 'pino';
import { sha256Hex } from './adapters/crypto/digest.ts';
import { createKeyring } from './adapters/crypto/masterKeys.ts';
import { createLlmProviders } from './adapters/llm/providers.ts';
import { createGuardedFetch, USER_ENDPOINT } from './adapters/net/guardedFetch.ts';
import {
  unfinishedApprovals,
  createPgDatabase,
  failInterruptedTurns,
  createPostgresStore,
  loadMigrations,
  migrate,
  postgresReadiness,
  rewrapTenantKeys,
  type Database,
  type PostgresStore,
} from './adapters/store/postgres/index.ts';
import { createSyncIntrospection } from './adapters/sync/introspection.ts';
import { NO_TOOLS } from './adapters/tools/noTools.ts';
import { registerAssistantRoutes } from './api/assistantRoutes.ts';
import { buildServer } from './api/server.ts';
import { ApprovalFeed } from './app/approvalFeed.ts';
import { resolveModel } from './app/credentials.ts';
import { createDeviceAccess } from './app/deviceAccess.ts';
import { DeviceEventBus } from './app/eventBus.ts';
import { TurnService } from './app/turns.ts';
import { checkReadiness } from './app/readiness.ts';
import { ConfigError, loadConfig, type AssistantConfig } from './config/config.ts';
import { SecretValue } from './domain/secret.ts';
import { createLogger } from './log/logger.ts';

const MIGRATIONS_DIR = new URL('../migrations/', import.meta.url);

async function openDatabase(config: AssistantConfig, logger: Logger): Promise<Database> {
  // The logger's `err` serializer reduces the error to type and code (no message).
  const db = createPgDatabase(config.databaseUrl, (err) => logger.warn({ err }, 'postgres connection dropped'));
  const applied = await migrate(db, await loadMigrations(MIGRATIONS_DIR));
  logger.info({ applied }, 'migrations checked');
  return db;
}

function deviceAccess(config: AssistantConfig, store: PostgresStore) {
  const verifier = createSyncIntrospection({
    baseUrl: config.syncInternalUrl,
    secret: new SecretValue(config.syncInternalSecret),
    timeoutMs: config.readyTimeoutMs,
  });
  return createDeviceAccess({
    verifier,
    tenants: store.tenants,
    now: Date.now,
    cacheTtlMs: config.authCacheTtlMs,
    perClient: { capacity: config.authChecksPerMinute, perMinute: config.authChecksPerMinute },
    perDevice: { capacity: config.rateLimitPerMinute, perMinute: config.rateLimitPerMinute },
  });
}

/** Conversations, turns and approvals (AS-C5). No tools until planner-bridge (AS-F6). */
async function assistantRoutes(config: AssistantConfig, logger: Logger, db: Database, store: PostgresStore) {
  const guard = { policy: USER_ENDPOINT };
  const llm = createLlmProviders({ userEndpointFetch: createGuardedFetch(guard), userEndpointGuard: guard, maxRetries: 0, timeoutMs: 60_000 });
  const credentials = { credentials: store.credentials, modelProfiles: store.modelProfiles, llm, auditLog: store.auditLog };
  const bus = new DeviceEventBus();
  const approvals = new ApprovalFeed({
    store: store.approvals, audit: store.auditLog, sha256Hex, now: () => new Date(), tools: () => NO_TOOLS, bus,
    setTimer: (run, ms) => void setTimeout(() => void run(), ms).unref(),
    onError: (err, approvalId) => logger.error({ err, approvalId }, 'approval run failed'),
    onAuditError: (err, approvalId) => logger.error({ err, approvalId }, 'approval audit write failed'),
  });
  const turns = new TurnService({
    conversations: store.conversations, resolveModel: (tenantId) => resolveModel(credentials, tenantId, 'chat'),
    tools: () => NO_TOOLS, rules: () => Promise.resolve([]), approvals, usage: store.usageLedger,
    dailyTokenQuota: config.dailyTokenQuota, now: () => new Date(),
    marker: () => randomBytes(8).toString('hex'), sleep: (ms, signal) => sleep(ms, undefined, { signal }),
  });
  const interrupted = await failInterruptedTurns(db, new Date());
  const unfinished = await unfinishedApprovals(db);
  await approvals.resume(unfinished);
  logger.info({ interruptedTurns: interrupted, resumedApprovals: unfinished.length }, 'assistant state recovered');
  return (scope: Parameters<typeof registerAssistantRoutes>[0]) =>
    registerAssistantRoutes(scope, {
      turns, approvals, bus, conversations: store.conversations, eventStreamLifetimeMs: config.authCacheTtlMs,
    });
}

async function serve(config: AssistantConfig, logger: Logger, db: Database): Promise<void> {
  const store = createPostgresStore(db, createKeyring(config.masterKeys, config.masterKeyId));
  const checks = [postgresReadiness(db)];
  const server = buildServer({
    logger,
    readiness: () => checkReadiness(checks, config.readyTimeoutMs),
    access: deviceAccess(config, store),
    trustedProxies: config.trustedProxies,
    deviceRoutes: [await assistantRoutes(config, logger, db, store)],
  });

  const stop = (signal: NodeJS.Signals): void => {
    logger.info({ signal }, 'shutting down');
    server
      .close()
      .then(() => db.close())
      .then(
        () => logger.info('stopped'),
        (err: unknown) => {
          logger.error({ err }, 'shutdown failed');
          process.exitCode = 1;
        },
      );
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);

  await server.listen({ host: config.host, port: config.port });
}

async function rotateMasterKey(config: AssistantConfig, logger: Logger, db: Database): Promise<void> {
  try {
    const keyring = createKeyring(config.masterKeys, config.masterKeyId);
    const rewrapped = await rewrapTenantKeys(db, keyring);
    logger.info({ rewrapped, activeKeyId: keyring.activeId }, 'tenant keys re-wrapped');
  } finally {
    await db.close();
  }
}

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const logger = createLogger(config.logLevel);
  const command = process.argv[2] ?? 'serve';
  if (command !== 'serve' && command !== 'rotate-master-key') {
    logger.fatal({ command }, 'unknown command');
    process.exitCode = 2;
    return;
  }
  const db = await openDatabase(config, logger);
  if (command === 'rotate-master-key') await rotateMasterKey(config, logger, db);
  else await serve(config, logger, db);
}

main().catch((err: unknown) => {
  const logger = createLogger('info');
  if (err instanceof ConfigError) logger.fatal({ invalidKeys: err.invalidKeys }, 'invalid configuration');
  else logger.fatal({ err }, 'startup failed');
  process.exitCode = 1;
});
