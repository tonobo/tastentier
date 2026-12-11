import { useMemo } from 'react';
import { excerptScore } from '../../../shared/excerpt';
import { quote } from '../../../shared/format';
import type { ChatWidget } from '../../../shared/teacherChat';
import { ScoreView } from '../../components/ScoreView';
import { useLang, useT } from '../../i18n';
import { useApp } from '../../state';
import { widgetMsg } from './widgets.i18n';

type ExcerptData = Extract<ChatWidget, { type: 'score_excerpt' }>;

/** A few bars of a piece, engraved with the notation of the practice page (only those bars, only that hand). */
export function ScoreExcerptWidget({ widget }: { widget: ExcerptData }) {
  const { findScore, state } = useApp();
  const t = useT(widgetMsg);
  const lang = useLang();
  const score = findScore(widget.scoreId);
  const excerpt = useMemo(() => {
    if (!score) return null;
    try {
      return excerptScore(score, widget.fromBar, widget.toBar, widget.hand ?? 'both');
    } catch {
      return null;
    }
  }, [score, widget.fromBar, widget.toBar, widget.hand]);
  const bars = widget.fromBar === widget.toBar ? t('barOne', { a: widget.fromBar }) : t('barRange', { a: widget.fromBar, b: widget.toBar });
  const hand = widget.hand === 'left' ? t('leftHand') : widget.hand === 'right' ? t('rightHand') : '';
  const what = [score ? t('excerptOf', { bars, piece: quote(score.title, lang) }) : bars, hand].filter(Boolean).join(' · ');
  return (
    <figure className="chat-widget widget-excerpt" data-testid="widget-excerpt" data-score={widget.scoreId} data-bars={`${widget.fromBar}-${widget.toBar}`} data-hand={widget.hand ?? 'both'}>
      {excerpt && excerpt.notes.length ? (
        <div className="widget-excerpt-score" role="group" aria-label={t('excerptAria', { what })}>
          <ScoreView score={excerpt} naming={state.settings.naming} compact fitContent showFingering />
        </div>
      ) : (
        <p className="muted" data-testid="widget-excerpt-missing">{t('excerptMissing')}</p>
      )}
      <figcaption>
        <span className="widget-excerpt-what">{what}</span>
        {widget.caption && <span className="widget-caption">{widget.caption}</span>}
      </figcaption>
    </figure>
  );
}
