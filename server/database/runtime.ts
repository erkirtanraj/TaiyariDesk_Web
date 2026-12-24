import type { DatabaseSync } from 'node:sqlite';
import { getDb } from '../db.ts';
import { createSqliteDatabase } from './sqlite.ts';
import type { AsyncDatabase } from './types.ts';

let sourceConnection: DatabaseSync | null = null;
let asyncDatabase: AsyncDatabase | null = null;

/**
 * Async access for route groups migrated to the adapter.
 * This intentionally wraps the current SQLite connection and never closes it.
 * Transactions must not be used through this shared adapter until all remaining
 * synchronous call sites have been migrated; doing so would let legacy code
 * bypass the adapter mutex.
 */
export function getAsyncDb(): AsyncDatabase {
  const connection = getDb();
  if (connection !== sourceConnection || !asyncDatabase) {
    sourceConnection = connection;
    asyncDatabase = createSqliteDatabase(connection, { closeConnection: false });
  }
  return asyncDatabase;
}
