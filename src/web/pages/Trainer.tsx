import { Link } from 'react-router-dom';
import { completedLessonIds, drillStages, gateText, isDrillUnlocked, stageStatus, unlockedStages } from '../../shared/gating';
import { RHYTHM_LEVELS, RHYTHM_RUNS_TO_ADVANCE } from '../../shared/rhythm';
import { localized } from '../../shared/curriculum';
import { READING_STAGES, readingStageText } from '../../shared/srs';
import { LockIcon } from '../components/TrainerGate';
import { useLang, useT } from '../i18n';
import { useApp } from '../state';
import { hubMsg } from './trainers.i18n';

interface Tile {
  kind: string;
  to: string;
  kicker: string;
  title: string;
  text: string;
  meta: string;
}

export function TrainerPage() {
  const { state } = useApp();
  const t = useT(hubMsg);
  const lang = useLang();
  const done = completedLessonIds(state.lessons);
  const rhythm = stageStatus('rhythmus', state.stats.rhythmLevel, done);
  const open = (kind: string) => unlockedStages(kind, done);
  const tiles: Tile[] = [
    {
      kind: 'noten', to: '/trainer/noten', kicker: t('kickerReading'), title: t('readingTitle'), text: t('readingText'),
      meta: t('readingMeta', { stage: state.reading.stage + 1, stages: READING_STAGES.length, title: readingStageText(state.reading.stage, lang).title, due: state.reading.due }),
    },
    {
      kind: 'rhythmus', to: '/trainer/rhythmus', kicker: t('kickerRhythm'), title: t('rhythmTitle'), text: t('rhythmText'),
      meta: `${t('rhythmMeta', { stage: rhythm.stage + 1, stages: RHYTHM_LEVELS.length, title: localized(RHYTHM_LEVELS[rhythm.stage]!, lang).title })}${rhythm.waiting ? '' : t('rhythmMetaClean', { clean: state.stats.rhythmCleanPatterns?.length ?? 0, needed: RHYTHM_RUNS_TO_ADVANCE })}`,
    },
    {
      kind: 'intervalle', to: '/trainer/intervalle', kicker: t('kickerAccompany'), title: t('intervalsTitle'), text: t('intervalsText'),
      meta: open('intervalle').map((s) => localized(s, lang).title).join(' · '),
    },
    {
      kind: 'blattspiel', to: '/trainer/blattspiel', kicker: t('kickerReading'), title: t('sightreadTitle'), text: t('sightreadText'),
      meta: open('blattspiel').map((s) => localized(s, lang).title).slice(-2).join(' · '),
    },
    {
      kind: 'gehoer', to: '/trainer/gehoer', kicker: t('kickerEar'), title: t('earTitle'), text: t('earText'),
      meta: open('gehoer').map((s) => localized(s, lang).title).slice(-2).join(' · '),
    },
  ];
  return (
    <div className="page">
      <h1>{t('title')}</h1>
      <p className="lead">{t('lead')}</p>
      <div className="grid three">
        {tiles.map((tile) => {
          const unlocked = isDrillUnlocked(tile.kind, done);
          return (
            <Link key={tile.kind} className={`card tile${unlocked ? '' : ' locked'}`} to={tile.to} data-testid={`tile-${tile.kind}`} data-locked={String(!unlocked)}>
              <span className="tile-kicker">{tile.kicker}</span>
              <h2>{tile.title}</h2>
              <p>{tile.text}</p>
              <p className="tile-meta">{unlocked ? tile.meta : <><LockIcon /> {gateText(drillStages(tile.kind)[0], lang)}</>}</p>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
