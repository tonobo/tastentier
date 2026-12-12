// Model and effort, inside the message box: two compact dropdowns (text and a chevron) that open a small menu of
// native radio buttons, so arrow keys and screen readers work as usual. Escape or a click outside closes a menu and
// the focus returns to its button.

import { forwardRef, useEffect, useId, useImperativeHandle, useRef, useState, type ReactNode } from 'react';
import type { ChatEffort, ChatModelsResponse } from '../../shared/teacherChat';
import type { Lang, Translate } from '../../shared/i18n/core';
import type { teacherMsg } from '../pages/Teacher.i18n';
import { effectiveEffort, effectiveModel, modelDescription, modelLabel } from './models';
import type { ModelChoice } from './useTeacherChat';

type T = Translate<typeof teacherMsg.de>;

const EFFORT_KEY = { low: 'effortLow', medium: 'effortMedium', high: 'effortHigh' } as const;

export interface ModelPickerHandle {
  /** open the model menu (the /model command) */
  open: () => void;
}

const Chevron = () => (
  <svg className="model-caret" aria-hidden="true" viewBox="0 0 12 12" width="10" height="10"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
);

/** A button with a menu above it. */
function Dropdown({ label, aria, title, testid, open, setOpen, children }: {
  label: ReactNode; aria: string; title: string; testid: 'model' | 'effort'; open: boolean; setOpen: (v: boolean) => void; children: ReactNode;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const close = (focus = true) => {
    setOpen(false);
    if (focus) button.current?.focus();
  };
  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLInputElement>('input:checked')?.focus({ preventScroll: true });
    // the menu opens upwards: bring all of it into view (clear of the top bar, see scroll-margin in teacher.css)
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
    <div className="model-dropdown">
      <button
        ref={button} type="button" className="model-button" aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined}
        aria-label={aria} title={title} onClick={() => (open ? close() : setOpen(true))} data-testid={`${testid}-button`}
      >
        <span>{label}</span>
        <Chevron />
      </button>
      {open && (
        <div ref={panel} id={id} className={`model-panel ${testid}-panel`} role="dialog" aria-label={title} data-testid={`${testid}-panel`}>
          {children}
        </div>
      )}
    </div>
  );
}

export const ModelPicker = forwardRef<ModelPickerHandle, { models: ChatModelsResponse; choice: ModelChoice; onChange: (c: ModelChoice) => void; t: T; lang: Lang }>(
  function ModelPicker({ models, choice, onChange, t, lang }, ref) {
    const [open, setOpen] = useState<'model' | 'effort' | null>(null);
    const id = useId();
    const model = effectiveModel(models, choice.model);
    const effort = effectiveEffort(models, choice.effort);
    useImperativeHandle(ref, () => ({ open: () => setOpen(models.models.length > 1 ? 'model' : 'effort') }), [models]);
    const toggle = (which: 'model' | 'effort') => (v: boolean) => setOpen(v ? which : null);

    return (
      <div className="model-picker" data-testid="model-picker" data-model={model} data-effort={effort ?? ''}>
        {models.models.length > 1 && (
          <Dropdown
            label={modelLabel(models, model)} aria={t('modelAria', { model: modelLabel(models, model) })} title={t('modelTitle')} testid="model"
            open={open === 'model'} setOpen={toggle('model')}
          >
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
            <p className="muted small model-note">{t('modelNext')}</p>
          </Dropdown>
        )}
        {effort && models.efforts.length > 1 && (
          <Dropdown
            label={t(EFFORT_KEY[effort])} aria={t('effortAria', { effort: t(EFFORT_KEY[effort]) })} title={t('effortTitle')} testid="effort"
            open={open === 'effort'} setOpen={toggle('effort')}
          >
            <fieldset className="effort">
              <legend>{t('effortTitle')}</legend>
              {models.efforts.map((e: ChatEffort) => (
                <label key={e} className={`model-option${e === effort ? ' current' : ''}`} data-effort={e}>
                  <input type="radio" name={`${id}-effort`} value={e} checked={e === effort} onChange={() => onChange({ ...choice, effort: e })} />
                  <span><strong>{t(EFFORT_KEY[e])}</strong></span>
                </label>
              ))}
            </fieldset>
          </Dropdown>
        )}
      </div>
    );
  },
);
