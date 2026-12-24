import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import type { AsyncDatabase, DatabaseExecutor, MutationResult, SqlParameter } from './types.ts';

function toSqliteParameters(parameters: readonly SqlParameter[]): SQLInputValue[] {
  return parameters.map((value) => {
    if (value instanceof Date) return value.toISOString();
    if (typeof value === 'boolean') return value ? 1 : 0;
    return value;
  });
}

function toSafeNumber(value: number | bigint, label: string): number {
  const result = Number(value);
  if (!Number.isSafeInteger(result)) {
    throw new Error(`SQLite ${label} exceeds JavaScript's safe integer range.`);
  }
  return result;
}

/** A FIFO mutex prevents unrelated requests from interleaving with a SQLite transaction. */
function createMutex() {
  let tail: Promise<void> = Promise.resolve();
  return async function acquire(): Promise<() => void> {
    let release!: () => void;
    const current = new Promise<void>((resolve) => { release = resolve; });
    const previous = tail;
    tail = current;
    await previous;
    return release;
  };
}

export function createSqliteDatabase(connection: DatabaseSync, options: { closeConnection?: boolean } = {}): AsyncDatabase {
  const acquire = createMutex();
  let closed = false;

  const assertOpen = () => {
    if (closed) throw new Error('SQLite database adapter is closed.');
  };

  const executor: DatabaseExecutor = {
    async query<T extends Record<string, unknown> = Record<string, unknown>>(
      sql: string,
      parameters: readonly SqlParameter[] = []
    ): Promise<T[]> {
      assertOpen();
      const statement = connection.prepare(sql);
      return statement.all(...toSqliteParameters(parameters)).map((row) => ({ ...row })) as T[];
    },
    async execute(sql: string, parameters: readonly SqlParameter[] = []): Promise<MutationResult> {
      assertOpen();
      const result = connection.prepare(sql).run(...toSqliteParameters(parameters));
      return {
        affectedRows: toSafeNumber(result.changes, 'affected row count'),
        insertId: toSafeNumber(result.lastInsertRowid, 'insert ID'),
        changedRows: toSafeNumber(result.changes, 'changed row count'),
      };
    },
  };

  return {
    async query<T extends Record<string, unknown> = Record<string, unknown>>(
      sql: string,
      parameters: readonly SqlParameter[] = []
    ): Promise<T[]> {
      const release = await acquire();
      try {
        return await executor.query<T>(sql, parameters);
      } finally {
        release();
      }
    },
    async execute(sql: string, parameters: readonly SqlParameter[] = []): Promise<MutationResult> {
      const release = await acquire();
      try {
        return await executor.execute(sql, parameters);
      } finally {
        release();
      }
    },
    async transaction<T>(work: (transaction: DatabaseExecutor) => Promise<T>): Promise<T> {
      const release = await acquire();
      let started = false;
      try {
        assertOpen();
        connection.exec('BEGIN IMMEDIATE');
        started = true;
        const result = await work(executor);
        connection.exec('COMMIT');
        started = false;
        return result;
      } catch (error) {
        if (started) {
          try {
            connection.exec('ROLLBACK');
          } catch {
            // Keep the original transaction failure.
          }
        }
        throw error;
      } finally {
        release();
      }
    },
    async ping(): Promise<void> {
      await this.query('SELECT 1 AS ok');
    },
    async close(): Promise<void> {
      const release = await acquire();
      try {
        if (!closed) {
          if (options.closeConnection !== false) connection.close();
          closed = true;
        }
      } finally {
        release();
      }
    },
  };
}
