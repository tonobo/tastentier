// Settings → "Account": who is logged in, logout, own password and – for administrators of local
// accounts – the user management.
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ApiError, authApi, type LocalUser } from '../api';
import { useAuth } from '../auth';
import { formatDate } from '../../shared/i18n/core';
import { useLang, useT } from '../i18n';
import { rich } from '../lib/rich';
import { useApp } from '../state';
import { accountMsg } from './Account.i18n';

function PasswordForm() {
  const { toast } = useApp();
  const t = useT(accountMsg);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (next !== repeat) return setError(t('newPasswordMismatch'));
    setBusy(true);
    setError(null);
    try {
      await authApi.changePassword(current, next);
      setCurrent('');
      setNext('');
      setRepeat('');
      toast({ kind: 'success', title: t('passwordChanged'), text: t('otherDevicesLoggedOut') });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <details className="account-details" data-testid="password-details">
    <summary>{t('changePassword')}</summary>
    <form onSubmit={submit} data-testid="password-form">
      <div className="account-form">
        <div className="field">
          <label className="label" htmlFor="pw-current">{t('currentPassword')}</label>
          <input id="pw-current" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required data-testid="pw-current" />
        </div>
        <div className="field">
          <label className="label" htmlFor="pw-new">{t('newPassword')}</label>
          <input id="pw-new" type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" minLength={8} maxLength={200} required data-testid="pw-new" />
        </div>
        <div className="field">
          <label className="label" htmlFor="pw-repeat">{t('repeatNewPassword')}</label>
          <input id="pw-repeat" type="password" value={repeat} onChange={(e) => setRepeat(e.target.value)} autoComplete="new-password" maxLength={200} required data-testid="pw-repeat" />
        </div>
      </div>
      {error && <p className="error-box" role="alert" data-testid="pw-error">{error}</p>}
      <p><button type="submit" className="btn" disabled={busy} data-testid="pw-submit">{t('changePassword')}</button></p>
    </form>
    </details>
  );
}

function UserAdmin({ selfId }: { selfId: string }) {
  const { toast } = useApp();
  const t = useT(accountMsg);
  const lang = useLang();
  const errorText = useCallback((e: unknown) => (e instanceof ApiError ? e.message : t('failed')), [t]);
  const [users, setUsers] = useState<LocalUser[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [isAdmin, setIsAdmin] = useState(false);
  const [resetFor, setResetFor] = useState<string | null>(null);
  const [resetPw, setResetPw] = useState('');

  const load = useCallback(async () => {
    try {
      setUsers((await authApi.users()).users);
    } catch (err) {
      setError(errorText(err));
    }
  }, [errorText]);
  useEffect(() => void load(), [load]);

  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setError(null);
    try {
      await fn();
      if (done) toast({ kind: 'success', title: done });
      await load();
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    }
  };

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (await run(() => authApi.createUser(username.trim(), password, isAdmin), t('accountCreated', { name: username.trim() }))) {
      setUsername('');
      setPassword('');
      setIsAdmin(false);
    }
  };
  const reset = async (e: FormEvent, u: LocalUser) => {
    e.preventDefault();
    if (await run(() => authApi.resetPassword(u.id, resetPw), t('passwordSet', { name: u.username }))) {
      setResetFor(null);
      setResetPw('');
    }
  };
  const remove = (u: LocalUser) => {
    if (!window.confirm(t('confirmDelete', { name: u.username }))) return;
    void run(() => authApi.deleteUser(u.id), t('accountDeleted', { name: u.username }));
  };

  return (
    <div data-testid="user-admin" data-count={users?.length ?? ''}>
      <h3>{t('manageUsers')}</h3>
      <div className="account-users">
        <table className="table">
          <thead><tr><th>{t('colUsername')}</th><th>{t('colAdmin')}</th><th>{t('colSince')}</th><th /></tr></thead>
          <tbody>
            {(users ?? []).map((u) => (
              <tr key={u.id} data-testid={`user-row-${u.username}`}>
                <td>{u.username}{u.id === selfId && <span className="muted small">{t('you')}</span>}</td>
                <td>
                  <input type="checkbox" checked={u.isAdmin} aria-label={t('mayManage', { name: u.username })} disabled={u.id === selfId}
                    onChange={(e) => void run(() => authApi.setAdmin(u.id, e.target.checked))} />
                </td>
                <td>{formatDate(lang, new Date(u.createdAt), {})}</td>
                <td>
                  {resetFor === u.id ? (
                    <form onSubmit={(e) => void reset(e, u)} className="row tight">
                      <input type="password" value={resetPw} onChange={(e) => setResetPw(e.target.value)} placeholder={t('newPassword')} aria-label={t('newPasswordFor', { name: u.username })} autoComplete="new-password" minLength={8} maxLength={200} required autoFocus data-testid="reset-password" />
                      <button type="submit" className="btn tiny primary" data-testid="reset-submit">{t('set')}</button>
                      <button type="button" className="btn tiny" onClick={() => { setResetFor(null); setResetPw(''); }}>{t('cancel')}</button>
                    </form>
                  ) : (
                    <>
                      <button type="button" className="btn tiny" onClick={() => { setResetFor(u.id); setResetPw(''); }} data-testid={`reset-${u.username}`}>{t('setPassword')}</button>
                      {u.id !== selfId && <button type="button" className="btn tiny" onClick={() => remove(u)} data-testid={`delete-${u.username}`}>{t('delete')}</button>}
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {error && <p className="error-box" role="alert" data-testid="user-admin-error">{error}</p>}
      <form onSubmit={add} data-testid="user-add-form">
        <div className="account-form">
          <div className="field">
            <label className="label" htmlFor="new-username">{t('newUsername')}</label>
            <input id="new-username" type="text" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={40} required data-testid="new-username" />
          </div>
          <div className="field">
            <label className="label" htmlFor="new-password">{t('passwordMin')}</label>
            <input id="new-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" minLength={8} maxLength={200} required data-testid="new-password" />
          </div>
        </div>
        <label className="small check-row"><input type="checkbox" checked={isAdmin} onChange={(e) => setIsAdmin(e.target.checked)} /> {t('mayManageUsers')}</label>
        <p><button type="submit" className="btn" data-testid="user-add">{t('addUser')}</button></p>
      </form>
    </div>
  );
}

export function AccountSection() {
  const { info, logout } = useAuth();
  const { state } = useApp();
  const t = useT(accountMsg);
  if (!info) return null;
  const user = info.user;
  const hint = info.mode === 'local' ? null : t(({ oidc: 'hintOidc', forward: 'hintForward', dev: 'hintDev' } as const)[info.mode]);

  return (
    <section className="card account" data-testid="account-section" data-mode={info.mode}>
      <h2>{t('title')}</h2>
      <p>
        {rich(t('signedInAs', { name: user?.username ?? user?.name ?? state.user.name }), { v: (c) => <strong data-testid="account-name">{c}</strong> })}
        {user?.isAdmin && <span className="muted small">{t('adminAccount')}</span>}
      </p>
      {hint && <p className="muted small">{hint}</p>}
      {info.mode === 'local' && <p><button type="button" className="btn" onClick={() => void logout()} data-testid="logout">{t('logOut')}</button></p>}
      {info.mode === 'forward' && info.logoutUrl && <p><a className="btn" href={info.logoutUrl} data-testid="logout">{t('logOut')}</a></p>}
      {info.mode === 'local' && user && <PasswordForm />}
      {info.mode === 'local' && user?.isAdmin && <UserAdmin selfId={user.id.replace(/^local:/, '')} />}
    </section>
  );
}
