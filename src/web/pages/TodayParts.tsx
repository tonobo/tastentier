// Parts of the start page: the first-run welcome and the "your next songs" card.
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { getLesson, localized } from '../../shared/curriculum';
import { LANG_NAMES, LANGS, type Lang } from '../../shared/i18n/core';
import { Segmented } from '../components/bits';
import { useMidi } from '../midi/provider';
import { useLang, useSetLang, useT } from '../i18n';
import { nextSongs } from '../lib/songs';
import { useApp } from '../state';
import { todayMsg } from './Today.i18n';

/**
 * First visit: three short steps – what to call you (and the language), the piano, how a day works – and one
 * button into the first lesson. Shown until it is finished or put aside, and never once practice has begun.
 */
export function Welcome({ firstLink }: { firstLink: string }) {
  const { state, saveSettings, refresh } = useApp();
  const midi = useMidi();
  const t = useT(todayMsg);
  const lang = useLang();
  const setLang = useSetLang();
  const [name, setName] = useState(state.settings.name);
  const connected = midi.activeInputs.length > 0;

  const nameChange = () => {
    const trimmed = name.trim();
    return trimmed !== state.settings.name ? { name: trimmed } : null;
  };
  // the greeting above reads the name from the state, so load it again after a change
  const saveName = async (e?: FormEvent) => {
    e?.preventDefault();
    const patch = nameChange();
    if (patch) {
      await saveSettings(patch);
      void refresh();
    }
  };
  const finish = async () => {
    const patch = nameChange();
    await saveSettings({ welcomeDone: true, ...patch });
    if (patch) void refresh();
  };
  const chooseLang = (l: Lang) => {
    setLang(l);
    void saveSettings({ language: l });
  };

  return (
    <section className="card welcome" data-testid="welcome" aria-labelledby="welcome-title">
      <h2 id="welcome-title">{t('welcomeTitle')}</h2>
      <p className="muted">{t('welcomeIntro')}</p>
      <ol className="welcome-steps">
        <li data-step="name">
          <span className="welcome-num" aria-hidden="true">1</span>
          <div>
            <label className="label" htmlFor="welcome-name">{t('welcomeNameLabel')}</label>
            <form className="row" onSubmit={(e) => void saveName(e)}>
              <input id="welcome-name" type="text" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => void saveName()} maxLength={60} placeholder={t('welcomeNamePlaceholder')} autoComplete="given-name" data-testid="welcome-name" />
            </form>
            <div className="welcome-lang">
              <span className="muted small">{t('welcomeLanguage')}</span>
              <Segmented value={lang} onChange={chooseLang} label={t('welcomeLanguage')} testId="welcome-language" options={LANGS.map((l) => ({ value: l, label: LANG_NAMES[l] }))} />
            </div>
          </div>
        </li>
        <li data-step="piano" data-connected={String(connected)}>
          <span className={`welcome-num${connected ? ' ok' : ''}`} aria-hidden="true">{connected ? '✓' : '2'}</span>
          <div>
            <strong>{t('welcomePianoTitle')}</strong>
            {connected ? (
              <p className="hint" data-testid="welcome-piano">{t('welcomePianoConnected', { name: midi.activeInputs.map((p) => p.name).join(', ') })}</p>
            ) : (
              <>
                <p className="hint" data-testid="welcome-piano">
                  {midi.status === 'unsupported' ? t('midiUnsupported') : midi.status === 'denied' ? t('midiDenied') : t('midiConnectHint')} {t('welcomeNoPiano')}
                </p>
                {midi.status !== 'unsupported' && (
                  <button type="button" className="btn tiny" onClick={midi.connect} data-testid="welcome-connect">{t('welcomeConnect')}</button>
                )}
              </>
            )}
          </div>
        </li>
        <li data-step="how">
          <span className="welcome-num" aria-hidden="true">3</span>
          <div>
            <strong>{t('welcomeHowTitle')}</strong>
            <p className="hint">{t('welcomeHowText')}</p>
          </div>
        </li>
      </ol>
      <div className="row welcome-actions">
        <Link className="btn primary big" to={firstLink} onClick={() => void finish()} data-testid="welcome-start">{t('welcomeStart')}</Link>
        <button type="button" className="btn ghost" onClick={() => void finish()} data-testid="welcome-later">{t('welcomeLater')}</button>
      </div>
    </section>
  );
}

const STATUS_KEY = { done: 'songDone', now: 'songNow', soon: 'songSoon' } as const;

/** The next songs on the path: which one is open now and which ones are coming, so the way to music is visible. */
export function NextSongs() {
  const { state, plan, scoreTitle } = useApp();
  const t = useT(todayMsg);
  const lang = useLang();
  const completed = Object.entries(state.lessons).filter(([, l]) => l.completedAt).map(([id]) => id);
  const todayRefs = (plan?.items ?? []).flatMap((i) => [i.ref.id, ...(i.targetScoreId ? [i.targetScoreId] : [])]);
  const songs = nextSongs(state.pieces, completed, 4, todayRefs);
  if (!songs.length) return null;
  return (
    <section className="card songs" data-testid="today-songs">
      <div className="section-head">
        <div>
          <span className="tile-kicker">{t('songsKicker')}</span>
          <h2>{t('songsTitle')}</h2>
        </div>
        <Link className="btn tiny ghost" to="/stuecke?filter=stueck">{t('songsAll')}</Link>
      </div>
      <ol className="song-list">
        {songs.map((s) => {
          const lesson = getLesson(s.lessonId);
          const lessonTitle = lesson ? localized(lesson, lang).title : '';
          const to = s.status === 'soon' ? `/lernpfad/${s.lessonId}` : `/ueben/${s.scoreId}`;
          return (
            <li key={s.scoreId} data-score={s.scoreId} data-status={s.status}>
              <Link to={to}>
                <span className={`song-dot ${s.status}`} aria-hidden="true">{s.status === 'done' ? '✓' : s.status === 'now' ? '♪' : ''}</span>
                <span className="song-main">
                  <strong>{scoreTitle(s.scoreId)}</strong>
                  <span className="muted small">{s.status === 'soon' ? t('songAfter', { n: s.unitN, lesson: lessonTitle }) : lessonTitle}</span>
                </span>
                <span className={`badge${s.status === 'done' ? ' good' : s.status === 'now' ? ' now' : ''}`}>{t(STATUS_KEY[s.status])}</span>
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
