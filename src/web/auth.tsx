// Asks the server how people log in (GET /api/auth/info). With local accounts the login, the
// first-run setup and the signup page are shown here – before the app shell, so without navigation.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { LANG_NAMES, LANGS } from '../shared/i18n/core';
import { ApiError, authApi, UNAUTHORIZED_EVENT, type AuthInfo } from './api';
import { authMsg } from './auth.i18n';
import { Mascot } from './components/Mascot';
import { useLang, useSetLang, useT } from './i18n';
import './styles-auth.css';

interface AuthContextValue {
  /** null: the server did not answer the question (the app then behaves as before) */
  info: AuthInfo | null;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthCtx = createContext<AuthContextValue>({ info: null, refresh: async () => {}, logout: async () => {} });
export const useAuth = () => useContext(AuthCtx);

function Brand() {
  const t = useT(authMsg);
  return (
    <div className="auth-head">
      <Mascot stage={1} size={88} mood="happy" className="auth-mascot" />
      <div className="auth-brand"><span>Tastentier</span></div>
      <p className="auth-tagline small muted">{t('tagline')}</p>
    </div>
  );
}

/** Small language switch for the pages before login; the choice is kept in this browser. */
function LanguageSwitch() {
  const t = useT(authMsg);
  const lang = useLang();
  const setLang = useSetLang();
  return (
    <div className="auth-lang small" role="group" aria-label={t('language')} data-testid="auth-language">
      {LANGS.map((l) => (
        <button key={l} type="button" className={`link-btn${l === lang ? ' active' : ''}`} aria-pressed={l === lang} lang={l} onClick={() => setLang(l)} data-value={l}>{LANG_NAMES[l]}</button>
      ))}
    </div>
  );
}

type LoginView = 'login' | 'setup' | 'signup';

export function LoginPage({ info, onDone }: { info: AuthInfo; onDone: () => Promise<void> }) {
  const [view, setView] = useState<LoginView>(info.needsSetup ? 'setup' : 'login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const t = useT(authMsg);
  useEffect(() => setView(info.needsSetup ? 'setup' : 'login'), [info.needsSetup]);

  const creating = view !== 'login';
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (creating && password !== repeat) return setError(t('passwordMismatch'));
    setBusy(true);
    setError(null);
    try {
      await authApi[view](username.trim(), password);
      await onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('failed'));
      // somebody else finished the setup in the meantime: show the login instead
      if (err instanceof ApiError && err.code === 'setup_done') await onDone();
    } finally {
      setBusy(false);
    }
  };
  const switchTo = (v: LoginView) => {
    setView(v);
    setError(null);
    setPassword('');
    setRepeat('');
  };

  return (
    <div className="auth-page" data-testid="auth-page" data-view={view}>
      <form className="card auth-card" onSubmit={submit}>
        <Brand />
        <h1>{t(view === 'setup' ? 'titleSetup' : view === 'signup' ? 'titleSignup' : 'titleLogin')}</h1>
        {view === 'setup' && <p className="small muted center">{t('setupIntro')}</p>}
        {view === 'signup' && <p className="small muted center">{t('signupIntro')}</p>}
        <div className="field">
          <label className="label" htmlFor="auth-username">{t('username')}</label>
          <input id="auth-username" type="text" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={40} required autoFocus data-testid="auth-username" />
        </div>
        <div className="field">
          <label className="label" htmlFor="auth-password">{t('password')}</label>
          <input id="auth-password" type={show ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={creating ? 'new-password' : 'current-password'} minLength={creating ? 8 : undefined} maxLength={200} required data-testid="auth-password" />
          {creating && <p className="hint">{t('passwordMin')}</p>}
        </div>
        {creating && (
          <div className="field">
            <label className="label" htmlFor="auth-repeat">{t('passwordRepeat')}</label>
            <input id="auth-repeat" type={show ? 'text' : 'password'} value={repeat} onChange={(e) => setRepeat(e.target.value)} autoComplete="new-password" maxLength={200} required data-testid="auth-repeat" />
          </div>
        )}
        <label className="auth-show small"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} data-testid="auth-show-password" /> {t('showPassword')}</label>
        {error && <p className="error-box" role="alert" data-testid="auth-error">{error}</p>}
        <button type="submit" className="btn primary big" disabled={busy} data-testid="auth-submit">{t(creating ? 'createAccount' : 'logIn')}</button>
        {view === 'login' && info.allowSignup && (
          <p className="small auth-switch">{t('noAccountYet')} <button type="button" className="link-btn" onClick={() => switchTo('signup')} data-testid="auth-to-signup">{t('createAccount')}</button></p>
        )}
        {view === 'signup' && (
          <p className="small auth-switch">{t('haveAccount')} <button type="button" className="link-btn" onClick={() => switchTo('login')} data-testid="auth-to-login">{t('logIn')}</button></p>
        )}
        <LanguageSwitch />
      </form>
    </div>
  );
}

export function AuthGate({ children }: { children: ReactNode }) {
  const [info, setInfo] = useState<AuthInfo | null>(null);
  const [loaded, setLoaded] = useState(false);
  const t = useT(authMsg);

  const refresh = useCallback(async () => {
    try {
      setInfo(await authApi.info());
    } catch {
      // older server or no connection: let the app start and report its own error
      setInfo(null);
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    void refresh();
    // a 401 in the middle of a session (expired, logged out elsewhere): ask again and show the login
    const onUnauthorized = () => void refresh();
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, [refresh]);

  const logout = useCallback(async () => {
    await authApi.logout().catch(() => {});
    await refresh();
  }, [refresh]);

  const value = useMemo(() => ({ info, refresh, logout }), [info, refresh, logout]);

  if (!loaded) return <div className="boot"><div className="boot-spinner" aria-label={t('loading')} /></div>;
  if (info?.mode === 'local' && !info.user) return <LoginPage info={info} onDone={refresh} />;
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}
