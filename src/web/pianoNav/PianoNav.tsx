// Piano navigation, the React side: installs the state machine (machine.ts) as the bus interceptor, carries out
// what it decides (router, the page's actions from registry.ts, a focus ring for Cis/Dis, the hint labels of F,
// aborting a run) and shows the overlay at the bottom while the command mode is open. Mounted once in the shell.

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { noteName, pitchClassName, type NoteNaming } from '../../shared/music';
import { instrumentRange } from '../../shared/settings';
import { useT } from '../i18n';
import { bus } from '../midi/bus';
import { useApp } from '../state';
import { HINT_KEYS, HINT_PAGE_SIZE, readingOrder, type HintLabel } from './hints';
import { abortAllowed, HOLD_MS, leaderKeys, PianoNavMachine, TIMEOUT_MS, WHITE_PCS, type ActionKey, type Menu } from './machine';
import { pianoNavMsg } from './pianoNav.i18n';
import { currentActions, isPianoNavLocked, musicLow, musicPitches, onPianoNavLock, pianoNavAbort, setPianoNavEnabled, type PianoAction } from './registry';
import './pianoNav.css';

export interface NavTarget {
  to: string;
  label: string;
}

const FOCUSABLE = 'button, a[href], summary, input[type="checkbox"], input[type="radio"], [role="button"]';
/** what hint mode labels: buttons and links (in <main> and the nav) */
const HINTABLE = 'button, a[href], summary, [role="button"]';
const BLACK_PCS = [1, 3, 6, 8, 10];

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

function resolveMain(): PianoAction | null {
  const reg = currentActions();
  if (reg && reg.main !== undefined) return reg.main;
  const el = domMain();
  return el ? { label: textOf(el), run: () => el.click() } : null;
}

const keyAction = (key: ActionKey): PianoAction | null => currentActions()?.[key === 'D' ? 'keyD' : 'keyE'] ?? null;

/**
 * The buttons and links hint mode labels: visible in the viewport and not covered (by the chat, a sticky bar), in
 * reading order. The hint card itself (`own`) does not count as a cover: what lies under it still gets a label
 * (drawn above the card), or it could not be reached at all – there is no scrolling from the piano.
 */
function collectHintTargets(own: Element | null): HTMLElement[] {
  const roots = [document.getElementById('main'), ...document.querySelectorAll('nav')].filter((r): r is HTMLElement => !!r);
  const seen = new Set<Element>();
  const items: { el: HTMLElement; top: number; left: number }[] = [];
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  for (const root of roots) {
    for (const el of root.querySelectorAll(HINTABLE)) {
      // the keys of the on-screen keyboard are notes, not commands
      if (seen.has(el) || el.closest('.keyboard') || !usable(el)) continue;
      seen.add(el);
      // a button inside a labelled link (or the other way round) is one target
      if (el.parentElement?.closest(HINTABLE) && seen.has(el.parentElement.closest(HINTABLE)!)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4 || r.bottom <= 0 || r.top >= vh || r.right <= 0 || r.left >= vw) continue;
      const x = (Math.max(r.left, 0) + Math.min(r.right, vw)) / 2;
      const y = (Math.max(r.top, 0) + Math.min(r.bottom, vh)) / 2;
      const hit = document.elementFromPoint(x, y);
      if (hit && !el.contains(hit) && !hit.contains(el) && !own?.contains(hit)) continue;
      items.push({ el, top: r.top, left: r.left });
    }
  }
  return readingOrder(items).map((i) => i.el);
}

interface HintState {
  page: number;
  pages: number;
  labels: HintLabel[];
  prefix: number | null;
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
  const [hints, setHints] = useState<HintState | null>(null);
  const [holding, setHolding] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const focusEl = useRef<HTMLElement | null>(null);
  const machineRef = useRef<PianoNavMachine | null>(null);
  const targetsRef = useRef<HTMLElement[]>([]);
  const flashTimer = useRef(0);

  const inst = useMemo(() => instrumentRange(settings), [settings]);
  const cfg = useRef({ enabled, inst });
  cfg.current = { enabled, inst };
  const navRef = useRef(nav);
  navRef.current = nav;
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const tRef = useRef(t);
  tRef.current = t;

  useEffect(() => setPianoNavEnabled(enabled), [enabled]);

  useEffect(() => {
    const clearFocus = () => {
      focusEl.current?.classList.remove('piano-focus');
      focusEl.current = null;
      setFocusLabel(null);
    };
    const showFlash = (text: string) => {
      setFlash(text);
      window.clearTimeout(flashTimer.current);
      flashTimer.current = window.setTimeout(() => setFlash(null), 1800);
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
    const leader = () => leaderKeys(cfg.current.inst.low, cfg.current.inst.high, musicLow()).keys;
    const machine = new PianoNavMachine({
      config: () => {
        const keys = leader();
        return { enabled: cfg.current.enabled, locked: isPianoNavLocked(), abortable: !!pianoNavAbort() && abortAllowed(keys, musicPitches()), leader: keys };
      },
      deliver: (e) => bus.deliver(e),
      heldCount: () => bus.held.size,
      hasAction: (key) => !!keyAction(key),
      effect: (e) => {
        switch (e.type) {
          case 'open':
            return setMenu('root');
          case 'menu':
            if (e.menu === 'hint') clearFocus();
            setHints(null);
            return setMenu(e.menu);
          case 'close':
            setMenu(null);
            setHints(null);
            targetsRef.current = [];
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
          case 'action':
            clearFocus();
            return keyAction(e.key)?.run();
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
          case 'hints':
            return setHints({ page: e.page, pages: e.pages, labels: e.labels, prefix: e.prefix });
          case 'hintPick': {
            const el = targetsRef.current[e.index];
            if (el?.isConnected) {
              el.classList.add('piano-picked');
              window.setTimeout(() => el.classList.remove('piano-picked'), 450);
              el.click();
            }
            return;
          }
          case 'hold':
            return setHolding(e.on);
          case 'abort': {
            setHolding(false);
            const abort = pianoNavAbort();
            if (!abort) return;
            abort();
            return showFlash(tRef.current('aborted'));
          }
          case 'ignored':
            return;
        }
      },
    });
    machineRef.current = machine;
    const offIntercept = bus.intercept((e) => machine.handle(e));
    const offLock = onPianoNavLock(() => {
      if (isPianoNavLocked()) machine.close('locked');
      else machine.cancelHold();
    });
    return () => {
      offIntercept();
      offLock();
      machine.dispose();
      machineRef.current = null;
      clearFocus();
      window.clearTimeout(flashTimer.current);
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
    const rerender = () => setTick((n) => n + 1);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', rerender);
    // the hint labels move with the page (also when <main> is the scroll container)
    document.addEventListener('scroll', rerender, { passive: true, capture: true });
    const timer = window.setInterval(rerender, 250);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', rerender);
      document.removeEventListener('scroll', rerender, { capture: true });
      window.clearInterval(timer);
    };
  }, [menu]);

  // hint mode: count the targets once its (small) card is on screen; the card then takes the edge of the window
  // (bottom or top) that covers fewer of them
  const [hintPlace, setHintPlace] = useState<'bottom' | 'top'>('bottom');
  useLayoutEffect(() => {
    if (menu !== 'hint' || hints) return;
    const card = document.querySelector<HTMLElement>('.piano-nav.hint');
    const targets = collectHintTargets(card);
    targetsRef.current = targets;
    if (card) {
      const c = card.getBoundingClientRect();
      const gap = 12;
      const covered = (top: number, bottom: number) =>
        targets.filter((el) => {
          const r = el.getBoundingClientRect();
          return r.bottom > top && r.top < bottom && r.right > c.left && r.left < c.right;
        }).length;
      const atBottom = covered(window.innerHeight - c.height - gap, window.innerHeight);
      const atTop = covered(0, c.height + gap);
      setHintPlace(atTop < atBottom ? 'top' : 'bottom');
    }
    machineRef.current?.setHintCount(targets.length);
  }, [menu, hints]);

  const lk = leaderKeys(inst.low, inst.high, musicLow());
  const leaderName = t(lk.zone === 'low' ? 'leaderLow' : 'leaderHigh', { a: pitchClassName(lk.keys[0], naming), b: pitchClassName(lk.keys[1], naming) });
  const state_ = (
    <div hidden data-testid="piano-nav-state" data-enabled={String(enabled)} data-open={String(!!menu)} data-menu={menu ?? ''} data-holding={String(holding)} data-hints={hints ? hints.labels.length : ''} />
  );
  const pill = (holding || flash) && (
    <div className={`piano-nav-pill${holding ? ' holding' : ''}`} role="status" data-testid={holding ? 'piano-nav-holding' : 'piano-nav-flash'}>
      {holding ? t('holdToStop') : flash}
      {holding && <i style={{ animationDuration: `${HOLD_MS}ms` }} />}
    </div>
  );
  if (!menu) return <>{state_}{pill}</>;

  // black keys by their sharp names (Cis/Dis, C♯/D♯): they move forward and back, nothing is flat here
  const key = (pc: number) => pitchClassName(pc, naming, 0, BLACK_PCS.includes(pc) ? 1 : 0);
  const left = Math.max(0, Math.ceil(((machineRef.current?.deadline ?? 0) - performance.now()) / 1000));
  const head = (title: ReactNode, extra?: string) => (
    <>
      <header className="piano-nav-head">
        <strong>{title}</strong>
        {extra && <span className="muted small" data-testid="piano-nav-page">{extra}</span>}
        <span className="muted small" data-testid="piano-nav-left">{t('secondsLeft', { s: left })}</span>
      </header>
      <div className="piano-nav-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, (left / (TIMEOUT_MS / 1000)) * 100)}%` }} /></div>
    </>
  );

  if (menu === 'hint') {
    const labels = hints?.labels ?? [];
    const prefix = hints?.prefix ?? null;
    const page = hints?.page ?? 0;
    const pages = hints?.pages ?? 1;
    const offset = page * HINT_PAGE_SIZE;
    const firstKeys = new Set(labels.filter((l) => prefix === null || l[0] === prefix).map((l) => (prefix === null ? l[0] : l[1])));
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    // a label whose spot lies on the hint card goes to the card's edge, so the card's own text stays readable
    const card = document.querySelector('.piano-nav.hint')?.getBoundingClientRect();
    const onCard = (x: number, y: number) => !!card && x >= card.left && x <= card.right && y >= card.top - 6 && y <= card.bottom;
    const clearOfCard = (y: number) => (card ? (hintPlace === 'top' ? card.bottom + 14 : card.top - 10) : y);
    return (
      <>
        {state_}
        <div className="piano-hints" data-testid="piano-hints" aria-hidden="true">
          {labels.map((l, i) => {
            const el = targetsRef.current[offset + i];
            if (!el?.isConnected) return null;
            if (prefix !== null && (l.length < 2 || l[0] !== prefix)) return null;
            const r = el.getBoundingClientRect();
            if (r.bottom <= 0 || r.top >= vh || r.right <= 0 || r.left >= vw) return null;
            const nextKey = prefix === null ? l[0] : l[1];
            // a low target (a text link) gets its label beside it, so the text stays readable; others at the top left
            const side = r.height < 30 && r.left > 72;
            const x = side ? r.left - 4 : Math.max(4, r.left);
            const y0 = side ? r.top + r.height / 2 : Math.max(12, r.top);
            const y = onCard(x, y0) ? clearOfCard(y0) : y0;
            return (
              <span
                key={i} className={`piano-hint ${nextKey >= 72 ? 'upper' : 'middle'}${l.length === 2 ? ' pair' : ''}${side ? ' side' : ''}`}
                style={{ top: y, left: x }} data-testid="piano-hint" data-label={l.join(',')} data-target={textOf(el).slice(0, 60)}
              >
                {l.map((p, k) => <b key={k} className={prefix !== null && k === 0 ? 'done' : ''}>{noteName(p, naming)}</b>)}
              </span>
            );
          })}
        </div>
        <section className="piano-nav hint" data-testid="piano-nav" data-menu="hint" data-place={hintPlace} role="dialog" aria-modal="false" aria-label={t('title')}>
          {head(<><span className="crumb">{t('title')} › </span>{t('hintTitle')}</>, pages > 1 ? t('pageOf', { page: page + 1, pages }) : undefined)}
          <div className="piano-nav-body hint-body">
            <TwoOctaves used={firstKeys} naming={naming} aria={t('hintKeysAria')} />
            <div className="hint-text">
              <p className="small" data-testid="piano-nav-hint-text">
                {hints && !labels.length ? t('hintNone') : prefix !== null ? t('hintSecond', { key: noteName(prefix, naming) }) : t('hintPlay', { c: noteName(60, naming) })}
              </p>
              <p className="muted small">
                {pages > 1 && <>{t('hintPage', { prev: key(1), next: key(3) })} · </>}
                {t('hintLeave', { a: key(9) })}
              </p>
            </div>
          </div>
        </section>
      </>
    );
  }

  const main = menu === 'root' ? resolveMain() : null;
  const actD = menu === 'root' ? keyAction('D') : null;
  const actE = menu === 'root' ? keyAction('E') : null;
  type Row = { pc: number; text: string; kind: 'main' | 'nav' | 'move' | 'act' | 'none'; testId: string; wide?: boolean };
  const rows: Row[] = menu === 'go'
    ? nav.slice(0, 7).map((n, i) => ({ pc: WHITE_PCS[i], text: n.label, kind: 'nav' as const, testId: `piano-nav-go-${i}` }))
    : [
      { pc: 0, text: focusLabel ? t('focused', { label: focusLabel }) : main ? t('main', { label: main.label }) : t('noMain'), kind: focusLabel || main ? 'main' : 'none', testId: 'piano-nav-main', wide: true },
      { pc: 2, text: actD ? actD.label : t('nothingHere'), kind: actD ? 'act' : 'none', testId: 'piano-nav-d' },
      { pc: 4, text: actE ? actE.label : t('nothingHere'), kind: actE ? 'act' : 'none', testId: 'piano-nav-e' },
      { pc: 5, text: t('hints'), kind: 'nav', testId: 'piano-nav-hints' },
      { pc: 7, text: t('go'), kind: 'nav', testId: 'piano-nav-go' },
      { pc: 9, text: currentActions()?.back?.label ?? t('back'), kind: 'nav', testId: 'piano-nav-back' },
      { pc: 11, text: t('today'), kind: 'nav', testId: 'piano-nav-today' },
      { pc: 1, text: t('focusPrev'), kind: 'move', testId: 'piano-nav-prev' },
      { pc: 3, text: t('focusNext'), kind: 'move', testId: 'piano-nav-next' },
    ];
  const mapped = new Map(rows.filter((r) => r.kind !== 'none').map((r) => [r.pc, r.kind]));

  return (
    <>
      {state_}
      {pill}
      <section className="piano-nav" data-testid="piano-nav" data-menu={menu} data-has-main={String(!!main || !!focusLabel)} role="dialog" aria-modal="false" aria-label={t('title')}>
        {head(menu === 'go' ? `${t('title')} › ${t('goTitle')}` : t('title'))}
        <div className="piano-nav-body">
          <OctaveKeys mapped={mapped} label={key} aria={t('keysAria')} />
          <ul className="piano-nav-list">
            {rows.map((r) => (
              <li key={r.testId} className={`piano-nav-row ${r.kind}${r.wide ? ' wide' : ''}`} data-testid={r.testId}>
                <kbd className={BLACK_PCS.includes(r.pc) ? 'black' : ''}>{key(r.pc)}</kbd>
                <span>{r.text}</span>
              </li>
            ))}
          </ul>
        </div>
        <p className="muted small piano-nav-foot">
          {t('anyOctave')} {t('closeHint', { leader: leaderName, s: TIMEOUT_MS / 1000 })}.
        </p>
        {menu === 'root' && <p className="muted small piano-nav-foot" data-testid="piano-nav-hold-hint">{t('holdHint', { leader: leaderName })}</p>}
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

/** The two octaves of the hint labels (c¹ … h²): the keys that label something now are tinted, the Cs named. */
function TwoOctaves({ used, naming, aria }: { used: Set<number>; naming: NoteNaming; aria: string }) {
  const w = 16;
  const h = 52;
  return (
    <svg className="piano-nav-keys two" viewBox={`0 0 ${w * 14 + 2} ${h + 2}`} role="img" aria-label={aria}>
      {HINT_KEYS.map((p, i) => (
        <g key={p}>
          <rect x={1 + i * w} y={1} width={w} height={h} rx={2} className={`w ${used.has(p) ? (p >= 72 ? 'upper' : 'middle') : ''}`} />
          {p % 12 === 0 && <text x={1 + i * w + w / 2} y={h - 5} textAnchor="middle" className="wl on">{noteName(p, naming)}</text>}
        </g>
      ))}
      {[0, 7].flatMap((o) => BLACKS.map((b) => (
        <rect key={`${o}-${b.pc}`} x={1 + (o + b.after + 1) * w - 5} y={1} width={10} height={h * 0.58} rx={1.5} className="b" />
      )))}
    </svg>
  );
}
