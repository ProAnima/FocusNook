// AM6: user content and secrets never reach the log output.
import { describe, expect, it } from 'vitest';
import { createLogger, safeError } from './logger.ts';

const SECRETS = {
  text: 'Позвонить маме в 18:00',
  subject: 'Секретный проект',
  email: 'person@example.com',
  token: 'tok_live_0123456789',
  body: 'Тело письма с подробностями',
  apiKey: 'sk-test-abcdef',
  authorization: 'Bearer eyJhbGciOi',
  databaseUrl: 'postgres://assistant:hunter2@db/assistant',
  masterKeys: 'k1:AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=',
};

function capture(): { lines: string[]; stream: { write(chunk: string): void } } {
  const lines: string[] = [];
  return { lines, stream: { write: (chunk: string) => void lines.push(chunk) } };
}

describe('logger redaction', () => {
  it('redacts content fields at the top, second and third level', () => {
    const { lines, stream } = capture();
    const logger = createLogger('info', stream);
    logger.info({ taskId: 'task-uuid-1', ...SECRETS }, 'top');
    logger.info({ tenantId: 'tenant-uuid-2', message: { ...SECRETS } }, 'nested');
    logger.info({ req: { headers: { ...SECRETS } } }, 'deep');
    const output = lines.join('');
    for (const value of Object.values(SECRETS)) expect(output).not.toContain(value);
    expect(output).toContain('task-uuid-1');
    expect(output).toContain('tenant-uuid-2');
  });

  it('logs errors as type and code only, never the message', () => {
    const { lines, stream } = capture();
    const logger = createLogger('info', stream);
    const parseError = Object.assign(new SyntaxError(`Unexpected token in "${SECRETS.text}"`), {
      code: 'E_PARSE',
    });
    logger.error({ err: parseError }, 'failed');
    const output = lines.join('');
    expect(output).not.toContain(SECRETS.text);
    expect(output).toContain('SyntaxError');
    expect(output).toContain('E_PARSE');
  });

  it('describes non-error values by type', () => {
    expect(safeError('raw string with content')).toEqual({ type: 'string' });
  });
});
