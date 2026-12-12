// Piano navigation, the React side: installs the state machine (machine.ts) as the bus interceptor, carries out
// what it decides (router, the page's actions from registry.ts, a focus ring for Cis/Dis) and shows the overlay
// at the bottom while the command mode is open. Mounted once in the shell.

import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { noteName, pitchClassName } from '../../shared/music';
import { instrumentRange } from '../../shared/settings';
import { useT } from '../i18n';
import { bus } from '../midi/bus';
import { useApp } from '../state';
import { leaderKeys, PianoNavMachine, TIMEOUT_MS, WHITE_PCS, type Menu } from './machine';
import { pianoNavMsg } from './pianoNav.i18n';
import { currentActions, isPianoNavLocked, musicLow, onPianoNavLock, setPianoNavEnabled } from './registry';
import './pianoNav.css';

export interface NavTarget {
  to: string;
  label: string;
}

const FOCUSABLE = 'button, a[href], summary, input[type="checkbox"], input[type="radio"], [role="button"]';

function usable(el: Element): el is HTMLElement {
  if (!(el instanceof HTMLElement) || !el.isConnected) return false;
  if ((el as HTMLButtonElement).disabled || el.closest('[inert], [hidden], [aria-hidden="true"]')) return false;
  if (!el.getClientRects().length) return false;
  return getComputedStyle(el).visibility !== 'hidden';
}

const textOf = (el: HTMLElement) => (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim();

/** The page's primary button when the page registered nothing: `[data-piano-main]` first, then the first `.btn.primary`. */
function domMain(): HTMLElement | null {
  const root = document.getElementById('main');
  if (!root) return null;
  const list = [...root.querySelectorAll('[data-piano-main], .btn.primary')].filter(usable);
  return list.find((el) => el.hasAttribute('data-piano-main')) ?? list[0] ?? null;
}

function resolveMain(): { label: string; run: () => void } | null {
  const reg = currentActions();
  if (reg && reg.main !== undefined) return reg.main;
  const el = domMain();
  return el ? { label: textOf(el), run: () => el.click() } : null;
}

export function PianoNav({ nav }: { nav: NavTarget[] }) {
  const { state } = useApp();
  const navigate = useNavigate();
  const t = useT(pianoNavMsg);
  const settings = state.settings;
  const naming = settings.naming;
  const enabled = settings.pianoNav ?? true;
  const [menu, setMenu] = useState<Menu | null>(null);
  const [, setTick] = useState(0);
  const [focusLabel, setFocusLabel] = useState<string | null>(null);
  const focusEl = useRef<HTMLElement | null>(null);
  const machineRef = useRef<PianoNavMachine | null>(null);

  const inst = useMemo(() => instrumentRange(settings), [settings]);
  const cfg = useRef({ enabled, inst });
  cfg.current = { enabled, inst };
  const navRef = useRef(nav);
  navRef.current = nav;
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;

  useEffect(() => setPianoNavEnabled(enabled), [enabled]);

  useEffect(() => {
    const clearFocus = () => {
      focusEl.current?.classList.remove('piano-focus');
      focusEl.current = null;
      setFocusLabel(null);
    };
    const moveFocus = (dir: -1 | 1) => {
      const root = document.getElementById('main');
      if (!root) return;
      const list = [...root.querySelectorAll(FOCUSABLE)].filter(usable);
      if (!list.length) return;
      const cur = focusEl.current && list.includes(focusEl.current) ? focusEl.current : list.includes(document.activeElement as HTMLElement) ? (document.activeElement as HTMLElement) : null;
      const i = cur ? list.indexOf(cur) : dir > 0 ? -1 : list.length;
      const next = list[(i + dir + list.length) % list.length];
      focusEl.current?.classList.remove('piano-focus');
      focusEl.current = next;
      next.classList.add('piano-focus');
      next.focus({ preventScroll: true });
      next.scrollIntoView({ block: 'nearest' });
      setFocusLabel(textOf(next));
    };
    const back = () => {
      const reg = currentActions()?.back;
      if (reg) return reg.run();
      const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
      if (idx > 0) navigateRef.current(-1);
      else navigateRef.current('/');
    };
    const machine = new PianoNavMachine({
      config: () => ({ enabled: cfg.current.enabled, locked: isPianoNavLocked(), leader: leaderKeys(cfg.current.inst.low, cfg.current.inst.high, musicLow()).keys }),
      deliver: (e) => bus.deliver(e),
      heldCount: () => bus.held.size,
      effect: (e) => {
        switch (e.type) {
          case 'open':
            return setMenu('root');
          case 'menu':
            return setMenu(e.menu);
          case 'close':
            setMenu(null);
            // the focus ring stays only for the button that was just pressed
            if (e.reason !== 'command') clearFocus();
            return;
          case 'main': {
            const el = focusEl.current;
            if (el?.isConnected) {
              clearFocus();
              el.click();
              return;
            }
            clearFocus();
            return resolveMain()?.run();
          }
          case 'back':
            clearFocus();
            return back();
          case 'today':
            clearFocus();
            return navigateRef.current('/');
          case 'go': {
            clearFocus();
            const target = navRef.current[e.index];
            if (target) navigateRef.current(target.to);
            return;
          }
          case 'focus':
            return moveFocus(e.dir);
          case 'ignored':
            return;
        }
      },
    });
    machineRef.current = machine;
    const offIntercept = bus.intercept((e) => machine.handle(e));
    const offLock = onPianoNavLock(() => isPianoNavLocked() && machine.close('locked'));
    return () => {
      offIntercept();
      offLock();
      machine.dispose();
      machineRef.current = null;
      clearFocus();
    };
  }, []);

  // switched off in Settings: close at once
  useEffect(() => {
    if (!enabled) machineRef.current?.close('locked');
  }, [enabled]);

  // open: Esc closes; the countdown and the page's labels are kept up to date
  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') machineRef.current?.close('escape');
    };
    window.addEventListener('keydown', onKey);
    const timer = window.setInterval(() => setTick((n) => n + 1), 250);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.clearInterval(timer);
    };
  }, [menu]);

  const lk = leaderKeys(inst.low, inst.high, musicLow());
  const leaderName = t(lk.zone === 'low' ? 'leaderLow' : 'leaderHigh', { a: pitchClassName(lk.keys[0], naming), b: pitchClassName(lk.keys[1], naming) });
  const state_ = <div hidden data-testid="piano-nav-state" data-enabled={String(enabled)} data-open={String(!!menu)} data-menu={menu ?? ''} />;
  if (!menu) return state_;

  // black keys by their sharp names (Cis/Dis, C♯/D♯): they move forward and back, nothing is flat here
  const key = (pc: number) => pitchClassName(pc, naming, 0, [1, 3, 6, 8, 10].includes(pc) ? 1 : 0);
  const left = Math.max(0, Math.ceil(((machineRef.current?.deadline ?? 0) - performance.now()) / 1000));
  const main = menu === 'root' ? resolveMain() : null;
  type Row = { pc: number; text: string; kind: 'main' | 'nav' | 'move' | 'none'; testId: string; wide?: boolean };
  const rows: Row[] = menu === 'go'
    ? nav.slice(0, 7).map((n, i) => ({ pc: WHITE_PCS[i], text: n.label, kind: 'nav' as const, testId: `piano-nav-go-${i}` }))
    : [
      { pc: 0, text: focusLabel ? t('focused', { label: focusLabel }) : main ? t('main', { label: main.label }) : t('noMain'), kind: focusLabel || main ? 'main' : 'none', testId: 'piano-nav-main' },
      { pc: 9, text: currentActions()?.back?.label ?? t('back'), kind: 'nav', testId: 'piano-nav-back' },
      { pc: 11, text: t('today'), kind: 'nav', testId: 'piano-nav-today' },
      { pc: 7, text: t('go'), kind: 'nav', testId: 'piano-nav-go', wide: true },
      { pc: 1, text: t('focusPrev'), kind: 'move', testId: 'piano-nav-prev' },
      { pc: 3, text: t('focusNext'), kind: 'move', testId: 'piano-nav-next' },
    ];
  const mapped = new Map(rows.filter((r) => r.kind !== 'none').map((r) => [r.pc, r.kind]));

  return (
    <>
      {state_}
      <section className="piano-nav" data-testid="piano-nav" data-menu={menu} data-has-main={String(!!main || !!focusLabel)} role="dialog" aria-modal="false" aria-label={t('title')}>
        <header className="piano-nav-head">
          <strong>{menu === 'go' ? `${t('title')} › ${t('goTitle')}` : t('title')}</strong>
          <span className="muted small" data-testid="piano-nav-left">{t('secondsLeft', { s: left })}</span>
        </header>
        <div className="piano-nav-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, (left / (TIMEOUT_MS / 1000)) * 100)}%` }} /></div>
        <div className="piano-nav-body">
          <OctaveKeys mapped={mapped} label={key} aria={t('keysAria')} />
          <ul className="piano-nav-list">
            {rows.map((r) => (
              <li key={r.testId} className={`piano-nav-row ${r.kind}${r.wide ? ' wide' : ''}`} data-testid={r.testId}>
                <kbd className={[1, 3, 6, 8, 10].includes(r.pc) ? 'black' : ''}>{key(r.pc)}</kbd>
                <span>{r.text}</span>
              </li>
            ))}
          </ul>
        </div>
        <p className="muted small piano-nav-foot">{t('anyOctave')} {t('closeHint', { leader: leaderName, s: TIMEOUT_MS / 1000 })}</p>
      </section>
    </>
  );
}

const BLACKS = [
  { pc: 1, after: 0 },
  { pc: 3, after: 1 },
  { pc: 6, after: 3 },
  { pc: 8, after: 4 },
  { pc: 10, after: 5 },
];

/** One octave, the keys that do something tinted and named. */
function OctaveKeys({ mapped, label, aria }: { mapped: Map<number, string>; label: (pc: number) => string; aria: string }) {
  const w = 30;
  const h = 84;
  return (
    <svg className="piano-nav-keys" viewBox={`0 0 ${w * 7 + 2} ${h + 2}`} role="img" aria-label={aria}>
      {WHITE_PCS.map((pc, i) => (
        <g key={pc}>
          <rect x={1 + i * w} y={1} width={w} height={h} rx={3} className={`w ${mapped.get(pc) ?? ''}`} />
          <text x={1 + i * w + w / 2} y={h - 8} textAnchor="middle" className={`wl ${mapped.has(pc) ? 'on' : ''}`}>{label(pc)}</text>
        </g>
      ))}
      {BLACKS.map((b) => (
        <rect key={b.pc} x={1 + (b.after + 1) * w - 9} y={1} width={18} height={h * 0.58} rx={2} className={`b ${mapped.get(b.pc) ?? ''}`} />
      ))}
    </svg>
  );
}
