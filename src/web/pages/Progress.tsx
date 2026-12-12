import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { mascotStages, milestones } from '../../shared/milestones';
import { noteName } from '../../shared/music';
import { parseReadingCardId, READING_STAGES, readingStageText } from '../../shared/srs';
import { api, type Statistics } from '../api';
import { formatDate, formatNumber, formatSeconds } from '../../shared/i18n/core';
import { formatDay, formatMinutes, Stars } from '../components/bits';
import { Link, useNavigate } from 'react-router-dom';
import { Mascot } from '../components/Mascot';
import { AnimatedMascot } from '../mascot/AnimatedMascot';
import { mascotUiMsg } from '../mascot/mascot.i18n';
import { SkillOverview } from '../components/SkillOverview';
import { useLang, useT } from '../i18n';
import { useApp, useDataLang } from '../state';
import { usePianoActions } from '../pianoNav/registry';
import { progressMsg } from './Progress.i18n';
import './progress.css';

interface Bar {
  key: string;
  value: number;
  label: string;
  tip: string;
  highlight?: boolean;
}

/** Charts are drawn at their real pixel width so that text is never stretched. */
function useWidth(): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(600);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.max(240, Math.floor(el.clientWidth))));
    ro.observe(el);
    setW(Math.max(240, Math.floor(el.clientWidth)));
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

/** Single-series bar chart: one hue, thin bars with rounded tops, recessive axis, hover tooltip. */
function BarChart({ bars, unit, height = 150, goal, ariaLabel }: { bars: Bar[]; unit: string; height?: number; goal?: number; ariaLabel: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const t = useT(progressMsg);
  const max = Math.max(goal ?? 0, ...bars.map((b) => b.value), 1);
  const nice = max <= 10 ? 10 : max <= 30 ? 30 : max <= 60 ? 60 : Math.ceil(max / 30) * 30;
  const [ref, W] = useWidth();
  const padL = 34;
  const padB = 22;
  const plotH = height - padB - 8;
  const slot = (W - padL) / bars.length;
  const bw = Math.max(3, Math.min(22, slot - 2));
  const y = (v: number) => 8 + plotH - (v / nice) * plotH;
  const labelEvery = Math.ceil(bars.length / Math.max(3, Math.floor((W - padL) / 62)));
  return (
    <div className="chart" role="img" aria-label={ariaLabel} ref={ref}>
      <svg width={W} height={height} viewBox={`0 0 ${W} ${height}`} onMouseLeave={() => setHover(null)}>
        {[0, nice / 2, nice].map((g) => (
          <g key={g}>
            <line x1={padL} x2={W} y1={y(g)} y2={y(g)} className="grid-line" />
            <text x={padL - 6} y={y(g) + 3.5} className="axis-label" textAnchor="end">{g}</text>
          </g>
        ))}
        {goal !== undefined && goal > 0 && <line x1={padL} x2={W} y1={y(goal)} y2={y(goal)} className="goal-line" />}
        {bars.map((b, i) => {
          const x = padL + i * slot + (slot - bw) / 2;
          const h = Math.max(b.value > 0 ? 2 : 0, (b.value / nice) * plotH);
          const r = Math.min(4, bw / 2, h);
          return (
            <g key={b.key} onMouseEnter={() => setHover(i)}>
              <rect x={padL + i * slot} y={0} width={slot} height={height - padB} fill="transparent" />
              {h > 0 && <path d={`M${x} ${8 + plotH}v${-(h - r)}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}v${h - r}z`} className={`bar${b.highlight ? ' hl' : ''}${hover === i ? ' hover' : ''}`} />}
              {i % labelEvery === 0 && <text x={padL + i * slot + slot / 2} y={height - 6} className="axis-label" textAnchor="middle">{b.label}</text>}
            </g>
          );
        })}
      </svg>
      <div className="chart-tip" aria-hidden="true">{hover !== null ? bars[hover].tip : `${t('chartUnit', { unit })}${goal ? t('chartGoal', { goal, unit }) : ''}`}</div>
    </div>
  );
}

/** Single-series line chart with markers (reading speed per session). */
function LineChart({ points, ariaLabel }: { points: { label: string; value: number; tip: string }[]; ariaLabel: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const [ref, W] = useWidth();
  const t = useT(progressMsg);
  const H = 150;
  if (points.length < 2) return <div ref={ref}><p className="muted small">{t('tooFewRounds')}</p></div>;
  const padL = 34;
  const padB = 22;
  const max = Math.max(...points.map((p) => p.value));
  const nice = Math.max(2, Math.ceil(max));
  const x = (i: number) => padL + 10 + (i / (points.length - 1)) * (W - padL - 20);
  const y = (v: number) => 8 + (H - padB - 8) * (1 - v / nice);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.value).toFixed(1)}`).join(' ');
  return (
    <div className="chart" role="img" aria-label={ariaLabel} ref={ref}>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} onMouseLeave={() => setHover(null)}>
        {[0, nice / 2, nice].map((g) => (
          <g key={g}>
            <line x1={padL} x2={W} y1={y(g)} y2={y(g)} className="grid-line" />
            <text x={padL - 6} y={y(g) + 3.5} className="axis-label" textAnchor="end">{g}</text>
          </g>
        ))}
        <path d={d} className="line" />
        {points.map((p, i) => (
          <g key={i} onMouseEnter={() => setHover(i)}>
            <rect x={x(i) - (W - padL) / points.length / 2} y={0} width={(W - padL) / points.length} height={H - padB} fill="transparent" />
            <circle cx={x(i)} cy={y(p.value)} r={hover === i ? 5 : 3.5} className="marker" />
          </g>
        ))}
        <text x={x(0)} y={H - 6} className="axis-label" textAnchor="start">{points[0].label}</text>
        <text x={x(points.length - 1)} y={H - 6} className="axis-label" textAnchor="end">{points[points.length - 1].label}</text>
      </svg>
      <div className="chart-tip" aria-hidden="true">{hover !== null ? points[hover].tip : t('lineChartHint')}</div>
    </div>
  );
}

const NEXT_MILESTONES = 3;

export function ProgressPage() {
  const { state, scoreTitle } = useApp();
  const dataLang = useDataLang();
  const tm = useT(mascotUiMsg);
  const t = useT(progressMsg);
  const lang = useLang();
  const day = (d: string) => formatDay(d, lang);
  const [stats, setStats] = useState<Statistics | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    api.stats().then(setStats, () => setFailed(true));
  }, [dataLang]);
  const naming = state.settings.naming;
  const earned = new Map(state.milestones.map((m) => [m.id, m]));
  const pieces = Object.entries(state.pieces).filter(([, p]) => p.stars > 0).sort((a, b) => b[1].stars - a[1].stars || (b[1].lastPlayed ?? '').localeCompare(a[1].lastPlayed ?? ''));

  // piano navigation: C goes back to the piece played last
  const navigate = useNavigate();
  const lastId = Object.entries(state.pieces).filter(([, p]) => p.lastPlayed).sort((a, b) => (b[1].lastPlayed ?? '').localeCompare(a[1].lastPlayed ?? ''))[0]?.[0];
  usePianoActions({ main: lastId ? { label: t('practiseLast', { title: scoreTitle(lastId) }), run: () => navigate(`/ueben/${lastId}`) } : null });

  const days = stats?.days.slice(-28) ?? [];
  const today = days.at(-1)?.day;

  // the mascot: where it stands and how far the next stage is
  const stages = mascotStages(lang);
  const current = stages[state.mascot.stage] ?? stages[0];
  const next = stages[state.mascot.stage + 1] ?? null;
  const stageShare = next ? Math.min(1, Math.max(0, (state.mascot.milestones - current.at) / Math.max(1, next.at - current.at))) : 1;
  const streak = state.streak;

  // milestones: the earned ones and the next few in view, the rest folded away
  const all = milestones(lang);
  const open = all.filter((m) => !earned.has(m.id));
  const inView = new Set([...all.filter((m) => earned.has(m.id)).map((m) => m.id), ...open.slice(0, NEXT_MILESTONES).map((m) => m.id)]);
  const milestoneItem = (m: (typeof all)[number]) => {
    const got = earned.get(m.id);
    return (
      <li key={m.id} className={got ? 'earned' : ''} data-milestone={m.id} data-earned={String(!!got)}>
        <span className="medal" aria-hidden="true">{got ? '●' : '○'}</span>
        <div>
          <strong>{m.title}</strong>
          <span className="small muted"> {m.description}</span>
          {got && <span className="small"> · {formatDate(lang, new Date(got.awardedAt), {})}</span>}
        </div>
      </li>
    );
  };

  return (
    <div className="page progress-page" data-testid="progress">
      <h1>{t('title')}</h1>
      <p className="lead">{t('lead')}</p>

      <section className="card progress-hero" data-testid="progress-hero">
        <div className="hero-mascot">
          <AnimatedMascot stage={state.mascot.stage} size={116} listen="primary" idleLife interactive testId="progress-mascot" />
        </div>
        <div className="hero-text">
          <h2>{t('mascotTitle')}</h2>
          <p className="hero-stage"><strong>{current.name}</strong> <span className="muted small">{t('stageOf', { n: state.mascot.stage + 1, of: stages.length })}</span></p>
          <div className="meter" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(stageShare * 100)} aria-label={t('stageMeterAria')}>
            <i style={{ width: `${Math.round(stageShare * 100)}%` }} />
          </div>
          <p className="muted small">
            {next ? t('mascotToNextNamed', { n: state.mascot.toNext, name: next.name }) : t('mascotTop')} {t('mascotGrows')}
          </p>
          <div className="week-dots" data-testid="week-dots" aria-label={t('weekAria', { n: streak.thisWeek, goal: streak.weeklyGoal })}>
            <span className="small"><strong>{t('thisWeek', { n: streak.thisWeek, goal: streak.weeklyGoal })}</strong>{streak.thisWeekMet ? ` ${t('weekMet')}` : ''}</span>
            <span className="dots" aria-hidden="true">
              {streak.week.map((d) => <i key={d.day} className={d.practised ? 'on' : d.future ? 'future' : ''} title={formatDate(lang, d.day, { weekday: 'short' })}>{formatDate(lang, d.day, { weekday: 'narrow' })}</i>)}
            </span>
          </div>
        </div>
        <div className="mascot-stages">
          {stages.map((s) => (
            <div key={s.stage} className={`mascot-stage${s.stage === state.mascot.stage ? ' current' : ''}${s.stage > state.mascot.stage ? ' locked' : ''}`} title={s.name}>
              <Mascot stage={s.stage} size={44} />
              <strong>{s.name}</strong>
              <span className="muted small">{s.at === 0 ? t('fromStart') : t('fromMilestones', { n: s.at })}</span>
            </div>
          ))}
        </div>
        <Link className="btn tiny hero-gallery" to="/maskottchen" data-testid="mascot-gallery-link">{tm('galleryLink')}</Link>
      </section>

      <div className="grid four">
        <div className="card stat" data-testid="stat-days"><span className="label">{t('practiceDays')}</span><strong>{state.streak.totalDays}</strong><span className="muted small">{t('activeTime', { time: formatMinutes(state.streak.totalMinutes * 60) })}</span></div>
        <div className="card stat"><span className="label">{t('weeksInRow')}</span><strong>{state.streak.weekStreak}</strong><span className="muted small">{t('bestAndGoal', { best: state.streak.bestWeekStreak, goal: state.streak.weeklyGoal })}</span></div>
        <div className="card stat" data-testid="stat-stars"><span className="label">{t('stars')}</span><strong>{stats?.totals.stars ?? pieces.reduce((s, [, p]) => s + p.stars, 0)}</strong><span className="muted small">{stats ? t('threeStarPieces', { n: stats.totals.pieces3 }) : ' '}</span></div>
        <div className="card stat"><span className="label">{t('cleanRuns')}</span><strong>{stats?.totals.cleanRuns ?? '–'}</strong><span className="muted small">{stats ? t('ofAttempts', { n: stats.totals.attempts }) : ' '}</span></div>
      </div>

      {failed && <p className="error-box">{t('statsFailed')}</p>}

      {stats && (
        <div className="grid two">
          <section className="card">
            <h2>{t('perDay')}</h2>
            <p className="muted small">{t('perDaySub')}</p>
            <BarChart
              ariaLabel={t('perDayAria')} unit="min" goal={state.settings.dailyMinutes}
              bars={days.map((d) => ({ key: d.day, value: Math.round(d.seconds / 60), label: day(d.day), tip: t('dayTip', { day: day(d.day), min: Math.round(d.seconds / 60) }), highlight: d.day === today }))}
            />
          </section>
          <section className="card">
            <h2>{t('compareTitle')}</h2>
            <p className="muted small">{t('compareSub')}</p>
            <div className="compare">
              {stats.compare.map((c) => {
                const delta = c.now !== null && c.before !== null ? c.now - c.before : null;
                // neutral values (practice time) are information: no "more is better"
                const better = delta === null || delta === 0 || c.better === 'neutral' ? null : c.better === 'higher' ? delta > 0 : delta < 0;
                const fmt = (v: number) => `${Number.isInteger(v) ? v : formatNumber(lang, v)}${c.unit ? ` ${c.unit}` : ''}`;
                return (
                  <div key={c.label} className="compare-item">
                    <span className="label">{c.label}</span>
                    <strong>{c.now !== null ? fmt(c.now) : '–'}</strong>
                    <span className="muted small">
                      {c.before !== null ? t('compareBefore', { value: fmt(c.before) }) : t('compareNone')}
                      {better !== null && <span className={`trend ${better ? 'up' : 'down'}`}> {t(better ? 'better' : 'weaker')}</span>}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      <SkillOverview />

      {stats && (
        <div className="grid two">
          <section className="card">
            <h2>{t('pieces')}</h2>
            {pieces.length === 0 ? <p className="muted small">{t('noStars')}</p> : (
              <table className="table" data-testid="progress-pieces">
                <thead><tr><th>{t('colPiece')}</th><th>{t('colStars')}</th><th className="right">{t('colBestTempo')}</th></tr></thead>
                <tbody>
                  {pieces.slice(0, 14).map(([id, p]) => (
                    <tr key={id} data-score={id} data-stars={p.stars}><td>{scoreTitle(id)}</td><td><Stars n={p.stars} size={14} /></td><td className="right">{p.bestCleanTempo ? `${p.bestCleanTempo} %` : '–'}</td></tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
          <section className="card">
            <h2>{t('readingSpeed')}</h2>
            <p className="muted small">{t('readingSub', { stage: state.reading.stage + 1, stages: READING_STAGES.length, title: readingStageText(state.reading.stage, lang).title, best: state.stats.readingBestStreak })}</p>
            <LineChart
              ariaLabel={t('readingAria')}
              points={stats.reading.sessions.filter((s) => s.avgRtMs !== null).map((s) => ({ label: day(s.day), value: (s.avgRtMs ?? 0) / 1000, tip: t('readingTip', { day: day(s.day), time: formatSeconds(lang, s.avgRtMs ?? 0), pct: Math.round((s.accuracy ?? 0) * 100), n: s.total }) }))}
            />
            {stats.reading.weak.length > 0 && (
              <>
                <span className="label">{t('shakyNotes')}</span>
                <table className="table">
                  <thead><tr><th>{t('colNote')}</th><th>{t('colClef')}</th><th className="right">{t('colCorrect')}</th><th className="right">{t('colReaction')}</th></tr></thead>
                  <tbody>
                    {stats.reading.weak.map((w) => {
                      const c = parseReadingCardId(w.cardId);
                      return c ? (
                        <tr key={w.cardId}><td>{noteName(c.pitch, naming, 0, c.acc)}</td><td>{t(c.clef === 'treble' ? 'clefTreble' : 'clefBass')}</td><td className="right">{Math.round(w.accuracy * 100)} %</td><td className="right">{w.avgRtMs !== null ? formatSeconds(lang, w.avgRtMs) : '–'}</td></tr>
                      ) : null;
                    })}
                  </tbody>
                </table>
              </>
            )}
          </section>
        </div>
      )}

      <section className="card">
        <h2>{t('milestones')} <span className="muted small">{t('milestonesCount', { n: earned.size, of: all.length })}</span></h2>
        {open.length > 0 && <p className="muted small">{t('milestonesNext')}</p>}
        <ul className="milestones" data-testid="milestones">
          {all.filter((m) => inView.has(m.id)).map(milestoneItem)}
        </ul>
        {all.length > inView.size && (
          <details className="more-milestones" data-testid="more-milestones">
            <summary>{t('milestonesMore', { n: all.length - inView.size })}</summary>
            <ul className="milestones">
              {all.filter((m) => !inView.has(m.id)).map(milestoneItem)}
            </ul>
          </details>
        )}
      </section>

      {stats && (
        <details className="card more-stats" data-testid="more-stats">
          <summary>{t('moreStats')}</summary>
          <h2>{t('perWeek')}</h2>
          <p className="muted small">{t('perWeekSub')}</p>
          <BarChart
            ariaLabel={t('perWeekAria')} unit="min"
            bars={stats.weeks.map((w, i) => ({ key: w.week, value: Math.round(w.seconds / 60), label: day(w.week), tip: t('weekTip', { day: day(w.week), min: Math.round(w.seconds / 60), n: w.days }), highlight: i === stats.weeks.length - 1 }))}
          />
        </details>
      )}
    </div>
  );
}
