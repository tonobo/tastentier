// The small Tastentier in the corner. It appears on pages without a big mascot (practice, trainers) when there
// is something to react to, says a short line and slips away again. While the learner plays it only keeps time
// with its tail, and only with full motion. Mounted once in the shell.

import { useEffect, useState } from 'react';
import { Mascot } from '../components/Mascot';
import { useT } from '../i18n';
import { useApp } from '../state';
import { currentSeason, useLiveMascot, useMascotMotion } from './AnimatedMascot';
import { mascotBus } from './bus';
import { mascotSpeechMsg } from './mascot.i18n';
import { MOVES } from './moves';

const STAGE_KEY = 'tastentier.mascot.stage';

/** Notices when the mascot reached a new stage (also between visits) and lets it grow on screen. */
function useStageUp(userId: string, stage: number) {
  useEffect(() => {
    const key = `${STAGE_KEY}.${userId}`;
    let stored: number | null = null;
    try {
      const v = localStorage.getItem(key);
      stored = v === null ? null : Number(v);
      localStorage.setItem(key, String(stage));
    } catch {
      return;
    }
    if (stored === null || !Number.isFinite(stored) || stage <= stored) return;
    // let the page (and its primary mascot) mount first
    const id = window.setTimeout(() => mascotBus.emit('stageUp'), 700);
    return () => window.clearTimeout(id);
  }, [userId, stage]);
}

export function MascotCompanion() {
  const { state } = useApp();
  const motion = useMascotMotion();
  const stage = state.mascot.stage;
  useStageUp(state.user.id, stage);
  const m = useLiveMascot({ stage, motion, listen: motion === 'off' ? null : 'secondary' });
  const t = useT(mascotSpeechMsg);
  const [last, setLast] = useState('');
  const { move, event, speech, seq } = m.state;
  useEffect(() => {
    if (event) setLast(event);
  }, [event, seq]);
  if (motion === 'off') return null;
  const ambient = MOVES[move].ms === 0 && move !== 'idle';
  // during an attempt only the full-motion companion keeps time; reduced motion stays out of the way
  const visible = move !== 'idle' && !(ambient && motion === 'reduced');
  return (
    <div
      className="mascot-companion" data-testid="mascot-companion" data-visible={String(visible)} data-move={move} data-reaction={event ?? ''}
      data-last-reaction={last} data-ambient={String(ambient)} aria-hidden={!visible}
    >
      {visible && speech && !ambient && <div className="mascot-bubble" role="status" key={seq}>{t(speech as keyof typeof mascotSpeechMsg.de)}</div>}
      <Mascot stage={stage} size={84} move={move} seq={seq} motion={motion} beatMs={m.beat?.ms} beatDelayMs={m.beat?.delay} season={currentSeason()} svgRef={m.svgRef} />
    </div>
  );
}
