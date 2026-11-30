// Composition root: the only module that wires adapters into the application layer.
import { buildServer } from './api/server.ts';
import { checkReadiness } from './app/readiness.ts';
import { ConfigError, loadConfig } from './config/config.ts';
import { createLogger } from './log/logger.ts';
import type { ReadinessCheck } from './ports/readiness.ts';

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const logger = createLogger(config.logLevel);
  // AS-F3 adds the PostgreSQL check here.
  const checks: ReadinessCheck[] = [];
  const server = buildServer({
    logger,
    readiness: () => checkReadiness(checks, config.readyTimeoutMs),
  });

  const stop = (signal: NodeJS.Signals): void => {
    logger.info({ signal }, 'shutting down');
    server.close().then(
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

main().catch((err: unknown) => {
  const logger = createLogger('info');
  if (err instanceof ConfigError) logger.fatal({ invalidKeys: err.invalidKeys }, 'invalid configuration');
  else logger.fatal({ err }, 'startup failed');
  process.exitCode = 1;
});
