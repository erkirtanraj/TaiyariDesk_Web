import type { DatabaseSync } from 'node:sqlite';
import { createMySqlDatabase } from './mysql.ts';
import { createSqliteDatabase } from './sqlite.ts';
import { resolveDatabaseDialect, type AsyncDatabase, type DatabaseDialect } from './types.ts';

export interface DatabaseAdapterOptions {
  env?: NodeJS.ProcessEnv;
  sqliteConnection?: DatabaseSync;
}

/**
 * Creates the async adapter for the requested dialect.
 * Callers must provide an initialized SQLite connection; this function never
 * silently substitutes SQLite when MySQL is requested or misconfigured.
 */
export function createDatabaseAdapter(options: DatabaseAdapterOptions = {}): AsyncDatabase {
  const env = options.env || process.env;
  const dialect: DatabaseDialect = resolveDatabaseDialect(env);
  if (dialect === 'mysql') return createMySqlDatabase(env);
  if (!options.sqliteConnection) {
    throw new Error('An initialized SQLite connection is required for the sqlite database adapter.');
  }
  return createSqliteDatabase(options.sqliteConnection);
}
