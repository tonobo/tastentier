// Widgets of the teacher's chat answers (ChatWidget in shared/teacherChat.ts). The chat renders a widget block with
// <ChatWidgetView widget={…} />; a widget that cannot be drawn shows a short note instead of breaking the answer.

import { Component, type ReactNode } from 'react';
import type { ChatWidget } from '../../../shared/teacherChat';
import { useT } from '../../i18n';
import { ChangeWidget } from './ChangeWidget';
import { KeyboardWidget } from './KeyboardWidget';
import { PracticeWidget } from './PracticeWidget';
import { ScoreExcerptWidget } from './ScoreExcerptWidget';
import { VideoWidget } from './VideoWidget';
import { widgetMsg } from './widgets.i18n';
import './widgets.css';

export { practiceHref } from './links';

class WidgetBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render(): ReactNode {
    return this.state.failed ? <WidgetError /> : this.props.children;
  }
}

function WidgetError() {
  const t = useT(widgetMsg);
  return <p className="chat-widget widget-error muted small" data-testid="widget-error">{t('widgetError')}</p>;
}

function WidgetSwitch({ widget }: { widget: ChatWidget }) {
  switch (widget.type) {
    case 'keyboard': return <KeyboardWidget widget={widget} />;
    case 'score_excerpt': return <ScoreExcerptWidget widget={widget} />;
    case 'practice': return <PracticeWidget widget={widget} />;
    case 'change': return <ChangeWidget widget={widget} />;
    case 'video': return <VideoWidget widget={widget} />;
    default: return <WidgetError />;
  }
}

export function ChatWidgetView({ widget }: { widget: ChatWidget }) {
  return (
    <WidgetBoundary>
      <WidgetSwitch widget={widget} />
    </WidgetBoundary>
  );
}
