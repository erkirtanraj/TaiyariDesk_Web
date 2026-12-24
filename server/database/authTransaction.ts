import { getAsyncDb } from './runtime.ts';
import type { DatabaseExecutor } from './types.ts';

/**
 * Runs a short auth/security mutation atomically on the shared SQLite adapter.
 * The callback must contain database operations only: do not await network I/O,
 * password hashing, email delivery, or any unrelated asynchronous work inside
 * the transaction. Hash/verify credentials before entering this boundary.
 *
 * The adapter's FIFO mutex serializes migrated async callers. Legacy synchronous
 * handlers use the same underlying connection; because this callback is limited
 * to immediate SQLite operations and their resolved adapter promises, the
 * transaction completes within the current microtask chain without yielding to
 * another request handler.
 */
export async function withAuthTransaction<T>(
  work: (transaction: DatabaseExecutor) => Promise<T>
): Promise<T> {
  return getAsyncDb().transaction(work);
}
