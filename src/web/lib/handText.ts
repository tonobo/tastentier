// Plain-language sentences about the hands: which finger plays now, how the hand moves next, where it starts.
// Pure (the translator is passed in), so the texts are unit-tested in both languages.

import type { Translate } from '../../shared/i18n/core';
import { landmarkOf, type HandFrame, type HandMove } from '../../shared/engine/handPositions';
import { noteName, pitchClassName, type NoteNaming } from '../../shared/music';
import type { Finger, Hand } from '../../shared/score';
import type { handsMsg } from '../components/Hands.i18n';

type T = Translate<(typeof handsMsg)['de']>;

const FINGER = { 1: 'f1', 2: 'f2', 3: 'f3', 4: 'f4', 5: 'f5' } as const;
const FINGER_CAP = { 1: 'F1', 2: 'F2', 3: 'F3', 4: 'F4', 5: 'F5' } as const;

/** "Mittelfinger (3)" / "middle finger (3)"; `cap` for the start of a sentence. */
export function fingerLabel(t: T, f: Finger, cap = false): string {
  return t('fingerNo', { name: t((cap ? FINGER_CAP : FINGER)[f]), n: f });
}

/** The sentence for a movement into an event, or null when there is nothing to say (none, start). */
export function moveText(t: T, m: HandMove, naming: NoteNaming, keySig = 0): string | null {
  const pc = (p: number) => pitchClassName(p, naming, keySig);
  const rest = m.inRest ? t('inRest') : '';
  const landmark = t(landmarkOf(m.to).landmark);
  switch (m.kind) {
    case 'shift':
      return m.finger === 1
        ? t('shiftThumb', { from: pc(m.from), to: pc(m.to), rest })
        : t('shiftOther', { finger: fingerLabel(t, m.finger), to: pc(m.to), thumb: pc(m.thumbTo), rest });
    case 'jump': {
      if (m.octaves) {
        const down = m.direction === 'down';
        const dist = m.octaves === 1 ? t(down ? 'octaveDown' : 'octaveUp') : t(down ? 'octavesDown' : 'octavesUp', { n: m.octaves });
        return t('jumpOctave', { finger: fingerLabel(t, m.finger), to: pc(m.to), dist, landmark });
      }
      return t('jumpKeys', { finger: fingerLabel(t, m.finger), to: pc(m.to), n: Math.abs(m.whiteKeys), dir: t(m.direction === 'down' ? 'down' : 'up'), landmark });
    }
    case 'thumb-under':
      return t('thumbUnder', { pivot: m.pivot ?? 3, to: pc(m.to) });
    case 'finger-over':
      return t('fingerOver', { finger: fingerLabel(t, m.finger, true), to: pc(m.to) });
    case 'stretch':
      return t('stretch', { finger: fingerLabel(t, m.finger, true), to: pc(m.to) });
    case 'contract':
      return t('contract', { finger: fingerLabel(t, m.finger, true), to: pc(m.to) });
    default:
      return null;
  }
}

/** "Rechts: Mittelfinger (3) auf c¹" for the notes a hand plays in this event. */
export function nowText(t: T, hand: Hand, frame: HandFrame, naming: NoteNaming, keySig = 0): string {
  const h = t(hand === 'R' ? 'right' : 'left');
  if (!frame.playing || !frame.plays.length) return t('rests', { hand: t(hand === 'R' ? 'rightHand' : 'leftHand') });
  if (frame.plays.length === 1) {
    const p = frame.plays[0];
    return t('now', { hand: h, finger: fingerLabel(t, p.finger), note: noteName(p.pitch, naming, keySig) });
  }
  return t('nowChord', { hand: h, fingers: frame.plays.map((p) => `${p.finger} ${pitchClassName(p.pitch, naming, keySig)}`).join(' · ') });
}

/** Lines of the start position card for one hand. */
export function startLines(t: T, hand: Hand, frame: HandFrame, naming: NoteNaming, keySig = 0): { head: string; frame: string; landmark: string } {
  const p = [...frame.plays].sort((a, b) => a.finger - b.finger)[0];
  const name = (x: number) => noteName(x, naming, keySig);
  const head = t('startHand', { hand: t(hand === 'R' ? 'rightHand' : 'leftHand'), finger: fingerLabel(t, p.finger), note: name(p.pitch) });
  const thumb = name(frame.pose[0]);
  const pinky = name(frame.pose[4]);
  const frameText = p.finger === 1 ? t('startFrameThumb', { pinky }) : p.finger === 5 ? t('startFramePinky', { thumb }) : t('startFrame', { thumb, pinky });
  const lm = landmarkOf(p.pitch);
  const twins = lm.landmark === 'twins';
  // "left of / right of" take the dative in German, "between … of / one of" the genitive
  const side = lm.side === 'left' || lm.side === 'right';
  const group = t(side ? (twins ? 'twinsDat' : 'tripletsDat') : twins ? 'twinsGen' : 'tripletsGen');
  // in the triplets G and A both lie between two black keys: say which two, or the sentence fits either
  const pc = ((p.pitch % 12) + 12) % 12;
  const between = twins ? 'sideBetween' : pc === 7 ? 'sideBetween12' : 'sideBetween23';
  const key = { left: 'sideLeft', right: 'sideRight', between, on: 'sideOn' } as const;
  const landmark = t(key[lm.side], { note: pitchClassName(p.pitch, naming, keySig), group });
  return { head, frame: frameText, landmark };
}
