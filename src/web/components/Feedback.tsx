import { Link } from 'react-router-dom';
import type { Tip } from '../../shared/learner/types';
import type { Feedback } from '../api';
import { defineMessages, formatDate } from '../../shared/i18n/core';
import { useLang, useT } from '../i18n';
import { SafeMarkdown } from './bits';

export const feedbackMsg = defineMessages({
  de: {
    session: 'Session-Rückblick',
    week: 'Wochenbrief',
    checkpoint: 'Standortbestimmung',
    fromTeacher: 'vom Lehrer',
    automatic: 'automatische Auswertung',
    automaticTitle: 'Aus deinen Übedaten berechnet, ohne Claude',
    practisePassage: 'Stelle üben',
    questionTeacher: 'Frage an dich:',
    questionAuto: 'Zum Nachspüren:',
    replyToTeacher: 'Dem Lehrer antworten',
    markRead: 'Gelesen',
  },
  en: {
    session: 'Session review',
    week: 'Weekly letter',
    checkpoint: 'Progress check',
    fromTeacher: 'from your teacher',
    automatic: 'automatic analysis',
    automaticTitle: 'Calculated from your practice data, without Claude',
    practisePassage: 'Practise this passage',
    questionTeacher: 'A question for you:',
    questionAuto: 'Something to notice:',
    replyToTeacher: 'Reply to the teacher',
    markRead: 'Mark as read',
  },
});

/** Where a tip leads: the practice page of its piece, opened on the passage and hand it talks about. */
export function tipLink(t: Tip): string | null {
  if (!t.scoreId) return null;
  const q = new URLSearchParams();
  const range = t.played ?? t.measures;
  if (range) {
    q.set('von', String(range[0]));
    q.set('bis', String(range[1]));
  }
  if (t.hands && t.hands !== 'both') q.set('haende', t.hands);
  const s = q.toString();
  return `/ueben/${t.scoreId}${s ? `?${s}` : ''}`;
}

export function SourceBadge({ source }: { source: 'teacher' | 'auto' }) {
  const t = useT(feedbackMsg);
  return source === 'teacher'
    ? <span className="badge good" data-source="teacher">{t('fromTeacher')}</span>
    : <span className="badge" data-source="auto" title={t('automaticTitle')}>{t('automatic')}</span>;
}

/** One piece of feedback: title, text, tips with links to the passage, the teacher's question. */
export function FeedbackCard({ feedback, teacherEnabled, onSeen, compact = false }: { feedback: Feedback; teacherEnabled: boolean; onSeen?: () => void; compact?: boolean }) {
  const t = useT(feedbackMsg);
  const date = formatDate(useLang(), new Date(feedback.createdAt), { weekday: 'short', day: 'numeric', month: 'short' });
  return (
    <article className={`feedback${compact ? ' compact' : ''}`} data-testid="feedback" data-kind={feedback.kind} data-source={feedback.source} data-id={feedback.id} data-seen={String(!!feedback.seenAt)}>
      <div className="feedback-head">
        <span className="tile-kicker">{t(feedback.kind)} · {date}</span>
        <SourceBadge source={feedback.source} />
      </div>
      <h3>{feedback.title}</h3>
      <SafeMarkdown text={feedback.body} />
      {feedback.tips.length > 0 && (
        <ul className="tips" data-testid="feedback-tips">
          {feedback.tips.map((tip, i) => {
            const to = tipLink(tip);
            return (
              <li key={i}>
                <span>{tip.text}</span>
                {to && <Link className="btn tiny" to={to}>{t('practisePassage')}</Link>}
              </li>
            );
          })}
        </ul>
      )}
      {feedback.question && (
        <p className="feedback-question" data-testid="feedback-question">
          <strong>{t(feedback.source === 'teacher' ? 'questionTeacher' : 'questionAuto')}</strong> {feedback.question}{' '}
          {teacherEnabled && feedback.source === 'teacher' && <Link to={`/lehrer?antwort=${feedback.id}`}>{t('replyToTeacher')}</Link>}
        </p>
      )}
      {onSeen && !feedback.seenAt && <button type="button" className="btn tiny" onClick={onSeen} data-testid="feedback-seen">{t('markRead')}</button>}
    </article>
  );
}
