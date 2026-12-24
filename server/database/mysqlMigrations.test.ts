import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyMySqlSchemaMigration,
  EXPECTED_MYSQL_COLUMNS,
  EXPECTED_MYSQL_INDEXES,
  EXPECTED_MYSQL_TABLES,
  MYSQL_INDEX_STATEMENTS,
  MYSQL_SCHEMA_MIGRATION_ID,
  MYSQL_SCHEMA_STATEMENTS,
  verifyMySqlSchemaParity,
} from './mysqlMigrations.ts';
import type { AsyncDatabase, DatabaseExecutor, MutationResult, SqlParameter } from './types.ts';

class FakeDatabase implements AsyncDatabase {
  readonly executed: string[] = [];
  readonly tables = new Set<string>();
  readonly indexes = new Set<string>();
  readonly migrations = new Set<string>();
  async query<T extends Record<string, unknown>>(sql: string, parameters: readonly SqlParameter[] = []): Promise<T[]> {
    if (sql.includes('FROM schema_migrations')) {
      return (this.migrations.has(String(parameters[0])) ? [{ migration_id: String(parameters[0]) }] : []) as T[];
    }
    if (sql.includes('FROM information_schema.statistics')) {
      const key = `${String(parameters[0])}.${String(parameters[1])}`;
      return [{ total: this.indexes.has(key) ? 1 : 0 }] as T[];
    }
    if (sql.includes('FROM information_schema.columns')) return [] as T[];
    if (sql.includes('FROM information_schema.tables')) {
      return [...this.tables].map(table_name => ({ table_name })) as T[];
    }
    if (sql.includes('SELECT DISTINCT table_name, index_name')) {
      return [...this.indexes].map(key => {
        const [table_name, index_name] = key.split('.');
        return { table_name, index_name };
      }) as T[];
    }
    throw new Error(`Unexpected fake query: ${sql}`);
  }
  async execute(sql: string, parameters: readonly SqlParameter[] = []): Promise<MutationResult> {
    this.executed.push(sql);
    const table = sql.match(/CREATE TABLE IF NOT EXISTS \`([^\`]+)\`/i);
    if (table) this.tables.add(table[1]);
    const index = sql.match(/CREATE (?:UNIQUE )?INDEX \`([^\`]+)\` ON \`([^\`]+)\`/i);
    if (index) this.indexes.add(`${index[2]}.${index[1]}`);
    if (sql.includes('INSERT INTO schema_migrations')) this.migrations.add(String(parameters[0]));
    return { affectedRows: 1, insertId: 0, changedRows: 0 };
  }
  async transaction<T>(work: (transaction: DatabaseExecutor) => Promise<T>): Promise<T> { throw new Error('DDL migration must not be wrapped in a transaction'); }
  async ping(): Promise<void> {}
  async close(): Promise<void> {}
}

test('Phase 1–7 migration contains all audited tables and indexes', () => {
  assert.equal(EXPECTED_MYSQL_TABLES.length, 116);
  assert.equal(new Set(EXPECTED_MYSQL_TABLES).size, EXPECTED_MYSQL_TABLES.length);
  assert.equal(EXPECTED_MYSQL_INDEXES.length, 67);
  assert.ok(EXPECTED_MYSQL_COLUMNS.length > 1000);
  assert.equal(MYSQL_SCHEMA_STATEMENTS.length, EXPECTED_MYSQL_TABLES.length);
  assert.equal(MYSQL_INDEX_STATEMENTS.length, EXPECTED_MYSQL_INDEXES.length);
});

test('generated MySQL DDL removes SQLite-only syntax and uses InnoDB', () => {
  const ddl = [...MYSQL_SCHEMA_STATEMENTS, ...MYSQL_INDEX_STATEMENTS.map(index => index.sql)].join('\n');
  assert.match(ddl, /ENGINE=InnoDB/);
  assert.match(ddl, /AUTO_INCREMENT/);
  assert.match(ddl, /utf8mb4_0900_ai_ci/);
  assert.doesNotMatch(ddl, /AUTOINCREMENT|\bdatetime\s*\(\s*['\"]now|\bPRAGMA\b|INSERT OR IGNORE|ON CONFLICT/i);
});

test('unique text columns are bounded and long text index columns use prefixes', () => {
  const ddl = MYSQL_SCHEMA_STATEMENTS.join('\n');
  assert.match(ddl, /\bslug\s+VARCHAR\(191\)/i);
  const voteTable = MYSQL_SCHEMA_STATEMENTS.find(sql => sql.includes('`community_doubt_votes`')) || '';
  assert.match(voteTable, /target_type VARCHAR\(191\) NOT NULL/);
  assert.match(voteTable, /PRIMARY KEY \(user_id, target_type, target_id\)/);
  const voteTable = MYSQL_SCHEMA_STATEMENTS.find(sql => sql.includes('`community_doubt_votes`')) || '';
  assert.match(voteTable, /target_type VARCHAR\(191\) NOT NULL/);
  assert.match(voteTable, /PRIMARY KEY \(user_id, target_type, target_id\)/);
  assert.ok(MYSQL_INDEX_STATEMENTS.some(index => /\(191\)/.test(index.sql)));
  assert.ok(MYSQL_INDEX_STATEMENTS.every(index => !/LONGTEXT/.test(index.sql)));
});

test('schema migration applies once and is safely idempotent', async () => {
  const db = new FakeDatabase();
  const first = await applyMySqlSchemaMigration(db);
  assert.deepEqual(first, { applied: true, tables: 116, indexes: 67 });
  assert.ok(db.migrations.has(MYSQL_SCHEMA_MIGRATION_ID));
  assert.equal(db.tables.size, 117); // 116 application tables plus migration history.
  assert.equal(db.indexes.size, 67);
  const statementCount = db.executed.length;
  const second = await applyMySqlSchemaMigration(db);
  assert.deepEqual(second, { applied: false, tables: 116, indexes: 67 });
  assert.equal(db.executed.length, statementCount);
});

test('schema parity verifier reports missing tables and indexes', async () => {
  const db = new FakeDatabase();
  const result = await verifyMySqlSchemaParity(db);
  assert.equal(result.complete, false);
  assert.equal(result.missingTables.length, 116);
  assert.equal(result.missingColumns.length, EXPECTED_MYSQL_COLUMNS.length);
  assert.equal(result.missingIndexes.length, 67);
});

test('all foreign-key dependencies are created before dependent tables', () => {
  const order = new Map(EXPECTED_MYSQL_TABLES.map((name, index) => [name, index]));
  MYSQL_SCHEMA_STATEMENTS.forEach((sql, index) => {
    for (const match of sql.matchAll(/REFERENCES \`?(\\w+)\`?\\s*\\(/g)) {
      assert.ok(order.get(match[1])! < index, `${match[1]} must exist before table ${EXPECTED_MYSQL_TABLES[index]}`);
    }
  });
});
