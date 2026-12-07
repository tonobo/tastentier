// User management for AUTH_MODE=local from the command line (see cli.ts for the entry point):
//   user list | user add <name> [--admin] [--generate] | user passwd <name> [--generate] | user delete <name>
import { randomBytes } from 'node:crypto';
import type { Sql } from './db.js';
import * as local from './localAuth.js';
import type { Lang } from '../shared/i18n/core.js';
import { HttpError, httpError } from './errors.js';
import { cliLang, serverText, type ServerMsgKey } from './messages.js';

export interface CliIo {
  out: (line: string) => void;
  err: (line: string) => void;
  /** ask for a secret without echo (terminal) or read one line from stdin (pipe) */
  readPassword: (prompt: string) => Promise<string>;
  /** false when stdin is a pipe: the password is read once, without confirmation */
  interactive: boolean;
  /** language of the output (default: `cliLang()` – TASTENTIER_LANG, the shell locale, else English) */
  lang?: Lang;
}

/** The usage text in `lang`. */
export const cliUsage = (lang: Lang = cliLang()) => serverText(lang, 'cliUsage');

/** The usage text in the language of the shell (see `cliLang`). */
export const CLI_USAGE = cliUsage();

export const generatePassword = () => randomBytes(15).toString('base64url');

async function newPassword(io: CliIo, generate: boolean, lang: Lang): Promise<string> {
  if (generate) return generatePassword();
  const first = await io.readPassword(serverText(lang, 'cliNewPassword'));
  local.checkPassword(first);
  if (io.interactive && (await io.readPassword(serverText(lang, 'cliRepeatPassword'))) !== first) throw httpError(400, 'mismatch', 'cliPasswordMismatch');
  return first;
}

/** Runs one command; returns the process exit code. */
export async function runUserCli(argv: string[], sql: Sql, io: CliIo): Promise<number> {
  const lang = io.lang ?? cliLang();
  const t = (key: ServerMsgKey, p?: Record<string, string | number>) => serverText(lang, key, p);
  const usage = cliUsage(lang);
  const flags = new Set(argv.filter((a) => a.startsWith('--')));
  const [group, cmd, name, ...extra] = argv.filter((a) => !a.startsWith('--'));
  const known = ['--admin', '--generate', '--help'];
  const unknown = [...flags].filter((f) => !known.includes(f));
  if (flags.has('--help') || !group) {
    io.out(usage);
    return group || flags.has('--help') ? 0 : 2;
  }
  if (group !== 'user' || !cmd || unknown.length || extra.length) {
    io.err(unknown.length ? t('cliUnknownOption', { options: unknown.join(', ') }) : t('cliUnknownCommand'));
    io.err(usage);
    return 2;
  }
  try {
    switch (cmd) {
      case 'list': {
        const users = await local.listUsers(sql);
        if (!users.length) io.out(t('cliNoAccounts'));
        for (const u of users) io.out(`${u.username}\t${u.isAdmin ? 'admin' : 'user'}\t${u.createdAt.slice(0, 10)}\t${local.appUserId(u.id)}`);
        return 0;
      }
      case 'add': {
        const username = local.checkUsername(name);
        if (await local.findUser(sql, username)) throw httpError(409, 'username_taken', 'usernameTaken');
        const generate = flags.has('--generate');
        const password = await newPassword(io, generate, lang);
        // the very first account is always an administrator – somebody has to be
        const isAdmin = flags.has('--admin') || (await local.countUsers(sql)) === 0;
        const user = await local.createUser(sql, { username, password, isAdmin });
        io.out(t('cliAccountCreated', { name: user.username, admin: user.isAdmin ? t('cliAdminSuffix') : '' }));
        if (generate) io.out(t('cliPassword', { password }));
        return 0;
      }
      case 'passwd': {
        const user = name ? await local.findUser(sql, name) : null;
        if (!user) throw httpError(404, 'not_found', 'cliNoAccount', { name: name ?? '' });
        const generate = flags.has('--generate');
        const password = await newPassword(io, generate, lang);
        await local.setPassword(sql, user.id, password);
        io.out(t('cliPasswordSet', { name: user.username }));
        if (generate) io.out(t('cliPassword', { password }));
        return 0;
      }
      case 'delete': {
        const user = name ? await local.findUser(sql, name) : null;
        if (!user) throw httpError(404, 'not_found', 'cliNoAccount', { name: name ?? '' });
        await local.deleteUser(sql, user.id);
        io.out(t('cliAccountDeleted', { name: user.username }));
        return 0;
      }
      default:
        io.err(t('cliUnknownUserCommand', { cmd }));
        io.err(usage);
        return 2;
    }
  } catch (err) {
    if (err instanceof HttpError) {
      io.err(t('cliError', { message: err.localized(lang) }));
      return 1;
    }
    throw err;
  }
}
