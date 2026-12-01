import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './config.ts';

describe('loadConfig', () => {
  it('applies defaults that bind to loopback', () => {
    expect(loadConfig({})).toEqual({
      host: '127.0.0.1',
      port: 8787,
      logLevel: 'info',
      readyTimeoutMs: 2000,
    });
  });

  it('reads values from the environment', () => {
    const config = loadConfig({ ASSISTANT_PORT: '9000', ASSISTANT_LOG_LEVEL: 'debug' });
    expect(config.port).toBe(9000);
    expect(config.logLevel).toBe('debug');
  });

  it('names invalid keys without echoing their values', () => {
    const run = () => loadConfig({ ASSISTANT_PORT: 'secret-value-70000', ASSISTANT_LOG_LEVEL: 'loud' });
    expect(run).toThrow(ConfigError);
    try {
      run();
    } catch (err) {
      expect(err).toBeInstanceOf(ConfigError);
      const configError = err as ConfigError;
      expect(configError.invalidKeys).toEqual(['ASSISTANT_PORT', 'ASSISTANT_LOG_LEVEL']);
      expect(configError.message).not.toContain('secret-value');
    }
  });
});
