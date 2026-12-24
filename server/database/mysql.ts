import mysql, {
  type Pool,
  type PoolConnection,
  type PoolOptions,
  type ResultSetHeader,
} from 'mysql2/promise';
import type { AsyncDatabase, DatabaseExecutor, MutationResult, SqlParameter } from './types.ts';

export interface MySqlConnectionConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
  connectionLimit: number;
  queueLimit: number;
  connectTimeout: number;
  ssl: boolean;
}

function boundedInteger(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

function required(value: unknown, key: string): string {
  const result = String(value ?? '').trim();
  if (!result) throw new Error(`Missing required MySQL configuration: ${key}.`);
  return result;
}

function enabled(value: unknown): boolean {
  return ['1', 'true', 'yes', 'on'].includes(String(value ?? '').trim().toLowerCase());
}

export function readMySqlConnectionConfig(env: NodeJS.ProcessEnv = process.env): MySqlConnectionConfig {
  const ssl = enabled(env.MYSQL_SSL);
  if (String(env.NODE_ENV || '').toLowerCase() === 'production' && !ssl) {
    throw new Error('MYSQL_SSL must be enabled when NODE_ENV=production.');
  }

  return {
    host: required(env.MYSQL_HOST, 'MYSQL_HOST'),
    port: Number.isSafeInteger(Number(env.MYSQL_PORT)) && Number(env.MYSQL_PORT) >= 1 && Number(env.MYSQL_PORT) <= 65535 ? Number(env.MYSQL_PORT) : 3306,
    user: required(env.MYSQL_USER, 'MYSQL_USER'),
    password: String(env.MYSQL_PASSWORD ?? ''),
    database: required(env.MYSQL_DATABASE, 'MYSQL_DATABASE'),
    connectionLimit: boundedInteger(env.MYSQL_POOL_SIZE, 10, 1, 50),
    queueLimit: boundedInteger(env.MYSQL_QUEUE_LIMIT, 100, 0, 1000),
    connectTimeout: boundedInteger(env.MYSQL_CONNECT_TIMEOUT_MS, 10_000, 1_000, 60_000),
    ssl,
  };
}

function toPoolOptions(config: MySqlConnectionConfig): PoolOptions {
  return {
    host: config.host,
    port: config.port,
    user: config.user,
    password: config.password,
    database: config.database,
    waitForConnections: true,
    connectionLimit: config.connectionLimit,
    queueLimit: config.queueLimit,
    connectTimeout: config.connectTimeout,
    enableKeepAlive: true,
    keepAliveInitialDelay: 0,
    multipleStatements: false,
    namedPlaceholders: false,
    supportBigNumbers: true,
    bigNumberStrings: true,
    decimalNumbers: false,
    timezone: 'Z',
    charset: 'utf8mb4',
    ...(config.ssl ? { ssl: { rejectUnauthorized: true } } : {}),
  };
}

class MySqlExecutor implements DatabaseExecutor {
  constructor(private readonly executor: Pool | PoolConnection) {}

  async query<T extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    parameters: readonly SqlParameter[] = []
  ): Promise<T[]> {
    const [rows] = await this.executor.execute(sql, [...parameters]);
    if (!Array.isArray(rows)) {
      throw new Error('MySQL query did not return a row set.');
    }
    return rows as T[];
  }

  async execute(sql: string, parameters: readonly SqlParameter[] = []): Promise<MutationResult> {
    const [result] = await this.executor.execute(sql, [...parameters]);
    const header = result as ResultSetHeader;
    return {
      affectedRows: Number(header.affectedRows || 0),
      insertId: Number(header.insertId || 0),
      changedRows: Number(header.changedRows || 0),
    };
  }
}

/**
 * MySQL 8/InnoDB async adapter foundation.
 * This pool is intentionally not wired into the Express runtime until Phase 8C/8D
 * provide MySQL schema migrations and convert all synchronous SQLite call sites.
 */
export function createMySqlDatabase(env: NodeJS.ProcessEnv = process.env): AsyncDatabase {
  const config = readMySqlConnectionConfig(env);
  const pool = mysql.createPool(toPoolOptions(config));
  const executor = new MySqlExecutor(pool);

  return {
    query: executor.query.bind(executor),
    execute: executor.execute.bind(executor),
    async transaction<T>(work: (transaction: DatabaseExecutor) => Promise<T>): Promise<T> {
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        const result = await work(new MySqlExecutor(connection));
        await connection.commit();
        return result;
      } catch (error) {
        try {
          await connection.rollback();
        } catch {
          // Preserve the original transaction error; connection is always released.
        }
        throw error;
      } finally {
        connection.release();
      }
    },
    async ping(): Promise<void> {
      const connection = await pool.getConnection();
      try {
        await connection.ping();
      } finally {
        connection.release();
      }
    },
    async close(): Promise<void> {
      await pool.end();
    },
  };
}
