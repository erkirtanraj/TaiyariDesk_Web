import 'dotenv/config';
import { createMySqlDatabase } from '../server/database/mysql.ts';
import { applyMySqlSchemaMigration, verifyMySqlSchemaParity } from '../server/database/mysqlMigrations.ts';

const database = createMySqlDatabase();
try {
  await database.ping();
  const migration = await applyMySqlSchemaMigration(database);
  const parity = await verifyMySqlSchemaParity(database);
  console.log(JSON.stringify({ migration, parity }, null, 2));
  if (!parity.complete) {
    throw new Error(`MySQL schema parity failed: ${parity.missingTables.length} tables, ${parity.missingColumns.length} columns and ${parity.missingIndexes.length} indexes missing.`);
  }
} finally {
  await database.close();
}
