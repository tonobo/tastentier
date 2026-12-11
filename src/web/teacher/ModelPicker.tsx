// Compact model and effort choice in the composer bar: a button with the current model, opening a small panel
// with the models (name and one line) and the effort. Native radio buttons, so arrow keys and screen readers
// work as usual; Escape or a click outside closes it and the focus returns to the button.

import { forwardRef, useEffect, useId, useImperativeHandle, useRef, useState } from 'react';
import type { ChatEffort, ChatModelsResponse } from '../../shared/teacherChat';
import type { Lang, Translate } from '../../shared/i18n/core';
import type { teacherMsg } from '../pages/Teacher.i18n';
import { effectiveEffort, effectiveModel, modelDescription, modelLabel } from './models';
import type { ModelChoice } from './useTeacherChat';

type T = Translate<typeof teacherMsg.de>;

const EFFORT_KEY = { low: 'effortLow', medium: 'effortMedium', high: 'effortHigh' } as const;

export interface ModelPickerHandle {
  open: () => void;
}

export const ModelPicker = forwardRef<ModelPickerHandle, { models: ChatModelsResponse; choice: ModelChoice; onChange: (c: ModelChoice) => void; t: T; lang: Lang }>(
  function ModelPicker({ models, choice, onChange, t, lang }, ref) {
    const [open, setOpen] = useState(false);
    const button = useRef<HTMLButtonElement>(null);
    const panel = useRef<HTMLDivElement>(null);
    const id = useId();
    const model = effectiveModel(models, choice.model);
    const effort = effectiveEffort(models, choice.effort);
    useImperativeHandle(ref, () => ({ open: () => setOpen(true) }), []);

    const close = (focus = true) => {
      setOpen(false);
      if (focus) button.current?.focus();
    };
    useEffect(() => {
      if (!open) return;
      panel.current?.querySelector<HTMLInputElement>('input:checked')?.focus({ preventScroll: true });
      // the panel opens upwards: bring all of it into view (clear of the top bar, see scroll-margin in teacher.css)
      panel.current?.scrollIntoView({ block: 'nearest' });
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          close();
        }
      };
      const onDown = (e: PointerEvent) => {
        const el = e.target as Node;
        if (!panel.current?.contains(el) && !button.current?.contains(el)) close(false);
      };
      document.addEventListener('keydown', onKey);
      document.addEventListener('pointerdown', onDown);
      return () => {
        document.removeEventListener('keydown', onKey);
        document.removeEventListener('pointerdown', onDown);
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);

    return (
      <div className="model-picker" data-testid="model-picker" data-model={model} data-effort={effort ?? ''}>
        <button
          ref={button} type="button" className="model-button" aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined}
          aria-label={t('modelAria', { model: modelLabel(models, model) })} onClick={() => (open ? close() : setOpen(true))} data-testid="model-button"
        >
          <span>{modelLabel(models, model)}</span>
          {effort && models.efforts.length > 1 && <span className="model-effort">· {t(EFFORT_KEY[effort])}</span>}
          <span aria-hidden="true" className="model-caret">▾</span>
        </button>
        {open && (
          <div ref={panel} id={id} className="model-panel" role="dialog" aria-label={t('modelTitle')} data-testid="model-panel">
            {models.models.length > 1 && (
              <fieldset>
                <legend>{t('modelTitle')}</legend>
                {models.models.map((m) => (
                  <label key={m.id} className={`model-option${m.id === model ? ' current' : ''}`} data-model={m.id}>
                    <input type="radio" name={`${id}-model`} value={m.id} checked={m.id === model} onChange={() => onChange({ ...choice, model: m.id })} />
                    <span>
                      <strong>{m.label}</strong>
                      <span className="model-desc">{modelDescription(models, m.id, lang)}</span>
                    </span>
                  </label>
                ))}
              </fieldset>
            )}
            {models.efforts.length > 1 && (
              <fieldset className="effort">
                <legend>{t('effortTitle')}</legend>
                <div className="effort-options">
                  {models.efforts.map((e: ChatEffort) => (
                    <label key={e} className={e === effort ? 'current' : ''} data-effort={e}>
                      <input type="radio" name={`${id}-effort`} value={e} checked={e === effort} onChange={() => onChange({ ...choice, effort: e })} />
                      {t(EFFORT_KEY[e])}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <p className="muted small model-note">{t('modelNext')}</p>
            <button type="button" className="btn tiny" onClick={() => close()}>{t('threadsClose')}</button>
          </div>
        )}
      </div>
    );
  },
);
