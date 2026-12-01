import { AsyncLocalStorage } from 'node:async_hooks';
import { DatabaseSync } from 'node:sqlite';
import { createClient } from '@libsql/client/web';

export function openDatabase(path, { url, authToken } = {}) {
  if (Boolean(url) !== Boolean(authToken)) throw new Error('Set both TURSO_DATABASE_URL and TURSO_AUTH_TOKEN.');
  const remote = url ? createClient({
    url,
    authToken,
    fetch: (request, options) => fetch(request, {
      ...options,
      signal: AbortSignal.any([request.signal, options?.signal, AbortSignal.timeout(10_000)].filter(Boolean)),
    }),
  }) : undefined;
  const local = remote ? undefined : new DatabaseSync(path);
  const context = new AsyncLocalStorage();
  let pending = Promise.resolve();

  function schedule(operation) {
    const transaction = context.getStore();
    if (transaction) return operation(transaction);
    const result = pending.then(() => operation());
    pending = result.catch(() => {});
    return result;
  }

  return {
    exec(sql) {
      return schedule(transaction => remote ? (transaction || remote).executeMultiple(sql) : local.exec(sql));
    },
    prepare(sql) {
      function execute(method, args) {
        return schedule(async transaction => {
          if (local) return local.prepare(sql)[method](...args);
          const result = await (transaction || remote).execute({ sql, args });
          if (method === 'get') return result.rows[0];
          if (method === 'all') return result.rows;
          return { changes: result.rowsAffected };
        });
      }
      return {
        get: (...args) => execute('get', args),
        all: (...args) => execute('all', args),
        run: (...args) => execute('run', args),
      };
    },
    transaction(operation, mode = 'write') {
      if (context.getStore()) return operation();
      return schedule(async () => {
        const transaction = remote ? await remote.transaction(mode) : local;
        if (local) local.exec(mode === 'read' ? 'BEGIN' : 'BEGIN IMMEDIATE');
        try {
          const result = await context.run(transaction, operation);
          if (local) local.exec('COMMIT');
          else await transaction.commit();
          return result;
        } catch (error) {
          if (local) {
            if (local.isTransaction) local.exec('ROLLBACK');
          } else if (!transaction.closed) {
            await transaction.rollback();
          }
          throw error;
        } finally {
          if (remote) transaction.close();
        }
      });
    },
  };
}
