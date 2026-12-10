// Every move and reaction of the Tastentier, to try out (/maskottchen). Linked from Progress; used by the E2E
// tests and for screenshots.

import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Segmented } from '../components/bits';
import { useT } from '../i18n';
import { bus as inputBus } from '../midi/bus';
import { AnimatedMascot, useMascotMotion, type MascotController } from '../mascot/AnimatedMascot';
import { mascotMoveMsg, mascotUiMsg } from '../mascot/mascot.i18n';
import { EVENT_NAMES, MOVE_NAMES, MOVES, type MascotMotion, type MascotMove, type MoveCategory } from '../mascot/moves';
import { useApp } from '../state';

const CATEGORIES: MoveCategory[] = ['basic', 'joy', 'dance', 'hello', 'think', 'comfort', 'sleep', 'milestone', 'outfit', 'idle'];
const MELODY = [60, 64, 67, 72, 67, 64, 60];

export function MascotGalleryPage() {
  const { state } = useApp();
  const t = useT(mascotUiMsg);
  const tm = useT(mascotMoveMsg);
  const setting = useMascotMotion();
  const [stage, setStage] = useState(Math.max(state.mascot.stage, 5));
  const [motion, setMotion] = useState<Exclude<MascotMotion, 'off'>>(setting === 'reduced' ? 'reduced' : 'full');
  const [bpm, setBpm] = useState(100);
  const [bubble, setBubble] = useState(true);
  const [winter, setWinter] = useState(false);
  const [current, setCurrent] = useState<MascotMove | null>(null);
  const ctl = useRef<MascotController | null>(null);

  const play = (m: MascotMove) => {
    setCurrent(m);
    ctl.current?.play([m], bpm);
  };
  const melody = () => {
    MELODY.forEach((p, i) => {
      window.setTimeout(() => inputBus.emit({ type: 'on', pitch: p, vel: 80, t: performance.now(), source: 'virtual' }), i * 220);
      window.setTimeout(() => inputBus.emit({ type: 'off', pitch: p, t: performance.now(), source: 'virtual' }), i * 220 + 180);
    });
  };

  return (
    <div className="page mascot-gallery" data-testid="mascot-gallery" data-move-count={MOVE_NAMES.length}>
      <p className="crumbs"><Link to="/fortschritt">{t('backToProgress')}</Link></p>
      <h1>{t('galleryTitle')}</h1>
      <p className="muted">{t('galleryIntro')}</p>
      {setting === 'off' && <p className="notice-box small">{t('motionOffHint')}</p>}
      <div className="gallery-grid">
        <div className="gallery-side">
        <section className="card sticky-stage">
          <div className="stage-box">
            <AnimatedMascot
              stage={stage} size={200} motion={motion} controllerRef={ctl} bubble={bubble} idleLife keysFromMidi followPointer interactive
              season={winter ? 'winter' : null} testId="gallery-mascot"
            />
          </div>
        </section>
        <section className="card gallery-controls">
          <div className="field">
            <span className="label">{t('stage')}</span>
            <Segmented label={t('stage')} testId="gallery-stage" value={String(stage)} onChange={(v) => setStage(Number(v))} options={[0, 1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: String(n + 1) }))} />
          </div>
          <div className="field">
            <span className="label">{t('motionLabel')}</span>
            <Segmented label={t('motionLabel')} testId="gallery-motion" value={motion} onChange={setMotion} options={[{ value: 'full', label: t('settingFull') }, { value: 'reduced', label: t('settingReduced') }]} />
          </div>
          <div className="field">
            <label className="label" htmlFor="gallery-bpm">{t('tempo', { bpm })}</label>
            <input id="gallery-bpm" type="range" min={50} max={180} step={5} value={bpm} onChange={(e) => setBpm(Number(e.target.value))} />
          </div>
          <div className="row">
            <label className="small check-row"><input type="checkbox" checked={bubble} onChange={(e) => setBubble(e.target.checked)} /> {t('bubbles')}</label>
            <label className="small check-row"><input type="checkbox" checked={winter} onChange={(e) => setWinter(e.target.checked)} /> {t('winter')}</label>
            <button type="button" className="btn tiny" onClick={melody} data-testid="gallery-melody">{t('playNotes')}</button>
          </div>
        </section>
        </div>
        <div className="card move-groups">
          {CATEGORIES.map((c) => (
            <section key={c} data-category={c}>
              <h3>{t(`cat${c}` as const)}</h3>
              <div className="move-buttons">
                {MOVE_NAMES.filter((m) => MOVES[m].category === c).map((m) => {
                  const need = (MOVES[m] as { minStage?: number }).minStage;
                  return (
                    <button
                      key={m} type="button" className="btn tiny" aria-pressed={current === m} data-move-button={m} disabled={need !== undefined && stage < need}
                      onClick={() => play(m)}
                    >
                      {tm(m)}
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
          <section data-category="reactions">
            <h3>{t('reactions')}</h3>
            <div className="move-buttons">
              {EVENT_NAMES.map((e) => (
                <button key={e} type="button" className="btn tiny" data-event-button={e} onClick={() => { setCurrent(null); ctl.current?.trigger(e, { bpm }); }}>
                  {tm(`ev${e}` as const)}
                </button>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
