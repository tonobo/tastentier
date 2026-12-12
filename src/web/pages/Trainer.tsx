import { Link, useNavigate } from 'react-router-dom';
import { completedLessonIds, drillStages, gateText, isDrillUnlocked, stageStatus, unlockedStages } from '../../shared/gating';
import { RHYTHM_LEVELS, RHYTHM_RUNS_TO_ADVANCE } from '../../shared/rhythm';
import { localized } from '../../shared/curriculum';
import { accidentalDeck, READING_STAGES, readingStageText } from '../../shared/srs';
import { LockIcon } from '../components/TrainerGate';
import { useLang, useT } from '../i18n';
import { useApp } from '../state';
import { usePianoActions } from '../pianoNav/registry';
import { hubMsg } from './trainers.i18n';
import './trainers.css';

interface Tile {
  /** test id suffix and lock key */
  id: string;
  /** trainer kind that decides the lock */
  kind: string;
  to: string;
  kicker: string;
  title: string;
  text: string;
  meta: string;
  recommended?: boolean;
}

export function TrainerPage() {
  const { state } = useApp();
  const t = useT(hubMsg);
  const lang = useLang();
  const done = completedLessonIds(state.lessons);
  const rhythm = stageStatus('rhythmus', state.stats.rhythmLevel, done);
  const open = (kind: string) => unlockedStages(kind, done);
  const readingOpen = isDrillUnlocked('noten', done);
  const reading: Tile[] = [
    {
      id: 'noten', kind: 'noten', to: '/trainer/noten', kicker: t('kickerReading'), title: t('readingTitle'), text: t('readingText'), recommended: readingOpen,
      meta: t('readingMeta', { stage: state.reading.stage + 1, stages: READING_STAGES.length, title: readingStageText(state.reading.stage, lang).title, due: state.reading.due }),
    },
    {
      id: 'vorzeichen', kind: 'noten', to: '/trainer/noten?set=vorzeichen', kicker: t('kickerReading'), title: t('accTitle'), text: t('accText'),
      meta: accidentalDeck(done).length ? t('accMeta') : '',
    },
    {
      id: 'blattspiel', kind: 'blattspiel', to: '/trainer/blattspiel', kicker: t('kickerReading'), title: t('sightreadTitle'), text: t('sightreadText'),
      meta: open('blattspiel').map((s) => localized(s, lang).title).slice(-2).join(' · '),
    },
  ];
  const more: Tile[] = [
    {
      id: 'rhythmus', kind: 'rhythmus', to: '/trainer/rhythmus', kicker: t('kickerRhythm'), title: t('rhythmTitle'), text: t('rhythmText'),
      meta: `${t('rhythmMeta', { stage: rhythm.stage + 1, stages: RHYTHM_LEVELS.length, title: localized(RHYTHM_LEVELS[rhythm.stage]!, lang).title })}${rhythm.waiting ? '' : t('rhythmMetaClean', { clean: state.stats.rhythmCleanPatterns?.length ?? 0, needed: RHYTHM_RUNS_TO_ADVANCE })}`,
      // before reading opens, rhythm is where a beginner can start
      recommended: !readingOpen && isDrillUnlocked('rhythmus', done),
    },
    {
      id: 'intervalle', kind: 'intervalle', to: '/trainer/intervalle', kicker: t('kickerAccompany'), title: t('intervalsTitle'), text: t('intervalsText'),
      meta: open('intervalle').map((s) => localized(s, lang).title).join(' · '),
    },
    {
      id: 'gehoer', kind: 'gehoer', to: '/trainer/gehoer', kicker: t('kickerEar'), title: t('earTitle'), text: t('earText'),
      meta: open('gehoer').map((s) => localized(s, lang).title).slice(-2).join(' · '),
    },
  ];
  const anyOpen = [...reading, ...more].some((x) => isDrillUnlocked(x.kind, done));
  // piano navigation: C opens the recommended trainer
  const navigate = useNavigate();
  const recommended = [...reading, ...more].find((x) => x.recommended && isDrillUnlocked(x.kind, done));
  usePianoActions({ main: recommended ? { label: recommended.title, run: () => navigate(recommended.to) } : null });

  const tile = (x: Tile) => {
    const unlocked = isDrillUnlocked(x.kind, done);
    return (
      <Link key={x.id} className={`card tile${unlocked ? '' : ' locked'}${x.recommended ? ' main' : ''}`} to={x.to} data-testid={`tile-${x.id}`} data-locked={String(!unlocked)}>
        <span className="tile-top">
          <span className="tile-kicker">{x.kicker}</span>
          {x.recommended && <span className="tag recommended" data-testid="tile-recommended">{t('recommended')}</span>}
        </span>
        <h2>{x.title}</h2>
        <p>{x.text}</p>
        <p className="tile-meta">{unlocked ? x.meta : <><LockIcon /> {gateText(drillStages(x.kind)[0], lang)}</>}</p>
      </Link>
    );
  };

  return (
    <div className="page trainer-hub">
      <h1>{t('title')}</h1>
      <p className="lead">{t('leadReading')}</p>
      {!anyOpen && (
        <p className="next-step hub-start" data-testid="hub-none-open">
          {t('noneOpen')} <Link to="/lernpfad">{t('toPath')}</Link>
        </p>
      )}
      <section className="hub-section" data-testid="hub-reading">
        <h2>{t('sectionReading')}</h2>
        <p>{t('sectionReadingText')}</p>
        <div className="grid three">{reading.map(tile)}</div>
      </section>
      <section className="hub-section" data-testid="hub-more">
        <h2>{t('sectionMore')}</h2>
        <p>{t('sectionMoreText')}</p>
        <div className="grid three">{more.map(tile)}</div>
      </section>
    </div>
  );
}
