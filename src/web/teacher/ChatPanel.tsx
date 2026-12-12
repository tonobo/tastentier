// The Tastentier in the corner of every page and the chat it opens: a floating panel anchored bottom right on wide
// screens, a full-screen sheet on phones. The panel shows the shared chat (TeacherChatProvider), so a run goes on when
// it closes; the mascot then thinks while a run works and wears a dot when an answer came in unseen.
//
// The panel sends what the learner sees with each message (the page context, see pageContext.ts) and shows it as a
// chip above the message box, which the learner can remove. Escape closes it, the focus stays inside while it is
// open and goes back to the mascot afterwards. On /lehrer the full chat is the page itself: no mascot there.

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { formatDate } from '../../shared/i18n/core';
import type { ThreadId } from '../../shared/teacherChat';
import { Mascot } from '../components/Mascot';
import { useLang, useT } from '../i18n';
import { useMascotMotion } from '../mascot/AnimatedMascot';
import { teacherMsg } from '../pages/Teacher.i18n';
import '../pages/teacher.css';
import { useApp } from '../state';
import { ChatConversation, type ChatConversationHandle } from './ChatConversation';
import { contextKey, contextLabel, contextMsg, routeContext, usePageContext } from './pageContext';
import { launcherLift } from './launcherClearance';
import { useChatViewer, useSharedTeacherChat } from './TeacherChatProvider';
import { threadTitle } from './ThreadList';
import './chatPanel.css';

const FOCUSABLE = 'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

type T = ReturnType<typeof useT<typeof teacherMsg.de>>;

function Icon({ d }: { d: string }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18"><path d={d} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}
const ICONS = {
  history: 'M12 7v5l3 2M3.5 12a8.5 8.5 0 1 0 2.5-6M3 4v4h4',
  new: 'M12 5v14M5 12h14',
  expand: 'M4 12h16M8 8l-4 4 4 4M16 8l4 4-4 4',
  full: 'M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7',
  close: 'M6 6l12 12M18 6 6 18',
};

function HeadButton({ label, icon, onClick, testid, pressed, expanded }: { label: string; icon: keyof typeof ICONS; onClick: () => void; testid: string; pressed?: boolean; expanded?: boolean }) {
  return (
    <button
      type="button" className="panel-icon" onClick={onClick} aria-label={label} title={label} data-testid={testid}
      {...(pressed !== undefined ? { 'aria-pressed': pressed } : {})} {...(expanded !== undefined ? { 'aria-expanded': expanded } : {})}
    >
      <Icon d={ICONS[icon]} />
    </button>
  );
}

/** The chats as a list inside the panel. */
function History({ t, onPick }: { t: T; onPick: (id: ThreadId) => void }) {
  const { chat } = useSharedTeacherChat();
  const lang = useLang();
  const live = chat.threads.filter((th) => !th.archived);
  return (
    <nav className="panel-history" aria-label={t('panelHistoryTitle')} data-testid="panel-history-list">
      <h2 className="panel-history-title">{t('panelHistoryTitle')}</h2>
      {live.length === 0 ? <p className="muted small">{t('panelHistoryEmpty')}</p> : (
        <ul>
          {live.map((th) => (
            <li key={th.id}>
              <button
                type="button" className={`panel-thread${th.id === chat.currentId ? ' current' : ''}`} aria-current={th.id === chat.currentId ? 'true' : undefined}
                onClick={() => onPick(th.id)} data-testid="panel-thread" data-id={th.id}
              >
                <span className="panel-thread-name">{threadTitle(th, t)}</span>
                <span className="panel-thread-meta">
                  {th.activeRunId ? <><i className="pulse" aria-hidden="true" /> {t('threadRunning')}</> : formatDate(lang, new Date(th.updatedAt), { day: 'numeric', month: 'short' })}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </nav>
  );
}

function Panel({ onClose }: { onClose: (focusLauncher: boolean) => void }) {
  const shared = useSharedTeacherChat();
  const { chat, wide, setWide } = shared;
  const { teacher, state } = useApp();
  const t = useT(teacherMsg);
  const tc = useT(contextMsg);
  const lang = useLang();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const titleId = useId();
  const root = useRef<HTMLDivElement>(null);
  const conv = useRef<ChatConversationHandle>(null);
  const [history, setHistory] = useState(false);
  useChatViewer(true);

  // what the learner sees: the page's own description, else just where they are
  const published = usePageContext();
  const context = useMemo(() => published ?? routeContext(pathname), [published, pathname]);
  const key = contextKey(context);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const withContext = dismissed !== key;
  const label = contextLabel(context, tc);
  const enabled = !!teacher?.enabled;

  useEffect(() => {
    conv.current?.focus();
  }, []);

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const el = root.current;
    if (!el) return;
    if (e.key === 'Escape') {
      // a menu, the command list or a picture is open: Escape closes that first
      if (e.defaultPrevented || el.querySelector('.model-panel, .command-popup') || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      if (history) setHistory(false);
      else onClose(true);
      return;
    }
    if (e.key !== 'Tab') return;
    const items = Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((x) => x.offsetParent !== null || x === document.activeElement);
    if (!items.length) return;
    const first = items[0]!;
    const last = items[items.length - 1]!;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  const title = threadTitle(chat.current, t);
  return (
    <div
      ref={root} className={`assistant-panel teacher${wide ? ' wide' : ''}`} role="dialog" aria-modal="false" aria-labelledby={titleId}
      data-testid="chat-panel" data-wide={String(wide)} data-history={String(history)} data-enabled={String(enabled)} data-mode={chat.mode}
      data-busy={String(shared.active)} onKeyDown={onKeyDown}
    >
      <header className="panel-head">
        <div className="panel-titles">
          <h2 id={titleId} className="panel-name">{t('panelTitle')}</h2>
          <span className="panel-thread-title" data-testid="panel-thread-title">{title}</span>
        </div>
        <div className="panel-actions">
          <HeadButton label={t('panelHistory')} icon="history" onClick={() => setHistory((h) => !h)} testid="panel-history" expanded={history} />
          <HeadButton label={t('panelNew')} icon="new" onClick={() => { chat.newThread(); setHistory(false); conv.current?.focus(); }} testid="panel-new" />
          <span className="panel-expand-wrap">
            <HeadButton label={wide ? t('panelShrink') : t('panelExpand')} icon="expand" onClick={() => setWide(!wide)} testid="panel-expand" pressed={wide} />
          </span>
          <HeadButton label={t('panelFull')} icon="full" onClick={() => { onClose(false); navigate('/lehrer'); }} testid="panel-full" />
          <HeadButton label={t('panelClose')} icon="close" onClick={() => onClose(true)} testid="panel-close" />
        </div>
      </header>
      <div className="panel-body">
        {history && <History t={t} onPick={(id) => { chat.selectThread(id); setHistory(false); conv.current?.focus(); }} />}
        <ChatConversation
          ref={conv} chat={chat} t={t} lang={lang} enabled={enabled} className="panel-chat" ariaLabel={t('panelAria')} inputId="panel-input"
          placeholder={enabled ? t('placeholder') : t('placeholderDisabled')}
          commands={['review', 'weekly', 'new', 'stop', 'model']}
          context={withContext ? context : null}
          onNavigate={() => onClose(false)}
          empty={(
            <div className="panel-empty" data-testid="panel-empty">
              <Mascot stage={state.mascot.stage} size={96} mood="happy" title="" />
              <p>{enabled ? t('panelEmpty') : t('emptyDisabled')}</p>
            </div>
          )}
          aboveInput={withContext && label ? (
            <div className="context-chip" data-testid="context-chip" data-page={context.page}>
              <span>{t('contextChip')} <strong>{label}</strong></span>
              <button type="button" onClick={() => { setDismissed(key); conv.current?.focus(); }} aria-label={t('contextRemove')} title={t('contextRemove')} data-testid="context-chip-remove">✕</button>
            </div>
          ) : undefined}
        />
      </div>
    </div>
  );
}

/**
 * The mascot button never lies on an on-screen keyboard (or anything else marked `data-launcher-avoid`): where its
 * corner is taken – the keys docked at the bottom on phones, the keyboard scrolled into the corner on a narrow
 * window – it moves up and sits on top of it. Without room there it steps aside (the Teacher tab still leads to the chat).
 */
function useLauncherClearance(ref: React.RefObject<HTMLButtonElement | null>, on: boolean): void {
  useEffect(() => {
    const el = ref.current;
    if (!el || !on) return;
    let raf = 0;
    let timer = 0;
    const measure = () => {
      raf = 0;
      const cs = getComputedStyle(el);
      if (cs.display === 'none') return;
      // the corner the styles give it, without the lift
      const right = document.documentElement.clientWidth - parseFloat(cs.right);
      const bottom = document.documentElement.clientHeight - parseFloat(cs.bottom);
      const base = { left: right - parseFloat(cs.width), right, top: bottom - parseFloat(cs.height), bottom };
      if (![base.left, base.top].every(Number.isFinite)) return;
      const obstacles = Array.from(document.querySelectorAll<HTMLElement>('[data-launcher-avoid]'), (o) => o.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
      const { lift, fits } = launcherLift(base, obstacles);
      const value = `${lift}px`;
      if (el.style.getPropertyValue('--launcher-lift') !== value) el.style.setProperty('--launcher-lift', value);
      if (el.dataset.crowded !== String(!fits)) el.dataset.crowded = String(!fits);
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    // layout that settles a moment later (the bars of the page slide away when a run starts)
    const scheduleTwice = () => {
      schedule();
      window.clearTimeout(timer);
      timer = window.setTimeout(schedule, 280);
    };
    const resize = new ResizeObserver(scheduleTwice);
    const watched = new Set<Element>();
    const watch = () => {
      for (const o of document.querySelectorAll('[data-launcher-avoid]')) {
        if (watched.has(o)) continue;
        watched.add(o);
        resize.observe(o);
      }
      for (const o of watched) {
        if (o.isConnected) continue;
        watched.delete(o);
        resize.unobserve(o);
      }
      scheduleTwice();
    };
    const main = document.getElementById('main');
    if (main) resize.observe(main);
    const dom = new MutationObserver(watch);
    dom.observe(document.body, { childList: true, subtree: true });
    // the page says "a run is on" / "focus view" on <html>
    const root = new MutationObserver(scheduleTwice);
    root.observe(document.documentElement, { attributes: true });
    window.addEventListener('scroll', schedule, { passive: true, capture: true });
    window.addEventListener('resize', scheduleTwice);
    el.addEventListener('transitionend', schedule);
    watch();
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      resize.disconnect();
      dom.disconnect();
      root.disconnect();
      window.removeEventListener('scroll', schedule, { capture: true });
      window.removeEventListener('resize', scheduleTwice);
      el.removeEventListener('transitionend', schedule);
    };
  }, [ref, on]);
}

/** The mascot button and, when open, the panel. Mounted once in the shell. */
export function ChatDock() {
  const shared = useSharedTeacherChat();
  const { pathname } = useLocation();
  const { state } = useApp();
  const t = useT(teacherMsg);
  const motion = useMascotMotion();
  const launcher = useRef<HTMLButtonElement>(null);
  const onTeacherPage = pathname === '/lehrer';
  const { panelOpen, setPanelOpen, active, unseen } = shared;

  const close = (focusLauncher: boolean) => {
    setPanelOpen(false);
    if (focusLauncher) requestAnimationFrame(() => launcher.current?.focus());
  };
  useLauncherClearance(launcher, !onTeacherPage && !panelOpen);
  // a practice run or a drill round starts (html[data-practice-run], practiceFocus.ts): the panel folds back into the
  // mascot, so the music and the hands are free; the chat goes on and the mascot shows when an answer comes in
  useEffect(() => {
    if (!panelOpen) return;
    const html = document.documentElement;
    const mo = new MutationObserver(() => {
      if (html.hasAttribute('data-practice-run')) setPanelOpen(false);
    });
    mo.observe(html, { attributes: true, attributeFilter: ['data-practice-run'] });
    return () => mo.disconnect();
  }, [panelOpen, setPanelOpen]);
  if (onTeacherPage) return null;
  const status = active ? 'thinking' : unseen ? 'unseen' : 'idle';
  return (
    <>
      <button
        ref={launcher} type="button" className="chat-launcher" data-testid="chat-launcher" data-state={status} data-open={String(panelOpen)}
        aria-label={active ? `${t('launcherAria')} – ${t('launcherThinking')}` : unseen ? `${t('launcherAria')} – ${t('launcherUnseen')}` : t('launcherAria')}
        title={t('launcherAria')} aria-haspopup="dialog" aria-expanded={panelOpen} hidden={panelOpen}
        onClick={() => setPanelOpen(true)}
      >
        <Mascot stage={state.mascot.stage} size={60} move={active ? 'think' : undefined} motion={motion} title="" />
        {active && <span className="launcher-dots" aria-hidden="true"><i /><i /><i /></span>}
        {unseen && !active && <span className="launcher-dot" aria-hidden="true" />}
      </button>
      {panelOpen && <Panel onClose={close} />}
    </>
  );
}
