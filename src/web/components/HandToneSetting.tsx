// Settings: the skin tone of the drawn hands, as swatches (a radio group).

import { HAND_COLOURS, HAND_TONES, handToneColours } from '../../shared/handTones';
import { useT } from '../i18n';
import { useApp } from '../state';
import { handsMsg } from './Hands.i18n';
import './hands.css';

export function HandToneSetting() {
  const { state, saveSettings } = useApp();
  const t = useT(handsMsg);
  const value = state.settings.handTone ?? 'tone3';
  return (
    <div className="field hand-tone">
      <span className="label" id="hand-tone-label">{t('toneTitle')}</span>
      <div className="tone-swatches" role="radiogroup" aria-labelledby="hand-tone-label" data-testid="hand-tone" data-value={value}>
        {HAND_TONES.map((tone) => {
          const c = handToneColours(tone);
          return (
            <button
              key={tone} type="button" role="radio" aria-checked={tone === value} aria-label={t(tone)} title={t(tone)} data-value={tone}
              className={`tone-swatch${tone === value ? ' active' : ''}`} onClick={() => void saveSettings({ handTone: tone })}
              style={c ? { background: c.skin, borderColor: c.edge } : { background: `linear-gradient(135deg, ${HAND_COLOURS.R} 0 50%, ${HAND_COLOURS.L} 50% 100%)` }}
            />
          );
        })}
      </div>
      <p className="muted small">{t('toneHint')}</p>
    </div>
  );
}
