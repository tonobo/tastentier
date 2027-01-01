import { useEffect } from 'react';
import { useDocumentTitle } from '../lib/docTitle';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { lessonContext, usePublishPageContext } from '../teacher/pageContext';
import { getCurriculumScore, getLesson, getUnit, isLearnModeGoal, LESSONS, localized, scoreKindLabel, songRoad, songsOf, STRANDS, UNITS, upcomingSongs, type Lesson, type Strand } from '../../shared/curriculum';
import type { Lang } from '../../shared/i18n/core';
import { currentLessonId, pieceGoalMet } from '../../shared/plan';
import { api } from '../api';
import { Ladder, Stars } from '../components/bits';
import { LessonText } from '../components/LessonText';
import { useLang, useT } from '../i18n';
import { useApp } from '../state';
import { usePianoActions } from '../pianoNav/registry';
import { pathMsg } from './Path.i18n';
import './path.css';

const strandLabel = (id: Strand, lang: Lang) => localized(STRANDS.find((s) => s.id === id)!, lang).title;
const DRILL_LABEL = { noten: 'drillNoten', rhythmus: 'drillRhythmus', intervalle: 'drillIntervalle', blattspiel: 'drillBlattspiel', gehoer: 'drillGehoer' } as const;

/** Where a unit stands for the learner: done, the one with the next lesson, the one after it, or later. */
type UnitState = 'done' | 'current' | 'next' | 'later';

export function PathPage() {
  const { state, scoreTitle } = useApp();
  const t = useT(pathMsg);
  const lang = useLang();
  const done = new Set(Object.entries(state.lessons).filter(([, l]) => l.completedAt).map(([id]) => id));
  const current = currentLessonId([...done]);
  const lessonStars = (l: Lesson) => l.scores.reduce((s, id) => s + (state.pieces[id]?.stars ?? 0), 0);
  const currentLesson = current ? getLesson(current) : undefined;
  const currentUnitIdx = currentLesson ? UNITS.findIndex((u) => u.id === currentLesson.unitId) : UNITS.length;
  // every unit before the one with the next lesson is complete (the next lesson is the first open one)
  const unitState = (i: number, n: number, total: number): UnitState =>
    n === total ? 'done' : i === currentUnitIdx ? 'current' : i === currentUnitIdx + 1 ? 'next' : 'later';
  // piano navigation: C opens the next lesson (the one primary action of the path)
  const navigate = useNavigate();
  const opened = !!(currentLesson && state.lessons[currentLesson.id]?.openedAt);
  usePianoActions({
    main: currentLesson ? { label: `${t(opened ? 'continueLesson' : 'startLesson')}: ${localized(currentLesson, lang).title}`, run: () => navigate(`/lernpfad/${currentLesson.id}`) } : null,
  });
  const ahead = upcomingSongs(done);
  const songsDone = songRoad().length - ahead.length;
  const nextSong = ahead[0];

  return (
    <div className="page path-page" data-testid="path">
      <h1>{t('title')}</h1>
      <p className="lead">{t('lead')}</p>

      {currentLesson ? (
        <NextStep lesson={currentLesson} opened={!!state.lessons[currentLesson.id]?.openedAt} />
      ) : (
        <section className="card path-next done" data-testid="path-next"><h2>{t('allDone')}</h2><p className="muted">{t('allDoneText')}</p></section>
      )}

      <section className="card song-road" data-testid="song-road" aria-labelledby="song-road-title">
        <div className="section-head">
          <div>
            <h2 id="song-road-title">{t('songsTitle')}</h2>
            <p className="muted small">{songsDone > 0 ? t('songsDone', { n: songsDone }) : t('songsLead')}</p>
          </div>
          <Link className="btn tiny" to="/stuecke?filter=stueck">{t('allSongs')}</Link>
        </div>
        {ahead.length > 0 ? (
          <ol className="song-stops">
            {ahead.slice(0, 5).map((s, i) => {
              const u = getUnit(s.unitId)!;
              const stars = state.pieces[s.scoreId]?.stars ?? 0;
              return (
                <li key={s.scoreId} className={i === 0 ? 'next' : ''} data-song={s.scoreId}>
                  <Link to={`/lernpfad/${s.lessonId}`}>
                    <span className="song-note" aria-hidden="true">♪</span>
                    <span className="song-title">{scoreTitle(s.scoreId)}</span>
                    <span className="song-when muted small">{i === 0 && s.lessonId === current ? t('songNow') : t('songUnit', { n: u.n })}</span>
                    {stars > 0 && <Stars n={stars} size={13} />}
                  </Link>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="muted">{t('songsAllBehind')}</p>
        )}
        {nextSong && nextSong.lessonId !== current && (
          <p className="muted small song-hint">{t('songHint', { song: scoreTitle(nextSong.scoreId), lesson: localized(getLesson(nextSong.lessonId)!, lang).title })}</p>
        )}
      </section>

      <div className="strand-legend" aria-label={t('strandsLabel')}>
        {STRANDS.map((s) => localized(s, lang)).map((s) => (
          <span key={s.id} className={`tag strand-${s.id}`} title={s.blurb}>{s.title}</span>
        ))}
      </div>
      {UNITS.map((unit, ui) => {
        const u = localized(unit, lang);
        const n = u.lessons.filter((l) => done.has(l.id)).length;
        const st = unitState(ui, n, u.lessons.length);
        const songs = songsOf({ unitId: u.id });
        return (
          <section key={u.id} className={`card unit unit-${st}${u.scaffold ? ' scaffold' : ''}`} data-unit={u.id} data-state={st}>
            <details open={st === 'current' || st === 'next'}>
              <summary>
                <div className="section-head">
                  <div>
                    <p className="kicker">{t('unit', { n: u.n })} · {u.period}{u.scaffold ? ` · ${t('outlook')}` : ''}</p>
                    <h2>{u.title}</h2>
                    <p className="muted small unit-summary">{u.summary}</p>
                    {songs.length > 0 && <p className="small unit-songs"><span aria-hidden="true">♪ </span>{t('unitSongs', { songs: songs.map((id) => scoreTitle(id)).join(' · ') })}</p>}
                  </div>
                  <div className="unit-side">
                    <span className={`unit-state badge${st === 'done' ? ' good' : ''}`}>{t(`state_${st}`)}</span>
                    <span className="unit-count" aria-label={t('unitProgress', { n, total: u.lessons.length })}>{n}/{u.lessons.length}</span>
                  </div>
                </div>
                <div className="unit-bar" aria-hidden="true"><span style={{ width: `${(n / u.lessons.length) * 100}%` }} /></div>
              </summary>
              <ul className="lesson-list">
                {u.lessons.map((l) => {
                  const max = l.scores.length * 3;
                  const isDone = done.has(l.id);
                  const isCurrent = l.id === current;
                  return (
                    <li key={l.id} className={`${isDone ? 'done' : ''}${isCurrent ? ' current' : ''}`}>
                      <Link to={`/lernpfad/${l.id}`} data-lesson={l.id} aria-current={isCurrent ? 'step' : undefined}>
                        <span className="status" aria-hidden="true">{isDone ? '✓' : isCurrent ? '→' : ''}</span>
                        <span className="lesson-title">
                          {localized(l, lang).title}
                          {isCurrent && <span className="sr-only"> ({t('nowLabel')})</span>}
                          {isDone && <span className="sr-only"> ({t('completed')})</span>}
                        </span>
                        <span className={`tag strand-${l.strand}`}>{strandLabel(l.strand, lang)}</span>
                        {max > 0 ? <span className="muted small stars-count" aria-label={t('starsOf', { n: lessonStars(l), max })}>★ {lessonStars(l)}/{max}</span> : <span className="muted small stars-count">{t('readOnly')}</span>}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </details>
          </section>
        );
      })}
    </div>
  );
}

/** The one primary action of the path: the next lesson, with what it brings. */
function NextStep({ lesson: base, opened }: { lesson: Lesson; opened: boolean }) {
  const t = useT(pathMsg);
  const lang = useLang();
  const { scoreTitle } = useApp();
  const lesson = localized(base, lang);
  const unit = localized(getUnit(base.unitId)!, lang);
  const idx = unit.lessons.findIndex((l) => l.id === base.id);
  const songs = songsOf({ lessonId: base.id });
  return (
    <section className="card path-next" data-testid="path-next" aria-labelledby="path-next-title">
      <p className="kicker">{t('nextKicker', { n: unit.n, i: idx + 1, total: unit.lessons.length })}</p>
      <h2 id="path-next-title">{lesson.title}</h2>
      <p className="path-next-goal">{lesson.goals[0]}</p>
      {songs.length > 0 && <p className="small path-next-song"><span aria-hidden="true">♪ </span>{t('nextSong', { song: songs.map((id) => scoreTitle(id)).join(', ') })}</p>}
      <Link className="btn primary" to={`/lernpfad/${base.id}`} data-testid="path-continue">{t(opened ? 'continueLesson' : 'startLesson')}</Link>
    </section>
  );
}

export function LessonPage() {
  const { lessonId = '' } = useParams();
  const { state, refresh, refreshPlan, toast, celebrate, findScore } = useApp();
  const t = useT(pathMsg);
  const lang = useLang();
  const base = getLesson(lessonId);
  const lesson = base && localized(base, lang);
  useDocumentTitle(lesson?.title);
  // Opening the text is part of the lesson: it is recorded once, and a lesson never completes itself unread.
  const wasOpened = !lesson || !!state.lessons[lesson.id]?.openedAt || !!state.lessons[lesson.id]?.completedAt;
  useEffect(() => {
    if (!lesson || wasOpened) return;
    api.setLesson(lesson.id, { opened: true }).then(() => { void refresh(); void refreshPlan(); }, () => {});
  }, [lesson?.id, wasOpened, refresh, refreshPlan]);
  // the floating chat knows which lesson is open
  const { pathname } = useLocation();
  const lessonUnit = lesson && getUnit(lesson.unitId);
  usePublishPageContext(lesson ? lessonContext({
    route: pathname, lessonId: lesson.id, title: lesson.title, ...(lessonUnit ? { unit: localized(lessonUnit, lang).title } : {}),
    completed: !!state.lessons[lesson.id]?.completedAt,
  }) : null);
  if (!lesson) {
    return (
      <div className="page narrow">
        <h1>{t('lessonNotFound')}</h1>
        <Link className="btn" to="/lernpfad">{t('toPath')}</Link>
      </div>
    );
  }
  const unit = localized(getUnit(lesson.unitId)!, lang);
  const st = state.lessons[lesson.id];
  const completed = !!st?.completedAt;
  const checked = new Set(st?.checklist ?? []);
  const idx = LESSONS.indexOf(base!);
  const posInUnit = unit.lessons.findIndex((l) => l.id === lesson.id);
  // the exercise to start with: the first one without a star, else the first one that is not finished yet
  const startId = lesson.scores.find((id) => !(state.pieces[id]?.stars ?? 0)) ?? lesson.scores.find((id) => !pieceGoalMet(id, state.pieces[id]));
  const prev = LESSONS[idx - 1] && localized(LESSONS[idx - 1]!, lang);
  const next = LESSONS[idx + 1] && localized(LESSONS[idx + 1]!, lang);

  const save = async (patch: { completed?: boolean; checklist?: number[] }) => {
    try {
      const before = state.milestones.length;
      await api.setLesson(lesson.id, patch);
      await refresh();
      void refreshPlan();
      if (patch.completed) {
        const fresh = await api.state();
        celebrate(fresh.milestones.slice(before));
      }
    } catch (e) {
      toast({ kind: 'error', title: t('notSaved'), text: e instanceof Error ? e.message : undefined });
    }
  };
  const toggleCheck = (i: number) => {
    const n = new Set(checked);
    if (n.has(i)) n.delete(i);
    else n.add(i);
    void save({ checklist: [...n].sort((a, b) => a - b) });
  };

  return (
    <div className="page narrow lesson" data-testid="lesson" data-completed={String(completed)}>
      <div className="crumbs"><Link to="/lernpfad">{t('title')}</Link> · {t('unit', { n: unit.n })}: {unit.title} <span className="lesson-where">· {t('lessonOf', { i: posInUnit + 1, total: unit.lessons.length })}</span></div>
      <h1>{lesson.title} {completed && <span className="badge good">{t('completed')}</span>}</h1>
      <div className="row">
        <span className={`tag strand-${lesson.strand}`}>{strandLabel(lesson.strand, lang)}</span>
        {unit.scaffold && <span className="tag">{t('outlookTag')}</span>}
      </div>
      <section className="card goals">
        <span className="label">{t('goals')}</span>
        <ul>{lesson.goals.map((g) => <li key={g}>{g}</li>)}</ul>
        {lesson.scores.length > 0 && (
          <div className="lesson-start" data-testid="lesson-start">
            <p>{t('startHint', { n: lesson.scores.length })}</p>
            {startId && !completed && (
              <Link className="btn primary" to={`/ueben/${startId}`} data-testid="lesson-start-practise">{t('startPractise', { title: findScore(startId)?.title ?? getCurriculumScore(startId)!.score.title })}</Link>
            )}
          </div>
        )}
      </section>
      <section className="card">
        <LessonText text={lesson.text} naming={state.settings.naming} />
      </section>
      {lesson.checklist && (
        <section className="card">
          <h2>{t('checklist')}</h2>
          <p className="muted small">{t('checklistHint')}</p>
          <ul className="checklist">
            {lesson.checklist.map((c, i) => (
              <li key={c}><label><input type="checkbox" checked={checked.has(i)} onChange={() => toggleCheck(i)} /> {c}</label></li>
            ))}
          </ul>
        </section>
      )}
      {lesson.scores.length > 0 && (
        <section className="card">
          <h2>{t('exercisesAndPieces')}</h2>
          <ul className="piece-list">
            {lesson.scores.map((id) => {
              const c = getCurriculumScore(id)!;
              const title = findScore(id)?.title ?? c.score.title;
              const p = state.pieces[id];
              return (
                <li key={id} className={pieceGoalMet(id, p) ? 'piece-done' : ''} data-score={id}>
                  <div>
                    <strong>{title}</strong>
                    <span className="muted small"> · {scoreKindLabel(c.kind, lang)}</span>
                  </div>
                  <Stars n={p?.stars ?? 0} />
                  <Ladder progress={p} compact />
                  <Link className="btn tiny primary-soft" to={`/ueben/${id}`}>{t('practise')}</Link>
                </li>
              );
            })}
          </ul>
          <p className="muted small">{t(lesson.scores.every(isLearnModeGoal) ? 'completionRuleLearn' : 'completionRule')}</p>
        </section>
      )}
      {lesson.drills && (
        <section className="card">
          <h2>{t('related')}</h2>
          <div className="row">{lesson.drills.map((d) => <Link key={d} className="btn" to={`/trainer/${d}`}>{t(DRILL_LABEL[d])}</Link>)}</div>
        </section>
      )}
      <div className="row between">
        <div className="row">
          {!completed ? (
            <button type="button" className={lesson.scores.length ? 'btn tiny' : 'btn primary'} onClick={() => void save({ completed: true })} data-testid="complete-lesson">
              {t(lesson.scores.length ? 'skip' : 'readComplete')}
            </button>
          ) : (
            <button type="button" className="btn tiny" onClick={() => void save({ completed: false })}>{t('reopen')}</button>
          )}
        </div>
        <div className="row">
          {prev && <Link className="btn tiny" to={`/lernpfad/${prev.id}`}>← {prev.title}</Link>}
          {next && <Link className="btn tiny" to={`/lernpfad/${next.id}`}>{next.title} →</Link>}
        </div>
      </div>
    </div>
  );
}
