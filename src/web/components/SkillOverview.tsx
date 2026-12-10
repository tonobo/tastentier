import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { skillGroupLabel } from '../../shared/learner/i18n';
import type { LearnerProfile, Skill, SkillGroup } from '../../shared/learner/types';
import { api, type ProfileHistoryPoint } from '../api';
import { formatNumber, type Translate } from '../../shared/i18n/core';
import { useLang, useT } from '../i18n';
import { useDataLang } from '../state';
import { rich } from '../lib/rich';
import { formatDay } from './bits';
import { skillMsg } from './components.i18n';

type T = Translate<typeof skillMsg.de>;

const GROUPS: SkillGroup[] = ['lesen', 'rhythmus', 'spiel', 'gehoer'];

function trendText(s: Skill, t: T): { text: string; cls: string } {
  if (s.trend === null) return { text: t('trendNone'), cls: '' };
  const pts = Math.round(s.trend * 100);
  if (Math.abs(pts) < 3) return { text: t('trendStable'), cls: '' };
  return pts > 0 ? { text: t('trendUp', { pts }), cls: 'up' } : { text: t('trendDown', { pts: Math.abs(pts) }), cls: 'down' };
}

/** Course of one skill over the stored snapshots: a small line with a marker on the newest value. */
function Sparkline({ points, label }: { points: { day: string; value: number }[]; label: string }) {
  const t = useT(skillMsg);
  const lang = useLang();
  if (points.length < 3) return <span className="spark-empty" aria-hidden="true" />;
  const W = 96;
  const H = 28;
  const x = (i: number) => 4 + (i / (points.length - 1)) * (W - 8);
  const y = (v: number) => 4 + (1 - v) * (H - 8);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.value).toFixed(1)}`).join(' ');
  const first = points[0];
  const last = points[points.length - 1];
  const text = t('sparkline', { label, first: Math.round(first.value * 100), firstDay: formatDay(first.day, lang), last: Math.round(last.value * 100), lastDay: formatDay(last.day, lang) });
  return (
    <svg className="spark" width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={text}>
      <title>{text}</title>
      <path d={d} className="spark-line" />
      <circle cx={x(points.length - 1)} cy={y(last.value)} r={3.5} className="spark-dot" />
    </svg>
  );
}

function SkillRow({ skill, history }: { skill: Skill; history: ProfileHistoryPoint[] }) {
  const pct = skill.score === null ? null : Math.round(skill.score * 100);
  const t = useT(skillMsg);
  const trend = trendText(skill, t);
  const thin = skill.score !== null && skill.confidence < 0.4;
  const points = history.flatMap((h) => (typeof h.scores[skill.id] === 'number' ? [{ day: h.day, value: h.scores[skill.id] as number }] : []));
  return (
    <li className={`skill${pct === null ? ' empty' : ''}`} data-testid="skill" data-skill={skill.id} data-score={pct ?? ''} data-confidence={skill.confidence}>
      <div className="skill-head">
        <strong>{skill.label}</strong>
        <span className="skill-value">{pct === null ? '–' : `${pct} %`}</span>
      </div>
      <div className="skill-meter-row">
        <div className={`meter${thin ? ' thin-data' : ''}`} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? undefined} aria-valuetext={pct === null ? t('noData') : t('percent', { pct })} aria-label={skill.label}>
          {pct !== null && <i style={{ width: `${Math.max(2, pct)}%` }} />}
        </div>
        <Sparkline points={points} label={skill.label} />
      </div>
      <p className="small muted">
        {skill.detail}
        {pct !== null && skill.trend !== null && <> <span className={`trend ${trend.cls}`}>{trend.text}</span></>}
        {thin && <> · <span className="thin-note">{t('thinData')}</span></>}
      </p>
    </li>
  );
}

/** "Your skills": the learner model as the learner sees it – skills with trend, what is stuck, how practice goes. */
export function SkillOverview() {
  const [data, setData] = useState<{ profile: LearnerProfile; history: ProfileHistoryPoint[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const t = useT(skillMsg);
  const lang = useLang();
  const dataLang = useDataLang();
  useEffect(() => {
    api.learnerProfile().then(setData, () => setFailed(true));
  }, [dataLang]);
  if (failed) return <p className="error-box">{t('loadFailed')}</p>;
  if (!data) return null;
  const { profile, history } = data;
  const measured = profile.skills.filter((s) => s.score !== null).length;
  const b = profile.behaviour;
  const paceText = t(({ slower: 'paceSlower', normal: 'paceNormal', faster: 'paceFaster' } as const)[profile.pace.recommendation]);
  return (
    <section className="card skills" data-testid="skills" data-measured={measured}>
      <div className="section-head">
        <div>
          <h2>{t('title')}</h2>
          <p className="muted small">{t('intro')}</p>
        </div>
      </div>
      {measured === 0 ? <p className="muted">{t('empty')}</p> : (
        <>
          {/* what is measured stays in view; skills without data yet are folded away, so the card shows what is there */}
          <div className="skill-groups">
            {GROUPS.filter((g) => profile.skills.some((s) => s.group === g && s.score !== null)).map((g) => (
              <div key={g} className="skill-group">
                <span className="label">{skillGroupLabel(g, lang)}</span>
                <ul>{profile.skills.filter((s) => s.group === g && s.score !== null).map((s) => <SkillRow key={s.id} skill={s} history={history} />)}</ul>
              </div>
            ))}
          </div>
          {measured < profile.skills.length && (
            <details className="skills-pending" data-testid="skills-pending">
              <summary>{t('pendingSkills', { n: profile.skills.length - measured })}</summary>
              <div className="skill-groups">
                {GROUPS.filter((g) => profile.skills.some((s) => s.group === g && s.score === null)).map((g) => (
                  <div key={g} className="skill-group">
                    <span className="label">{skillGroupLabel(g, lang)}</span>
                    <ul>{profile.skills.filter((s) => s.group === g && s.score === null).map((s) => <SkillRow key={s.id} skill={s} history={history} />)}</ul>
                  </div>
                ))}
              </div>
            </details>
          )}
        </>
      )}
      {profile.weakSpots.measures.length > 0 && (
        <div className="weak-spots" data-testid="weak-spots">
          <span className="label">{t('weakSpots')}</span>
          <ul>
            {profile.weakSpots.measures.slice(0, 4).map((m) => (
              <li key={`${m.scoreId}-${m.fromMeasure}`}>
                <span>{rich(t('weakSpot', {
                  label: m.label, title: m.title, errors: m.errors, notes: m.notes,
                  hand: m.hand === 'L' ? t('handLeft') : m.hand === 'R' ? t('handRight') : '',
                  days: m.days > 1 ? t('onDays', { n: m.days }) : '',
                  nature: m.nature === 'mixed' ? '' : t(({ early: 'natureEarly', late: 'natureLate', wrong: 'natureWrong', missed: 'natureMissed' } as const)[m.nature]),
                }))}</span>
                <Link className="btn tiny" to={`/ueben/${m.scoreId}?von=${m.playedFrom + 1}&bis=${m.playedTo + 1}${m.hand !== 'both' ? `&haende=${m.hand}` : ''}`}>{t('practiseSpot')}</Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      {b.practiceDays28 > 0 && (
        <p className="small muted behaviour" data-testid="behaviour">
          {t('behaviourDays', { n: b.practiceDays28, perWeek: Number.isInteger(b.daysPerWeek) ? String(b.daysPerWeek) : formatNumber(lang, b.daysPerWeek, 1) })}
          {b.sessionMinutes !== null && t('behaviourMinutes', { n: b.sessionMinutes })}
          {b.usualHour !== null && t('behaviourHour', { hour: b.usualHour })}
          {b.planAdherence !== null && t('behaviourPlan', { pct: Math.round(b.planAdherence * 100) })}. {paceText}: {profile.pace.reason}
        </p>
      )}
    </section>
  );
}
