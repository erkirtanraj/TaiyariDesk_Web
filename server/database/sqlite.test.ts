import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createSqliteDatabase } from './sqlite.ts';

function createTestDatabase() {
  const connection = new DatabaseSync(':memory:');
  connection.exec('CREATE TABLE records (id INTEGER PRIMARY KEY AUTOINCREMENT, value TEXT NOT NULL)');
  return { connection, database: createSqliteDatabase(connection) };
}

test('SQLite async adapter executes parameterized queries and reports mutations', async () => {
  const { database } = createTestDatabase();
  const inserted = await database.execute('INSERT INTO records (value) VALUES (?)', ['first']);
  assert.equal(inserted.affectedRows, 1);
  assert.equal(inserted.insertId, 1);
  const rows = await database.query<{ id: number; value: string }>('SELECT id, value FROM records WHERE id = ?', [inserted.insertId]);
  assert.deepEqual(rows, [{ id: 1, value: 'first' }]);
  await database.close();
});

test('SQLite async adapter commits successful transactions', async () => {
  const { database } = createTestDatabase();
  const result = await database.transaction(async (tx) => {
    await tx.execute('INSERT INTO records (value) VALUES (?)', ['inside']);
    return tx.query<{ value: string }>('SELECT value FROM records');
  });
  assert.deepEqual(result, [{ value: 'inside' }]);
  await database.close();
});

test('SQLite async adapter rolls back failed transactions', async () => {
  const { database } = createTestDatabase();
  await assert.rejects(database.transaction(async (tx) => {
    await tx.execute('INSERT INTO records (value) VALUES (?)', ['rollback']);
    throw new Error('force rollback');
  }), /force rollback/);
  assert.deepEqual(await database.query('SELECT id FROM records'), []);
  await database.close();
});

test('ordinary queries cannot interleave with an active transaction', async () => {
  const { database } = createTestDatabase();
  let releaseTransaction!: () => void;
  let transactionStarted!: () => void;
  const started = new Promise<void>((resolve) => { transactionStarted = resolve; });
  const gate = new Promise<void>((resolve) => { releaseTransaction = resolve; });
  const transaction = database.transaction(async (tx) => {
    await tx.execute('INSERT INTO records (value) VALUES (?)', ['transaction']);
    transactionStarted();
    await gate;
  });
  await started;
  let queryFinished = false;
  const query = database.query('SELECT id FROM records').then((rows) => {
    queryFinished = true;
    return rows;
  });
  await Promise.resolve();
  assert.equal(queryFinished, false);
  releaseTransaction();
  await transaction;
  assert.deepEqual(await query, [{ id: 1 }]);
  await database.close();
});

test('SQLite adapter normalizes booleans and dates for bound values', async () => {
  const { connection, database } = createTestDatabase();
  connection.exec('ALTER TABLE records ADD COLUMN enabled INTEGER DEFAULT 0');
  connection.exec('ALTER TABLE records ADD COLUMN created_at TEXT');
  await database.execute('INSERT INTO records (value, enabled, created_at) VALUES (?, ?, ?)', ['typed', true, new Date('2026-01-01T00:00:00.000Z')]);
  const rows = await database.query<{ enabled: number; created_at: string }>('SELECT enabled, created_at FROM records');
  assert.deepEqual(rows, [{ enabled: 1, created_at: '2026-01-01T00:00:00.000Z' }]);
  await database.close();
});
