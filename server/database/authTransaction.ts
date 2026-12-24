import { DatabaseSync } from 'node:sqlite';
import { getActiveDatabasePathInfo } from '../db.ts';
import { createSqliteDatabase } from './sqlite.ts';
import type { DatabaseExecutor } from './types.ts';

/**
 * Runs an auth/security mutation on a dedicated SQLite connection to the active
 * database file. This isolates transaction ownership from legacy synchronous
 * handlers that still use getDb() and cannot participate in the async adapter
 * mutex. SQLite's file-level write lock serializes this connection with those
 * handlers; the bounded busy timeout lets short writes wait instead of failing
 * immediately.
 *
 * Do not perform network I/O or expensive password hashing inside the callback.
 */
export async function withAuthTransaction<T>(
  work: (transaction: DatabaseExecutor) => Promise<T>
): Promise<T> {
  const databasePath = getActiveDatabasePathInfo().path;
  const connection = new DatabaseSync(databasePath);
  connection.exec('PRAGMA foreign_keys = ON;');
  connection.exec('PRAGMA busy_timeout = 10000;');
  const database = createSqliteDatabase(connection);

  try {
    return await database.transaction(work);
  } finally {
    await database.close();
  }
}
