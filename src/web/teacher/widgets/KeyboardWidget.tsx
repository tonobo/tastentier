import { useMemo } from 'react';
import type { ChatWidget } from '../../../shared/teacherChat';
import { KeyboardFigureView } from '../../components/LessonText';
import { useApp } from '../../state';
import { keyboardFigureOf } from './links';

type KeyboardWidgetData = Extract<ChatWidget, { type: 'keyboard' }>;

export function KeyboardWidget({ widget }: { widget: KeyboardWidgetData }) {
  const naming = useApp().state.settings.naming;
  const fig = useMemo(() => keyboardFigureOf(widget), [widget]);
  return (
    <div className="chat-widget widget-keyboard" data-testid="widget-keyboard" data-notes={widget.notes.join(',')} data-fingers={(widget.fingers ?? []).map((f) => f ?? '').join(',')}>
      <KeyboardFigureView fig={fig} naming={naming} />
    </div>
  );
}
