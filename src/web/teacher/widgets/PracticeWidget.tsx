import { Link } from 'react-router-dom';
import type { ChatWidget } from '../../../shared/teacherChat';
import { useT } from '../../i18n';
import { practiceHref } from './links';
import { widgetMsg } from './widgets.i18n';

type PracticeData = Extract<ChatWidget, { type: 'practice' }>;

/** "Jetzt üben": opens the practice page with the presets, or a lesson / trainer. */
export function PracticeWidget({ widget }: { widget: PracticeData }) {
  const t = useT(widgetMsg);
  const href = practiceHref(widget);
  const presets = widget.target.kind === 'piece'
    ? [
        widget.fromBar !== undefined ? (widget.toBar === undefined || widget.toBar === widget.fromBar ? t('barOne', { a: widget.fromBar }) : t('barRange', { a: widget.fromBar, b: widget.toBar })) : '',
        widget.hand === 'left' ? t('leftHand') : widget.hand === 'right' ? t('rightHand') : '',
        widget.mode ? t(widget.mode === 'learn' ? 'learnMode' : 'playMode') : '',
        widget.tempoPercent !== undefined && widget.mode !== 'learn' ? t('pct', { n: widget.tempoPercent }) : '',
      ].filter(Boolean).join(' · ')
    : t(widget.target.kind === 'lesson' ? 'lesson' : 'trainer');
  return (
    <div className="chat-widget widget-practice" data-testid="widget-practice" data-target={widget.target.kind}>
      <Link className="btn primary" to={href} data-testid="widget-practice-open">
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor" /></svg>
        <span>{widget.label}</span>
      </Link>
      {presets && <span className="widget-practice-presets muted small">{presets}</span>}
    </div>
  );
}
