// Settings: how lively the Tastentier is (full / reduced / off), stored in the learner's settings.

import { Link } from 'react-router-dom';
import { Segmented } from '../components/bits';
import { useT } from '../i18n';
import { useApp } from '../state';
import { mascotUiMsg } from './mascot.i18n';

export function MascotMotionSetting() {
  const { state, saveSettings } = useApp();
  const t = useT(mascotUiMsg);
  return (
    <div className="field">
      <span className="label">{t('settingTitle')}</span>
      <Segmented
        label={t('settingTitle')} testId="mascot-motion" value={state.settings.mascotMotion ?? 'full'} onChange={(v) => void saveSettings({ mascotMotion: v })}
        options={[{ value: 'full', label: t('settingFull') }, { value: 'reduced', label: t('settingReduced') }, { value: 'off', label: t('settingOff') }]}
      />
      <p className="muted small">{t('settingHint')} <Link to="/maskottchen">{t('galleryLink')}</Link></p>
    </div>
  );
}
