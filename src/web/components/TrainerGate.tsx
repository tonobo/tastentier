import { useCallback, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { completedLessonIds, drillStages, gateText, lockedStages, unlockedStageIds, type DrillStage } from '../../shared/gating';
import { localized } from '../../shared/curriculum';
import { useLang, useT } from '../i18n';
import { useApp } from '../state';
import { gateMsg } from './components.i18n';

export interface TrainerGate {
  completed: Set<string>;
  /** "Open anyway" was chosen: lessons are ignored for this visit (kept in the URL as ?offen=1) */
  override: boolean;
  open: () => void;
  /** ids of the stages that may be practised (all of them with the override) */
  unlocked: Set<string>;
  /** stages still waiting for their lesson (empty with the override) */
  locked: DrillStage[];
}

/** Lesson gating of one trainer for the current learner. */
export function useTrainerGate(kind: string): TrainerGate {
  const { state } = useApp();
  const [params, setParams] = useSearchParams();
  const override = params.get('offen') === '1';
  const completed = useMemo(() => completedLessonIds(state.lessons), [state.lessons]);
  const open = useCallback(() => {
    setParams((p) => {
      const n = new URLSearchParams(p);
      n.set('offen', '1');
      return n;
    }, { replace: true });
  }, [setParams]);
  return useMemo(() => ({
    completed, override, open,
    unlocked: override ? new Set(drillStages(kind).map((s) => s.id)) : unlockedStageIds(kind, completed),
    locked: override ? [] : lockedStages(kind, completed),
  }), [kind, completed, override, open]);
}

export function LockIcon() {
  return (
    <svg className="lock-icon" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </svg>
  );
}

function LessonLink({ stage }: { stage: DrillStage }) {
  const t = useT(gateMsg);
  return stage.requires ? <Link to={`/lernpfad/${stage.requires}`}>{t('toLesson')}</Link> : null;
}

/** The whole trainer is ahead of the curriculum: say which lesson opens it, and offer to open it anyway. */
export function GateCard({ name, stage, onOpen }: { name: string; stage: DrillStage; onOpen: () => void }) {
  const t = useT(gateMsg);
  const lang = useLang();
  return (
    <section className="card gate" data-testid="gate">
      <span className="label">{t('locked')}</span>
      <p><strong>{name}</strong> {gateText(stage, lang)}.</p>
      <p className="muted small">{t('explanation')}</p>
      <div className="row">
        {stage.requires && <Link className="btn primary" to={`/lernpfad/${stage.requires}`}>{t('toLesson')}</Link>}
        <button type="button" className="btn" onClick={onOpen} data-testid="gate-override">{t('openAnyway')}</button>
      </div>
    </section>
  );
}

/** Later stages that still wait for their lesson. */
export function LockedStages({ stages, onOpen, max = 3 }: { stages: DrillStage[]; onOpen?: () => void; max?: number }) {
  const t = useT(gateMsg);
  const lang = useLang();
  if (!stages.length) return null;
  return (
    <div className="locked-stages" data-testid="locked-stages">
      <ul>
        {stages.slice(0, max).map((s) => (
          <li key={s.id} data-stage={s.id}>
            <LockIcon /> <strong>{localized(s, lang).title}</strong> – {gateText(s, lang)}. <LessonLink stage={s} />
          </li>
        ))}
        {stages.length > max && <li className="muted">{t('moreStages', { n: stages.length - max })}</li>}
      </ul>
      {onOpen && <button type="button" className="btn tiny" onClick={onOpen} data-testid="gate-override">{t('openAnyway')}</button>}
    </div>
  );
}
