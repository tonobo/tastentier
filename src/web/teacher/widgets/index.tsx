// Placeholder so the chat builds on its own: renders a widget as its caption or label. The real widgets
// (keyboard diagram, score excerpt, practice button, change card) come from the teacher-tools work and
// replace this file.

import type { ChatWidget } from '../../../shared/teacherChat';

export function ChatWidgetView({ widget }: { widget: ChatWidget }) {
  const text = widget.type === 'practice' ? widget.label : widget.type === 'change' ? widget.summary : (widget.caption ?? '');
  return <p className="chat-widget-placeholder">{text}</p>;
}
