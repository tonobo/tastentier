import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { connect, migrate } from './db.js';

async function main() {
  const config = loadConfig();
  const sql = connect(config.databaseUrl);

  // wait for the database (the pod may start before Postgres accepts connections)
  let lastErr: unknown;
  for (let i = 0; i < 30; i++) {
    try {
      const applied = await migrate(sql);
      if (applied.length) console.log(JSON.stringify({ level: 'info', msg: 'migrations applied', applied }));
      lastErr = undefined;
      break;
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  if (lastErr) throw lastErr;

  const app = await buildApp({ sql, config });
  if (config.authMode === 'dev') {
    app.log.warn(
      config.authInsecureDev || config.devUser
        ? 'AUTH_MODE=dev: running with development authentication (AUTH_INSECURE_DEV / DEV_USER), nobody has to log in. Do not expose this instance.'
        : 'AUTH_MODE=dev without DEV_USER or AUTH_INSECURE_DEV: every API request will be rejected with 401.',
    );
  }
  app.log.info(
    {
      authMode: config.authMode,
      ...(config.authMode === 'forward' ? { userHeader: config.forwardAuth.userHeader, trustedProxies: config.forwardAuth.trustedProxies } : {}),
      ...(config.authMode === 'local' ? { allowSignup: config.localAuth.allowSignup } : {}),
    },
    'authentication',
  );
  app.log.info({ teacher: config.teacherMode, model: config.teacherModel, modelDeep: config.teacherModelDeep }, 'teacher configuration');

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'shutting down');
    try {
      await app.close();
      await sql.end({ timeout: 5 });
    } finally {
      process.exit(0);
    }
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  await app.listen({ port: config.port, host: '0.0.0.0' });
  // the scheduler that notices ended sessions and lets the teacher review them
  app.jobs.start();
  // chat runs: recover runs left behind by a previous process, pick up queued ones
  app.chat.start();
}

main().catch((err) => {
  console.error(JSON.stringify({ level: 'fatal', msg: 'startup failed', err: String(err?.stack ?? err) }));
  process.exit(1);
});
