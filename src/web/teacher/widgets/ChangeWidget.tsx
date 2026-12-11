import { useEffect, useState } from 'react';
import { api, ApiError } from '../../api';
import type { ChatWidget } from '../../../shared/teacherChat';
import { useT } from '../../i18n';
import { useApp } from '../../state';
import { widgetMsg } from './widgets.i18n';

type ChangeData = Extract<ChatWidget, { type: 'change' }>;

/** What the teacher changed (plan, focus, tempo, exercise, note …), with "Rückgängig" while that is still possible. */
export function ChangeWidget({ widget }: { widget: ChangeData }) {
  const t = useT(widgetMsg);
  const { refresh, refreshPlan } = useApp();
  const [undone, setUndone] = useState(!!widget.undone);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = widget.changeId;

  // the stored answer keeps the card as it was streamed: ask for the current state (undone since?)
  useEffect(() => {
    if (!id || widget.undone) return;
    let alive = true;
    api.teacherChange(id).then((r) => alive && r.change.undone && setUndone(true)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [id, widget.undone]);

  const undo = async () => {
    if (!id || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.undoTeacherChange(id);
      setUndone(true);
      // plan, directives, pieces and notes may have changed
      void refreshPlan().catch(() => {});
      void refresh().catch(() => {});
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`chat-widget widget-change${undone ? ' undone' : ''}`} data-testid="widget-change" data-change-id={id ?? ''} data-undone={String(undone)}>
      <svg className="widget-change-icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        {undone ? <path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          : <path d="M5 12.5 10 17 19 7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />}
      </svg>
      <div className="widget-change-body">
        <span className="tile-kicker">{undone ? t('undone') : t('changeKicker')}</span>
        <span className="widget-change-summary">{widget.summary}</span>
        {error && <span className="widget-change-error" role="alert" data-testid="widget-change-error">{error}</span>}
      </div>
      {id && !undone && (
        <button type="button" className="btn tiny" onClick={() => void undo()} disabled={busy} aria-label={t('undoAria', { summary: widget.summary })} data-testid="widget-change-undo">
          {busy ? t('undoing') : t('undo')}
        </button>
      )}
      {!id && <span className="muted small widget-change-final">{t('notUndoable')}</span>}
      <span className="visually-hidden" aria-live="polite">{undone ? t('undone') : ''}</span>
    </div>
  );
}
