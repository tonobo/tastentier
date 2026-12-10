import { marked } from 'marked';
import { Fragment, useMemo, type ReactNode } from 'react';
import { formatDate, type Lang } from '../../shared/i18n/core';
import { CLEAN_RUNS_PER_STEP, LADDER, type PieceProgress } from '../../shared/progress';
import { currentLang, useT } from '../i18n';
import { bitsMsg } from './components.i18n';

/**
 * A text with the quarter-note sign of tempo marks ("♩ = 92"): the sign is drawn, because the character comes
 * from whatever fallback font has it – often a wide one that leaves a gap before the "=". The character stays in
 * the text for screen readers and copying.
 */
export function noteText(text: string): ReactNode {
  const parts = text.split('♩');
  if (parts.length === 1) return text;
  return parts.map((part, i) => (
    <Fragment key={i}>
      {i > 0 && (
        <span className="note-glyph">
          <span className="visually-hidden">♩</span>
          <svg viewBox="0 0 8 16" aria-hidden="true"><ellipse cx="3.3" cy="12.9" rx="3.1" ry="2.2" transform="rotate(-22 3.3 12.9)" /><rect x="5.5" y="1.2" width="1.1" height="11.6" rx="0.5" /></svg>
        </span>
      )}
      {part}
    </Fragment>
  ));
}

export function Stars({ n, size = 18 }: { n: number; size?: number }) {
  const t = useT(bitsMsg);
  return (
    <span className="stars" aria-label={t('stars', { n })} data-stars={n} style={{ fontSize: size }}>
      {[1, 2, 3].map((i) => (
        <span key={i} className={i <= n ? 'on' : ''}>★</span>
      ))}
    </span>
  );
}

/** Tempo ladder: five steps, the current one with dots for clean runs. */
export function Ladder({ progress, compact = false }: { progress?: PieceProgress; compact?: boolean }) {
  const idx = progress?.ladderIdx ?? 0;
  const streak = progress?.cleanStreak ?? 0;
  const complete = idx >= LADDER.length - 1 && streak >= CLEAN_RUNS_PER_STEP;
  const t = useT(bitsMsg);
  return (
    <div className={`ladder${compact ? ' compact' : ''}`} data-testid="ladder" data-step={LADDER[Math.min(idx, LADDER.length - 1)]} data-streak={streak} aria-label={t('ladder', { pct: LADDER[idx]! })}>
      {LADDER.map((pct, i) => {
        const state = i < idx || complete ? 'done' : i === idx ? 'current' : 'locked';
        return (
          <div key={pct} className={`step ${state}`}>
            <span className="pct">{pct} %</span>
            {state === 'current' && (
              <span className="dots" aria-label={t('cleanRuns', { n: streak, of: CLEAN_RUNS_PER_STEP })}>
                {Array.from({ length: CLEAN_RUNS_PER_STEP }, (_, k) => (
                  <i key={k} className={k < streak ? 'on' : ''} />
                ))}
              </span>
            )}
            {state === 'done' && <span className="check">✓</span>}
          </div>
        );
      })}
    </div>
  );
}

marked.setOptions({ gfm: true, breaks: false });

export function Markdown({ text, className }: { text: string; className?: string }) {
  const html = useMemo(() => marked.parse(text, { async: false }) as string, [text]);
  return <div className={`prose ${className ?? ''}`} dangerouslySetInnerHTML={{ __html: html }} />;
}

/** Markdown from the model: rendered as text-only markdown with HTML escaped. */
export function SafeMarkdown({ text, className }: { text: string; className?: string }) {
  const html = useMemo(() => {
    const escaped = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return marked.parse(escaped, { async: false }) as string;
  }, [text]);
  return <div className={`prose ${className ?? ''}`} dangerouslySetInnerHTML={{ __html: html }} />;
}

export function formatMinutes(seconds: number): string {
  const m = Math.round(seconds / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

/** Short day ("7. Dez." / "7 Dec") in the given language – by default the one the app is showing. */
export function formatDay(day: string, lang: Lang = currentLang()): string {
  return formatDate(lang, day, { day: 'numeric', month: 'short' });
}

export function Segmented<T extends string>({ value, options, onChange, label, testId }: { value: T; options: { value: T; label: string; disabled?: boolean }[]; onChange: (v: T) => void; label: string; testId?: string }) {
  return (
    <div className="segmented" role="group" aria-label={label} data-testid={testId}>
      {options.map((o) => (
        <button key={o.value} type="button" className={o.value === value ? 'active' : ''} aria-pressed={o.value === value} disabled={o.disabled} onClick={() => onChange(o.value)} data-value={o.value}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
