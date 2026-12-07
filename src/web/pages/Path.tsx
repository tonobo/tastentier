import { useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getCurriculumScore, getLesson, getUnit, LESSONS, localized, scoreKindLabel, STRANDS, UNITS, type Lesson, type Strand } from '../../shared/curriculum';
import type { Lang } from '../../shared/i18n/core';
import { currentLessonId } from '../../shared/plan';
import { api } from '../api';
import { Ladder, Stars } from '../components/bits';
import { LessonText } from '../components/LessonText';
import { useLang, useT } from '../i18n';
import { useApp } from '../state';
import { pathMsg } from './Path.i18n';

const strandLabel = (id: Strand, lang: Lang) => localized(STRANDS.find((s) => s.id === id)!, lang).title;
const DRILL_LABEL = { noten: 'drillNoten', rhythmus: 'drillRhythmus', intervalle: 'drillIntervalle', blattspiel: 'drillBlattspiel', gehoer: 'drillGehoer' } as const;

export function PathPage() {
  const { state } = useApp();
  const t = useT(pathMsg);
  const lang = useLang();
  const done = new Set(Object.entries(state.lessons).filter(([, l]) => l.completedAt).map(([id]) => id));
  const current = currentLessonId([...done]);
  const lessonStars = (l: Lesson) => l.scores.reduce((s, id) => s + (state.pieces[id]?.stars ?? 0), 0);

  return (
    <div className="page" data-testid="path">
      <h1>{t('title')}</h1>
      <p className="lead">{t('lead')}</p>
      <div className="strand-legend">
        {STRANDS.map((s) => localized(s, lang)).map((s) => (
          <span key={s.id} className={`tag strand-${s.id}`} title={s.blurb}>{s.title}</span>
        ))}
      </div>
      {UNITS.map((unit) => {
        const u = localized(unit, lang);
        const n = u.lessons.filter((l) => done.has(l.id)).length;
        return (
          <section key={u.id} className={`card unit${u.scaffold ? ' scaffold' : ''}`} data-unit={u.id}>
            <div className="section-head">
              <div>
                <p className="kicker">{t('unit', { n: u.n })} · {u.period}{u.scaffold ? ` · ${t('outlook')}` : ''}</p>
                <h2>{u.title}</h2>
                <p className="muted small">{u.summary}</p>
              </div>
              <span className="unit-count">{n}/{u.lessons.length}</span>
            </div>
            <ul className="lesson-list">
              {u.lessons.map((l) => {
                const max = l.scores.length * 3;
                return (
                  <li key={l.id} className={`${done.has(l.id) ? 'done' : ''}${l.id === current ? ' current' : ''}`}>
                    <Link to={`/lernpfad/${l.id}`} data-lesson={l.id}>
                      <span className="status" aria-hidden="true">{done.has(l.id) ? '✓' : l.id === current ? '→' : ''}</span>
                      <span className="lesson-title">{localized(l, lang).title}</span>
                      <span className={`tag strand-${l.strand}`}>{strandLabel(l.strand, lang)}</span>
                      {max > 0 && <span className="muted small stars-count">★ {lessonStars(l)}/{max}</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

export function LessonPage() {
  const { lessonId = '' } = useParams();
  const { state, refresh, refreshPlan, toast, celebrate, findScore } = useApp();
  const t = useT(pathMsg);
  const lang = useLang();
  const base = getLesson(lessonId);
  const lesson = base && localized(base, lang);
  // Opening the text is part of the lesson: it is recorded once, and a lesson never completes itself unread.
  const wasOpened = !lesson || !!state.lessons[lesson.id]?.openedAt || !!state.lessons[lesson.id]?.completedAt;
  useEffect(() => {
    if (!lesson || wasOpened) return;
    api.setLesson(lesson.id, { opened: true }).then(() => { void refresh(); void refreshPlan(); }, () => {});
  }, [lesson?.id, wasOpened, refresh, refreshPlan]);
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
      <div className="crumbs"><Link to="/lernpfad">{t('title')}</Link> · {t('unit', { n: unit.n })}: {unit.title}</div>
      <h1>{lesson.title} {completed && <span className="badge good">{t('completed')}</span>}</h1>
      <div className="row">
        <span className={`tag strand-${lesson.strand}`}>{strandLabel(lesson.strand, lang)}</span>
        {unit.scaffold && <span className="tag">{t('outlookTag')}</span>}
      </div>
      <section className="card goals">
        <span className="label">{t('goals')}</span>
        <ul>{lesson.goals.map((g) => <li key={g}>{g}</li>)}</ul>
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
                <li key={id}>
                  <div>
                    <strong>{title}</strong>
                    <span className="muted small"> · {scoreKindLabel(c.kind, lang)}</span>
                  </div>
                  <Stars n={p?.stars ?? 0} />
                  <Ladder progress={p} compact />
                  <Link className="btn tiny primary" to={`/ueben/${id}`}>{t('practise')}</Link>
                </li>
              );
            })}
          </ul>
          <p className="muted small">{t('completionRule')}</p>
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
