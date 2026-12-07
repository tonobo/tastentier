// Runs a command with a throwaway PostgreSQL in Docker:
//   node scripts/with-postgres.mjs vitest run
// Sets DATABASE_URL for the child. If DATABASE_URL is already set, it is used as is.
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import net from 'node:net';
import postgres from 'postgres';

const args = process.argv.slice(2);
if (!args.length) {
  console.error('usage: node scripts/with-postgres.mjs <command> [args…]');
  process.exit(2);
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

let container = null;
let url = process.env.DATABASE_URL;

function cleanup() {
  if (!container) return;
  try {
    execFileSync('docker', ['rm', '-f', '-v', container], { stdio: 'ignore' });
  } catch {
    /* already gone */
  }
  container = null;
}

if (!url) {
  const port = await freePort();
  const password = randomBytes(12).toString('hex');
  container = `tastentier-test-${randomBytes(4).toString('hex')}`;
  execFileSync(
    'docker',
    ['run', '-d', '--rm', '--name', container, '-e', `POSTGRES_PASSWORD=${password}`, '-e', 'POSTGRES_DB=tastentier', '-p', `127.0.0.1:${port}:5432`,
      '--tmpfs', '/var/lib/postgresql', process.env.POSTGRES_IMAGE ?? 'postgres:18.7-alpine3.24', '-c', 'fsync=off', '-c', 'full_page_writes=off'],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  );
  url = `postgres://postgres:${password}@127.0.0.1:${port}/tastentier`;
  process.on('exit', cleanup);
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { cleanup(); process.exit(130); });

  const deadline = Date.now() + 60_000;
  let ready = false;
  while (Date.now() < deadline && !ready) {
    const sql = postgres(url, { max: 1, connect_timeout: 2, onnotice: () => {} });
    try {
      await sql`SELECT 1`;
      ready = true;
    } catch {
      await new Promise((r) => setTimeout(r, 400));
    } finally {
      await sql.end({ timeout: 1 }).catch(() => {});
    }
  }
  if (!ready) {
    console.error('PostgreSQL did not become ready in time');
    cleanup();
    process.exit(1);
  }
}

const child = spawn(args[0], args.slice(1), { stdio: 'inherit', env: { ...process.env, DATABASE_URL: url, PATH: `${process.cwd()}/node_modules/.bin:${process.env.PATH}` } });
child.on('exit', (code, signal) => {
  cleanup();
  process.exit(code ?? (signal ? 1 : 0));
});
