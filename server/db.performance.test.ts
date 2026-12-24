import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { configureSqliteConnection } from './db.ts';

test('SQLite runtime configuration applies bounded performance settings', () => {
  const db = new DatabaseSync(':memory:');
  try {
    const config = configureSqliteConnection(db, {});
    assert.equal(config.busyTimeoutMs, 10_000);
    assert.equal(config.cacheSizeKiB, 64 * 1024);
    assert.equal(config.mmapSizeBytes, 256 * 1024 * 1024);
    assert.equal(config.walAutoCheckpointPages, 2_000);
    assert.equal(config.journalSizeLimitBytes, 64 * 1024 * 1024);
    assert.equal(Number((db.prepare('PRAGMA busy_timeout').get() as { timeout: number }).timeout), 10_000);
    assert.equal(Number((db.prepare('PRAGMA cache_size').get() as { cache_size: number }).cache_size), -64 * 1024);
    assert.equal(Number((db.prepare('PRAGMA temp_store').get() as { temp_store: number }).temp_store), 2);
  } finally {
    db.close();
  }
});

test('SQLite runtime configuration clamps unsafe and out-of-range environment values', () => {
  const db = new DatabaseSync(':memory:');
  try {
    const config = configureSqliteConnection(db, {
      SQLITE_BUSY_TIMEOUT_MS: '999999',
      SQLITE_CACHE_SIZE_KIB: '-500',
      SQLITE_MMAP_SIZE_BYTES: 'not-a-number',
      SQLITE_WAL_AUTOCHECKPOINT_PAGES: '1',
      SQLITE_JOURNAL_SIZE_LIMIT_BYTES: '999999999999',
    });
    assert.equal(config.busyTimeoutMs, 60_000);
    assert.equal(config.cacheSizeKiB, 8 * 1024);
    assert.equal(config.mmapSizeBytes, 256 * 1024 * 1024);
    assert.equal(config.walAutoCheckpointPages, 100);
    assert.equal(config.journalSizeLimitBytes, 512 * 1024 * 1024);
  } finally {
    db.close();
  }
});
