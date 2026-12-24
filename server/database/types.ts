export type SqlParameter = string | number | bigint | boolean | Date | Buffer | null;

export interface MutationResult {
  affectedRows: number;
  insertId: number;
  changedRows: number;
}

export interface DatabaseExecutor {
  query<T extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    parameters?: readonly SqlParameter[]
  ): Promise<T[]>;
  execute(sql: string, parameters?: readonly SqlParameter[]): Promise<MutationResult>;
}

export interface AsyncDatabase extends DatabaseExecutor {
  transaction<T>(work: (transaction: DatabaseExecutor) => Promise<T>): Promise<T>;
  ping(): Promise<void>;
  close(): Promise<void>;
}

export type DatabaseDialect = 'sqlite' | 'mysql';

export function resolveDatabaseDialect(env: NodeJS.ProcessEnv = process.env): DatabaseDialect {
  const value = (env.DB_DIALECT || 'sqlite').trim().toLowerCase();
  if (value !== 'sqlite' && value !== 'mysql') {
    throw new Error('DB_DIALECT must be either "sqlite" or "mysql".');
  }
  return value;
}
