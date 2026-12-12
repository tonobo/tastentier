import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { CURRICULUM_SCORES, getLesson, localized, scoreKindLabel, STRANDS, UNITS, type Strand } from '../../shared/curriculum';
import type { Lang } from '../../shared/i18n/core';
import { parseScoreText, ScoreParseError } from '../../shared/parser';
import type { Score } from '../../shared/score';
import { api } from '../api';
import { Ladder, Segmented, Stars } from '../components/bits';
import { ScoreView } from '../components/ScoreView';
import { useLang, useT } from '../i18n';
import { rich } from '../lib/rich';
import { useApp } from '../state';
import { usePianoActions } from '../pianoNav/registry';
import { currentLessonId } from '../../shared/plan';
import { piecesMsg } from './Pieces.i18n';
import './path.css';

type Filter = 'alle' | 'stueck' | 'uebung' | 'technik' | 'eigene';
const FILTERS: Filter[] = ['alle', 'stueck', 'uebung', 'technik', 'eigene'];
const strandLabel = (id: Strand, lang: Lang) => localized(STRANDS.find((s) => s.id === id)!, lang).title;

const EXAMPLE = `takt: 4/4
tempo: 80
R: c'4-1 d' e' f' | g'2 g'2 | a'4 a' a' a' | g'1 |
L: c1-5 | c1 | f1 | c1 |`;

export function PiecesPage() {
  const { state, refresh, saveSettings, toast, celebrate, scoreTitle } = useApp();
  const t = useT(piecesMsg);
  const lang = useLang();
  const [params] = useSearchParams();
  const asked = params.get('filter') as Filter | null;
  const [filter, setFilter] = useState<Filter>(asked && FILTERS.includes(asked) ? asked : 'alle');
  // the unit of the next lesson and the one after it are open; so is every unit with practised pieces
  const done = Object.entries(state.lessons).filter(([, l]) => l.completedAt).map(([id]) => id);
  const current = currentLessonId(done);
  const currentUnitIdx = current ? UNITS.findIndex((u) => u.id === getLesson(current)!.unitId) : -1;
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState('');
  const [source, setSource] = useState(EXAMPLE);
  const [saving, setSaving] = useState(false);
  const boss = state.settings.bossId;
  // piano navigation: C practises the chosen challenge, or the first piece of the next lesson that has no 3 stars yet
  const navigate = useNavigate();
  const lessonPieces = current ? getLesson(current)!.scores : [];
  const mainId = boss ?? lessonPieces.find((id) => (state.pieces[id]?.stars ?? 0) < 3) ?? lessonPieces[0] ?? null;
  usePianoActions({ main: editing || !mainId ? null : { label: `${t('practise')}: ${scoreTitle(mainId)}`, run: () => navigate(`/ueben/${mainId}`) } });

  const preview = useMemo((): { score?: Score; error?: string } => {
    if (!editing) return {};
    try {
      return { score: parseScoreText(source, { title: title || t('previewTitle'), id: 'vorschau' }) };
    } catch (e) {
      return { error: e instanceof ScoreParseError ? e.localized(lang) : t('unreadable') };
    }
  }, [editing, source, title, t, lang]);

  const save = async () => {
    setSaving(true);
    try {
      const before = state.milestones.length;
      const created = await api.createScore(title.trim(), source);
      toast({ kind: 'success', title: t('saved', { title: created.title }) });
      setEditing(false);
      setTitle('');
      await refresh();
      const fresh = await api.state();
      celebrate(fresh.milestones.slice(before));
      setFilter('eigene');
    } catch (e) {
      toast({ kind: 'error', title: t('notSaved'), text: e instanceof Error ? e.message : undefined });
    } finally {
      setSaving(false);
    }
  };
  const remove = async (id: string, name: string) => {
    if (!window.confirm(t('confirmDelete', { title: name }))) return;
    try {
      await api.deleteScore(id);
      await refresh();
    } catch (e) {
      toast({ kind: 'error', title: t('notDeleted'), text: e instanceof Error ? e.message : undefined });
    }
  };
  const setBoss = (id: string | null) => void saveSettings({ bossId: id });

  const row = (id: string, name: string, meta: string, extra?: React.ReactNode) => {
    const p = state.pieces[id];
    return (
      <li key={id} data-score={id}>
        <div className="piece-main">
          <Link to={`/ueben/${id}`}><strong>{name}</strong></Link>
          <span className="muted small">{meta}</span>
          {boss === id && <span className="tag kind-boss">{t('challenge')}</span>}
        </div>
        <Stars n={p?.stars ?? 0} />
        <Ladder progress={p} compact />
        <div className="row tight">
          {extra}
          <button type="button" className="btn tiny btn-goal" aria-pressed={boss === id} onClick={() => setBoss(boss === id ? null : id)} title={t('bossTitle')}>
            {t(boss === id ? 'bossUnset' : 'bossSet')}
          </button>
          <Link className="btn tiny primary-soft" to={`/ueben/${id}`}>{t('practise')}</Link>
        </div>
      </li>
    );
  };

  const ownSection = (
    <section className="card" data-testid="own-pieces">
      <h2>{t('ownTitle')}</h2>
      {state.customScores.length === 0 ? (
        <p className="muted">{t('ownEmpty')}</p>
      ) : (
        <ul className="piece-list wide">
          {state.customScores.map((c) =>
            row(c.id, c.title, ` · ${t(c.origin === 'teacher' ? 'byTeacher' : 'ownPiece')}${c.note ? ` · ${c.note}` : ''}`, <button type="button" className="btn tiny" onClick={() => void remove(c.id, c.title)}>{t('delete')}</button>),
          )}
        </ul>
      )}
    </section>
  );

  return (
    <div className="page pieces-page" data-testid="pieces">
      <div className="section-head">
        <div>
          <h1>{t('title')}</h1>
          <p className="lead">{t('lead')}</p>
        </div>
        <button type="button" className="btn" aria-expanded={editing} onClick={() => setEditing((e) => !e)} data-testid="new-piece">{t(editing ? 'close' : 'newPiece')}</button>
      </div>

      {editing && (
        <section className="card editor" data-testid="editor">
          <h2>{t('editorTitle')}</h2>
          <div className="grid two">
            <div>
              <label className="label" htmlFor="piece-title">{t('pieceTitle')}</label>
              <input id="piece-title" type="text" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder={t('titlePlaceholder')} />
              <label className="label" htmlFor="piece-source">{t('notes')}</label>
              <textarea id="piece-source" value={source} rows={10} spellCheck={false} onChange={(e) => setSource(e.target.value)} />
              <details className="format-help">
                <summary>{t('formatHelp')}</summary>
                <ul>
                  {(['formatVoices', 'formatNames', 'formatOctaves', 'formatDurations', 'formatOther', 'formatHeaders'] as const).map((k) => <li key={k}>{rich(t(k))}</li>)}
                </ul>
              </details>
              <div className="row">
                <button type="button" className="btn primary" disabled={!preview.score || !title.trim() || saving} onClick={() => void save()} data-testid="save-piece">{t('save')}</button>
                {!title.trim() && <span className="muted small">{t('titleMissing')}</span>}
              </div>
            </div>
            <div>
              <span className="label">{t('preview')}</span>
              {preview.error && <p className="error-box" role="alert" data-testid="parse-error">{preview.error}</p>}
              {preview.score && <div className="preview"><ScoreView score={preview.score} naming={state.settings.naming} compact /></div>}
            </div>
          </div>
        </section>
      )}

      <Segmented
        label={t('filter')} value={filter} onChange={setFilter}
        options={[{ value: 'alle', label: t('filterAll') }, { value: 'stueck', label: t('filterPieces') }, { value: 'uebung', label: t('filterExercises') }, { value: 'technik', label: t('filterTechnique') }, { value: 'eigene', label: t('filterOwn', { n: state.customScores.length }) }]}
      />

      {(filter === 'eigene' || (filter === 'alle' && state.customScores.length > 0)) && ownSection}

      {filter !== 'eigene' &&
        UNITS.map((u) => {
          const ids = u.lessons.flatMap((l) => l.scores.map((id) => ({ id, strand: l.strand }))).filter(({ id }) => {
            const kind = CURRICULUM_SCORES.get(id)!.kind;
            // reading pieces are filed like exercises
            return filter === 'alle' || kind === filter || (filter === 'uebung' && kind === 'lesestueck');
          });
          if (!ids.length) return null;
          const ui = UNITS.indexOf(u);
          const practised = ids.some(({ id }) => state.pieces[id]);
          const open = filter === 'stueck' || ui === currentUnitIdx || ui === currentUnitIdx + 1 || practised;
          const stars = ids.reduce((n, { id }) => n + (state.pieces[id]?.stars ?? 0), 0);
          return (
            <section key={u.id} className={`card unit-pieces${open ? ' has-open' : ''}${u.scaffold ? ' scaffold' : ''}`} data-unit={u.id}>
              <details open={open}>
                <summary>
                  <div>
                    <p className="kicker">{t('unit', { n: u.n })}{u.scaffold ? ` · ${t('outlook')}` : ''}{ui === currentUnitIdx ? ` · ${t('nowLabel')}` : ''}</p>
                    <h2>{localized(u, lang).title}</h2>
                  </div>
                  <span className="muted small unit-meta">{t('unitMeta', { n: ids.length, stars, max: ids.length * 3 })}</span>
                </summary>
                <ul className="piece-list wide">
                  {ids.map(({ id, strand }) => {
                    const c = CURRICULUM_SCORES.get(id)!;
                    return row(id, scoreTitle(id), ` · ${strandLabel(strand, lang)}${c.kind === 'technik' ? (strand === 'technik' ? '' : ` · ${t('technique')}`) : ` · ${scoreKindLabel(c.kind, lang)}`}${c.score.composer ? ` · ${c.score.composer}` : ''}`);
                  })}
                </ul>
              </details>
            </section>
          );
        })}

      {filter === 'alle' && state.customScores.length === 0 && ownSection}
    </div>
  );
}
