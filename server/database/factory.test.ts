import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createDatabaseAdapter } from './factory.ts';

test('database adapter factory requires an explicit SQLite connection', () => {
  assert.throws(() => createDatabaseAdapter({ env: { DB_DIALECT: 'sqlite' } }), /initialized SQLite connection/);
});

test('database adapter factory returns the SQLite async adapter when selected', async () => {
  const connection = new DatabaseSync(':memory:');
  const database = createDatabaseAdapter({ env: { DB_DIALECT: 'sqlite' }, sqliteConnection: connection });
  assert.deepEqual(await database.query('SELECT 1 AS ok'), [{ ok: 1 }]);
  await database.close();
});

test('database adapter factory does not silently fall back from MySQL', () => {
  assert.throws(() => createDatabaseAdapter({ env: { DB_DIALECT: 'mysql', MYSQL_HOST: '', MYSQL_USER: '', MYSQL_DATABASE: '' } }), /MYSQL_HOST/);
});
