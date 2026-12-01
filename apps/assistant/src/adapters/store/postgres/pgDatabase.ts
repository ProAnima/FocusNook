// node-postgres implementation of Database, plus the /readyz check.
import pg from 'pg';
import type { ReadinessCheck } from '../../../ports/readiness.ts';
import type { Database, Row, SqlClient } from './database.ts';

function clientOf(connection: pg.PoolClient): SqlClient {
  return {
    async query<R extends Row = Row>(sql: string, params: readonly unknown[] = []) {
      const result = await connection.query<R>(sql, [...params]);
      return result.rows;
    },
    async exec(sql: string) {
      await connection.query(sql);
    },
  };
}

/** `onIdleError`: a pooled connection dropped while idle; without a handler it would crash the process. */
export function createPgDatabase(connectionString: string, onIdleError: (err: Error) => void): Database {
  const pool = new pg.Pool({ connectionString, max: 10 });
  pool.on('error', onIdleError);
  return {
    async transaction<T>(work: (client: SqlClient) => Promise<T>): Promise<T> {
      const connection = await pool.connect();
      try {
        await connection.query('BEGIN');
        const result = await work(clientOf(connection));
        await connection.query('COMMIT');
        return result;
      } catch (err) {
        await connection.query('ROLLBACK').catch(() => undefined);
        throw err;
      } finally {
        connection.release();
      }
    },
    close: () => pool.end(),
  };
}

export function postgresReadiness(db: Database): ReadinessCheck {
  return {
    name: 'postgres',
    async check() {
      await db.transaction((client) => client.query('SELECT 1'));
      return true;
    },
  };
}
