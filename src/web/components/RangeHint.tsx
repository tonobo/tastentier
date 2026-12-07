import { Link } from 'react-router-dom';
import { defineMessages } from '../../shared/i18n/core';
import { noteName } from '../../shared/music';
import { instrumentRange, pitchesOutOfRange } from '../../shared/settings';
import { useT } from '../i18n';
import { useApp } from '../state';

export const rangeMsg = defineMessages({
  de: {
    piece: 'Dieses Stück',
    line: 'Diese Zeile',
    note: 'Diese Note',
    task: 'Diese Aufgabe',
    oneLower: 'einen tieferen Ton (bis {name})',
    manyLower: 'tiefere Töne (bis {name})',
    oneHigher: 'einen höheren Ton (bis {name})',
    manyHigher: 'höhere Töne (bis {name})',
    and: ' und ',
    label: 'Tonumfang:',
    needs: '{what} braucht {parts}, als dein Instrument laut Einstellungen hat ({low} bis {high}, {keys} Tasten).',
    advice: 'Verschiebe den Tonbereich mit den Oktavtasten deines Keyboards oder spiele diese Töne auf der Bildschirmtastatur. Stimmt der Tonumfang nicht, ändere ihn in den',
    settings: 'Einstellungen',
  },
  en: {
    piece: 'This piece',
    line: 'This line',
    note: 'This note',
    task: 'This exercise',
    oneLower: 'a lower note (down to {name})',
    manyLower: 'lower notes (down to {name})',
    oneHigher: 'a higher note (up to {name})',
    manyHigher: 'higher notes (up to {name})',
    and: ' and ',
    label: 'Range:',
    needs: '{what} needs {parts} than your instrument has according to the settings ({low} to {high}, {keys} keys).',
    advice: 'Shift the range with the octave buttons of your keyboard or play these notes on the on-screen keyboard. If the range is not right, change it in the',
    settings: 'settings',
  },
});

/**
 * A hint when a piece or exercise needs notes the learner's instrument does not have (small keyboards).
 * Renders nothing when everything fits. `what` names the thing that needs the notes.
 */
export function RangeHint({ pitches, what = 'piece' }: { pitches: number[]; what?: 'piece' | 'line' | 'note' | 'task' }) {
  const settings = useApp().state.settings;
  const t = useT(rangeMsg);
  const inst = instrumentRange(settings);
  const out = pitchesOutOfRange(pitches, inst);
  if (!out.length) return null;
  const name = (p: number) => noteName(p, settings.naming);
  const below = out.filter((p) => p < inst.low);
  const above = out.filter((p) => p > inst.high);
  const parts = [
    below.length ? t(below.length === 1 ? 'oneLower' : 'manyLower', { name: name(below[0]) }) : '',
    above.length ? t(above.length === 1 ? 'oneHigher' : 'manyHigher', { name: name(above[above.length - 1]) }) : '',
  ].filter(Boolean);
  return (
    <p className="notice-box small" data-testid="range-hint" data-out={out.join(',')}>
      <strong>{t('label')}</strong> {t('needs', { what: t(what), parts: parts.join(t('and')), low: name(inst.low), high: name(inst.high), keys: inst.keys })}
      {' '}{t('advice')} <Link to="/einstellungen">{t('settings')}</Link>.
    </p>
  );
}
