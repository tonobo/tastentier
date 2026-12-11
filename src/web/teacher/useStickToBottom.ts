// Autoscroll for the message list: while the learner is at the end, new content keeps it in view; once they
// scroll up to read, nothing moves and a "new messages" pill appears instead.
// On desktop the list scrolls by itself. On phones and tablets it does not (the page's <main> scrolls): there
// the page is only moved after the learner has been at the end of the chat (sent something, or scrolled there),
// so opening the page never jumps past its heading.

import { useCallback, useEffect, useRef, useState } from 'react';

const SLACK = 80;

/** Bottom edge of what is visible: the viewport clipped by every scrolling ancestor. */
function visibleBottom(el: HTMLElement): number {
  let bottom = window.innerHeight;
  for (let p = el.parentElement; p; p = p.parentElement) {
    const oy = getComputedStyle(p).overflowY;
    if (oy === 'auto' || oy === 'scroll' || oy === 'hidden') bottom = Math.min(bottom, p.getBoundingClientRect().bottom);
  }
  return bottom;
}

const scrollsItself = (el: HTMLElement) => {
  const oy = getComputedStyle(el).overflowY;
  return (oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight + 1;
};

export function useStickToBottom() {
  const listRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  /** the learner has not scrolled away from the end */
  const stick = useRef(true);
  /** page mode only: the learner has been at the end of the chat */
  const engaged = useRef(false);
  const [hasNew, setHasNew] = useState(false);

  const atEnd = useCallback(() => {
    const list = listRef.current;
    const end = endRef.current;
    if (!list || !end) return true;
    if (scrollsItself(list)) return list.scrollHeight - list.scrollTop - list.clientHeight < SLACK;
    return end.getBoundingClientRect().top <= visibleBottom(end) + SLACK;
  }, []);

  const jump = useCallback((smooth: boolean) => {
    const list = listRef.current;
    if (!list) return;
    if (scrollsItself(list)) list.scrollTo({ top: list.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    // only as far as needed: a short chat never pulls the page around
    else endRef.current?.scrollIntoView({ block: 'nearest', behavior: smooth ? 'smooth' : 'auto' });
  }, []);

  /** Back to the end and follow again (sending a message, the pill). */
  const scrollToEnd = useCallback(
    (smooth = false) => {
      stick.current = true;
      engaged.current = true;
      setHasNew(false);
      jump(smooth);
    },
    [jump],
  );

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const onScroll = (e: Event) => {
      // a list that scrolls itself: only its own scrolling says where the learner reads
      if (scrollsItself(list) && e.target !== list) return;
      const end = atEnd();
      stick.current = end;
      if (end) {
        engaged.current = true;
        setHasNew(false);
      }
    };
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    // content changed: streamed text, a new card, a widget that rendered its notes
    const obs = new MutationObserver(() => {
      const follows = stick.current && (scrollsItself(list) || engaged.current);
      if (follows) jump(false);
      else if (engaged.current || !stick.current) setHasNew(true);
    });
    obs.observe(list, { childList: true, subtree: true, characterData: true });
    return () => {
      document.removeEventListener('scroll', onScroll, { capture: true });
      obs.disconnect();
    };
  }, [atEnd, jump]);

  return { listRef, endRef, hasNew, scrollToEnd };
}
