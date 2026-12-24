import assert from 'node:assert/strict';
import test from 'node:test';
import { readMySqlConnectionConfig } from './mysql.ts';
import { resolveDatabaseDialect } from './types.ts';

const baseEnv = (): NodeJS.ProcessEnv => ({
  NODE_ENV: 'test',
  MYSQL_HOST: '127.0.0.1',
  MYSQL_USER: 'taiyaridesk_test',
  MYSQL_PASSWORD: 'test-password',
  MYSQL_DATABASE: 'taiyaridesk_test',
});

test('database dialect defaults to SQLite and accepts explicit MySQL', () => {
  assert.equal(resolveDatabaseDialect({}), 'sqlite');
  assert.equal(resolveDatabaseDialect({ DB_DIALECT: 'mysql' }), 'mysql');
});

test('database dialect rejects unknown values rather than silently falling back', () => {
  assert.throws(() => resolveDatabaseDialect({ DB_DIALECT: 'postgres' }), /DB_DIALECT/);
});

test('MySQL config requires host, user and database', () => {
  assert.throws(() => readMySqlConnectionConfig({}), /MYSQL_HOST/);
  const env = baseEnv();
  delete env.MYSQL_USER;
  assert.throws(() => readMySqlConnectionConfig(env), /MYSQL_USER/);
});

test('MySQL config applies bounded pool and timeout settings', () => {
  const config = readMySqlConnectionConfig({
    ...baseEnv(),
    MYSQL_POOL_SIZE: '500',
    MYSQL_QUEUE_LIMIT: '-4',
    MYSQL_CONNECT_TIMEOUT_MS: '100',
    MYSQL_PORT: '70000',
  });
  assert.equal(config.connectionLimit, 50);
  assert.equal(config.queueLimit, 0);
  assert.equal(config.connectTimeout, 1_000);
  assert.equal(config.port, 3306);
  assert.equal(config.ssl, false);
});

test('production MySQL configuration requires TLS', () => {
  assert.throws(
    () => readMySqlConnectionConfig({ ...baseEnv(), NODE_ENV: 'production' }),
    /MYSQL_SSL/
  );
  assert.equal(
    readMySqlConnectionConfig({ ...baseEnv(), NODE_ENV: 'production', MYSQL_SSL: 'true' }).ssl,
    true
  );
});

test('MySQL password may be empty only when explicitly configured as empty', () => {
  const env = baseEnv();
  env.MYSQL_PASSWORD = '';
  assert.equal(readMySqlConnectionConfig(env).password, '');
});
