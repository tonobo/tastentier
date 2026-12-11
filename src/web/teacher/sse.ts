// Incremental parser for server-sent events read through fetch (EventSource cannot send the app headers).
// Follows the parts of the SSE format the server uses: `event:`, `data:` (several lines are joined with \n),
// `id:`, comments (`: keep-alive`) and \n, \r\n or \r line ends; an event ends with an empty line.

export interface SseMessage {
  event: string;
  data: string;
  id?: string;
}

export function createSseParser(onMessage: (m: SseMessage) => void) {
  let buf = '';
  let event = '';
  let data: string[] = [];
  let id: string | undefined;

  const dispatch = () => {
    if (data.length) onMessage({ event: event || 'message', data: data.join('\n'), ...(id !== undefined ? { id } : {}) });
    event = '';
    data = [];
    id = undefined;
  };

  const line = (l: string) => {
    if (l === '') return dispatch();
    if (l.startsWith(':')) return;
    const colon = l.indexOf(':');
    const field = colon < 0 ? l : l.slice(0, colon);
    let value = colon < 0 ? '' : l.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'event') event = value;
    else if (field === 'data') data.push(value);
    else if (field === 'id') id = value;
  };

  return {
    push(chunk: string) {
      buf += chunk;
      for (;;) {
        const m = /\r\n|\n|\r/.exec(buf);
        if (!m) break;
        // a \r at the very end may be the first half of \r\n: wait for the next chunk
        if (m[0] === '\r' && m.index === buf.length - 1) break;
        line(buf.slice(0, m.index));
        buf = buf.slice(m.index + m[0].length);
      }
    },
  };
}
