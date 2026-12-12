// Building blocks every trainer page shares, so that all five read the same way:
// head (what and why) → "how it works" (open on the first visit) → task with progress → result with a next step.

import { useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { trainerContext, usePublishPageContext } from '../teacher/pageContext';
import { useMidi } from '../midi/provider';
import { useT } from '../i18n';
import { partsMsg, trainerMsg } from './trainers.i18n';
import './trainers.css';

const LS_HOWTO = 'tastentier.howto.';

function howToSeen(kind: string): boolean {
  try {
    return localStorage.getItem(LS_HOWTO + kind) === 'seen';
  } catch {
    return false;
  }
}

/** After the first round the explanation folds away (it stays one click away). */
export function markHowToSeen(kind: string): void {
  try {
    localStorage.setItem(LS_HOWTO + kind, 'seen');
  } catch {
    /* private mode */
  }
}

/** Crumb, title and one sentence on what is trained and why. It also tells the floating chat which trainer is open. */
export function TrainerHead({ title, lead, level }: { title: string; lead?: string; level?: number | null }) {
  const tt = useT(trainerMsg);
  const { pathname } = useLocation();
  usePublishPageContext(trainerContext({ route: pathname, trainer: pathname.split('/')[2] ?? 'trainer', title, level }));
  return (
    <>
      <div className="crumbs"><Link to="/trainer">{tt('crumb')}</Link></div>
      <h1>{title}</h1>
      {lead && <p className="trainer-lead" data-testid="trainer-lead">{lead}</p>}
    </>
  );
}

/**
 * "How it works": numbered steps and how to answer. Open on the first visit of this trainer,
 * folded afterwards.
 */
export function HowTo({ kind, steps, answer = 'keys', note }: { kind: string; steps: ReactNode[]; answer?: AnswerKind; note?: ReactNode }) {
  const t = useT(partsMsg);
  const [open] = useState(() => !howToSeen(kind));
  return (
    <details className="trainer-howto" open={open} data-testid="trainer-howto" onToggle={(e) => !(e.currentTarget as HTMLDetailsElement).open && markHowToSeen(kind)}>
      <summary>{t('howTo')}</summary>
      <ol>{steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
      <AnswerWith kind={answer} />
      {note && <p className="howto-note">{note}</p>}
    </details>
  );
}

export type AnswerKind = 'keys' | 'tap' | 'buttons-keys';

/** How to answer – depends on whether a piano is connected. */
export function AnswerWith({ kind }: { kind: AnswerKind }) {
  const t = useT(partsMsg);
  const midi = useMidi();
  const connected = midi.activeInputs.length > 0;
  const first = kind === 'buttons-keys' ? t('answerButtons') + ' ' : '';
  const how = kind === 'tap'
    ? t(connected ? 'answerTapMidi' : 'answerTapScreen')
    : t(connected ? 'answerMidi' : 'answerScreen');
  return <p className="answer-with" data-testid="answer-with" data-midi={String(connected)}>{first}{how}</p>;
}

/** Progress through a round: bar plus "3 of 10". */
export function RoundProgress({ done, total }: { done: number; total: number }) {
  const t = useT(partsMsg);
  const shown = Math.min(total, done + 1);
  return (
    <div className="round-progress" data-testid="round-progress">
      <div className="progress-bar" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label={t('progress', { n: shown, total })}>
        <i style={{ width: `${(done / Math.max(1, total)) * 100}%` }} />
      </div>
      <span className="round-count">{t('progress', { n: shown, total })}</span>
    </div>
  );
}
