import { Component, useMemo, type ReactNode } from 'react';
import { splitLessonText, type KeyboardFigure, type NotenFigure } from '../../shared/lessonBlocks';
import { isBlackKey, noteName, pitchClassName, type NoteNaming } from '../../shared/music';
import { Markdown } from './bits';
import { StaticKeyboard, type StaticKeyMark } from './Keyboard';
import { ScoreView } from './ScoreView';
import { useLang, useT } from '../i18n';
import { figureMsg } from './components.i18n';

const DEV = import.meta.env.DEV;

/** A figure that fails while rendering shows a box; the lesson text around it stays readable. */
class FigureBoundary extends Component<{ children: ReactNode; source: string }, { error: Error | null }> {
  override state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  override render(): ReactNode {
    if (this.state.error) return <FigureError message={this.state.error.message} source={this.props.source} />;
    return this.props.children;
  }
}

function FigureError({ message, source }: { message: string; source: string }) {
  const t = useT(figureMsg);
  return (
    <div className="lesson-figure-error" role="note" data-testid="lesson-block-error">
      <strong>{t('figureError')}</strong>
      {DEV ? (
        <>
          <span>{message}</span>
          <pre>{source}</pre>
        </>
      ) : (
        <span className="detail">{message}</span>
      )}
    </div>
  );
}

function NotenFigureView({ fig, naming }: { fig: NotenFigure; naming: NoteNaming }) {
  return (
    <figure className="lesson-figure noten" data-testid="lesson-noten">
      <div className="lesson-score">
        <ScoreView
          score={fig.score} naming={naming} compact fitContent showNoteNames={fig.names} nameStyle={fig.nameStyle} showCounts={fig.counts}
          showFingering={fig.fingering} hideTime={fig.hideTime}
        />
      </div>
      {fig.caption && <figcaption>{fig.caption}</figcaption>}
    </figure>
  );
}

function KeyboardFigureView({ fig, naming }: { fig: KeyboardFigure; naming: NoteNaming }) {
  const t = useT(figureMsg);
  const { marks, names } = useMemo(() => {
    const marks: Record<number, StaticKeyMark> = {};
    const names: Record<number, string> = {};
    for (const k of fig.keys) {
      const auto = fig.names === 'markiert' || fig.names === 'alle' ? pitchClassName(k.pitch, naming, 0, k.acc) : fig.names === 'oktave' ? noteName(k.pitch, naming, 0, k.acc) : undefined;
      marks[k.pitch] = { group: k.group, label: k.label ?? auto };
    }
    if (fig.names === 'alle') for (let p = fig.from; p <= fig.to; p++) if (!isBlackKey(p)) names[p] = pitchClassName(p, naming);
    // orientation: middle C carries its name unless the figure labels keys itself
    if (fig.names === 'keine' && fig.from <= 60 && fig.to >= 60 && !marks[60]?.label) names[60] = naming === 'de' ? 'c¹' : 'C4';
    return { marks, names };
  }, [fig, naming]);
  const described = fig.keys.length ? t('keyboardMarked', { keys: fig.keys.map((k) => noteName(k.pitch, naming, 0, k.acc)).join(', ') }) : t('keyboard');
  return (
    <figure className="lesson-figure tastatur" data-testid="lesson-tastatur">
      <StaticKeyboard from={fig.from} to={fig.to} marks={marks} names={names} label={described} />
      {fig.caption && <figcaption>{fig.caption}</figcaption>}
    </figure>
  );
}

/**
 * Lesson markdown with figure blocks (```noten and ```tastatur, see shared/lessonBlocks.ts).
 * Broken blocks render an error box, never an exception.
 */
export function LessonText({ text, naming = 'de', className }: { text: string; naming?: NoteNaming; className?: string }) {
  const lang = useLang();
  const segments = useMemo(() => splitLessonText(text, lang), [text, lang]);
  const t = useT(figureMsg);
  return (
    <div className={`lesson-text ${className ?? ''}`}>
      {segments.map((s, i) => {
        if (s.kind === 'markdown') return <Markdown key={i} text={s.text} />;
        if (s.error || !s.figure) return <FigureError key={i} message={s.error ?? t('unknownError')} source={s.source} />;
        return (
          <FigureBoundary key={i} source={s.source}>
            {s.kind === 'noten' ? <NotenFigureView fig={s.figure} naming={naming} /> : <KeyboardFigureView fig={s.figure} naming={naming} />}
          </FigureBoundary>
        );
      })}
    </div>
  );
}
