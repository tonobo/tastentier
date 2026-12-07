// Command line for the operator: `node dist/server/cli.js user add <name>` (see userCli.ts).
// Reads DATABASE_URL and applies pending migrations first, so it also works before the first start.
import { connect, migrate } from './db.js';
import { cliLang, serverText } from './messages.js';
import { cliUsage, runUserCli, type CliIo } from './userCli.js';

const lang = cliLang();

/** Lines from a piped stdin, one per question. */
function pipedLines(): (prompt: string) => Promise<string> {
  let buffered: Promise<string[]> | null = null;
  const all = () =>
    (buffered ??= (async () => {
      let data = '';
      process.stdin.setEncoding('utf8');
      for await (const chunk of process.stdin) data += chunk;
      return data.split(/\r?\n/);
    })());
  return async () => (await all()).shift() ?? '';
}

/** Prompt on the terminal without echoing the input. */
function hiddenPrompt(prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    process.stderr.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let value = '';
    const done = (fn: () => void) => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off('data', onData);
      process.stderr.write('\n');
      fn();
    };
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n' || ch === '\u0004') return done(() => resolve(value));
        if (ch === '\u0003') return done(() => reject(new Error(serverText(lang, 'cliAborted'))));
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1);
        else if (ch >= ' ') value += ch;
      }
    };
    stdin.on('data', onData);
  });
}

async function main(): Promise<number> {
  const argv = process.argv.slice(2);
  const interactive = !!process.stdin.isTTY;
  const io: CliIo = {
    out: (l) => console.log(l),
    err: (l) => console.error(l),
    readPassword: interactive ? hiddenPrompt : pipedLines(),
    interactive,
    lang,
  };
  if (!argv.length || argv.includes('--help')) {
    console.log(cliUsage(lang));
    return argv.length ? 0 : 2;
  }
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error(serverText(lang, 'cliError', { message: serverText(lang, 'cliDatabaseUrlMissing') }));
    return 1;
  }
  const sql = connect(databaseUrl, 2);
  try {
    await migrate(sql);
    return await runUserCli(argv, sql, io);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(serverText(lang, 'cliError', { message: String(err?.message ?? err) }));
    process.exit(1);
  },
);
