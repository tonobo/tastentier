import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import postgres from 'postgres';

export type Sql = postgres.Sql<Record<string, unknown>>;

export function connect(databaseUrl: string, max = 8): Sql {
  return postgres(databaseUrl, {
    max,
    onnotice: () => {},
    types: {
      // keep DATE columns as plain YYYY-MM-DD strings
      date: { to: 1082, from: [1082], serialize: (x: string) => x, parse: (x: string) => x },
    },
  }) as unknown as Sql;
}

export function migrationsDir(): string {
  return path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');
}

/** Apply numbered .sql files in order; each runs once inside a transaction. */
export async function migrate(sql: Sql, dir = migrationsDir()): Promise<string[]> {
  await sql`CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`;
  const files = (await readdir(dir)).filter((f) => /^\d+_.+\.sql$/.test(f)).sort();
  const applied: string[] = [];
  for (const file of files) {
    const body = await readFile(path.join(dir, file), 'utf8');
    await sql.begin(async (tx) => {
      // serialise concurrent starts (two replicas, tests)
      await tx`SELECT pg_advisory_xact_lock(712036)`;
      const done = await tx`SELECT 1 FROM schema_migrations WHERE version = ${file}`;
      if (done.length) return;
      await tx.unsafe(body);
      await tx`INSERT INTO schema_migrations (version) VALUES (${file})`;
      applied.push(file);
    });
  }
  return applied;
}

/** Run `fn` in a transaction with a handle typed like the pool. */
export function tx<T>(sql: Sql, fn: (tx: Sql) => Promise<T>): Promise<T> {
  return sql.begin((t) => fn(t as unknown as Sql)) as Promise<T>;
}

/** Like `tx`, but inside a transaction already it runs `fn` there: the caller's transaction covers it. */
export function inTx<T>(sql: Sql, fn: (tx: Sql) => Promise<T>): Promise<T> {
  return 'savepoint' in sql ? fn(sql) : tx(sql, fn);
}
