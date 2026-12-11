// The teacher chat as a harness: threads, streamed answers with thoughts, tool cards and widgets, stop, queue,
// reattach after a reload, slash commands, autoscroll, phone drawer.
//
// Part 1 drives the UI against a scripted stand-in of the chat endpoints (teacherMock.ts) – deterministic
// holds, queues and reloads, independent of the server's engine.
// Part 2 runs the same flows against the server's own engine with the stub teacher (TEACHER_STUB=1). It needs
// the harness endpoints on the server and skips itself while they are missing.
// Part 3 covers a server without threads (older endpoints): the same UI over the legacy adapter.

import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { openNotebook, sleep, startServer, waitAttr, type Notebook, type ServerHandle } from './harness';
import { defaultScript, TeacherMock, type Step } from './teacherMock';

let server: ServerHandle;
let nb: Notebook;
let engine = false;

beforeAll(async () => {
  server = await startServer({ TEACHER_STUB: '1' });
  nb = await openNotebook(server.url, { sub: `e2e-chat-${randomUUID()}`, name: 'Chat Tester' }, { midi: false, viewport: { width: 1280, height: 800 } });
  nb.page.on('pageerror', (e) => server.logs.push(`PAGEERROR ${e.message}\n`));
  // the first visit creates the account
  expect((await nb.page.request.get(`${server.url}/api/state`)).ok()).toBe(true);
  engine = (await nb.page.request.get(`${server.url}/api/teacher/threads`)).ok();
});

afterAll(async () => {
  await nb?.close();
  await server?.stop();
  expect(server?.logs.filter((l) => l.startsWith('PAGEERROR')) ?? []).toEqual([]);
});

const msgs = (page: Page) => page.locator('[data-testid="messages"] .msg:not(.pending)');
const assistant = (page: Page) => page.locator('[data-testid="messages"] .msg.assistant:not(.pending)');
const idle = (page: Page) => waitAttr(page, 'teacher', 'data-busy', (v) => v === 'false');

async function openChat(page: Page, mode: 'threads' | 'legacy' = 'threads') {
  await page.goto(`${server.url}/lehrer`);
  await waitAttr(page, 'teacher', 'data-mode', (v) => v === mode);
  await waitAttr(page, 'teacher', 'data-enabled', (v) => v === 'true');
  await waitAttr(page, 'messages', 'data-loading', (v) => v === 'false');
}

async function typeAndSend(page: Page, text: string) {
  const input = page.getByTestId('chat-input');
  await input.fill(text);
  await input.press('Enter');
}

/** The default answer, held after its tool card until the test releases it. */
const heldScript = (kind: Parameters<typeof defaultScript>[0], text: string, ctx?: Parameters<typeof defaultScript>[2]): Step[] => {
  const s = defaultScript(kind, text, ctx);
  return [...s.slice(0, 7), { type: 'hold' }, ...s.slice(7)];
};


/** Make a PNG in the page and paste it into the message box like a screenshot (Ctrl+V). */
async function pastePng(page: Page, width: number, height: number, name = 'Bildschirmfoto.png') {
  await page.getByTestId('chat-input').evaluate(
    async (el, { width, height, name }) => {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      const g = c.getContext('2d')!;
      g.fillStyle = '#2b6';
      g.fillRect(0, 0, width, height);
      g.fillStyle = '#fff';
      g.fillRect(width / 4, height / 4, width / 2, height / 2);
      const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/png'));
      const dt = new DataTransfer();
      dt.items.add(new File([blob], name, { type: 'image/png' }));
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    },
    { width, height, name },
  );
}

/** Drop files onto the chat card (made in the page: PNGs of the given sizes, plus text files). */
async function dropFiles(page: Page, files: ({ png: [number, number] } | { text: string })[]) {
  await page.locator('section.chat').evaluate(async (el, files) => {
    const dt = new DataTransfer();
    let i = 0;
    for (const f of files) {
      i++;
      if ('text' in f) {
        dt.items.add(new File([f.text], `notiz${i}.txt`, { type: 'text/plain' }));
        continue;
      }
      const c = document.createElement('canvas');
      [c.width, c.height] = f.png;
      c.getContext('2d')!.fillRect(0, 0, 10, 10);
      const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/png'));
      dt.items.add(new File([blob], `foto${i}.png`, { type: 'image/png' }));
    }
    for (const type of ['dragenter', 'dragover', 'drop']) el.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, files);
}

describe('teacher chat UI (scripted endpoints)', () => {
  let mock: TeacherMock;
  const fresh = async (setup?: (m: TeacherMock) => void) => {
    await nb.context.unrouteAll({ behavior: 'ignoreErrors' });
    mock = new TeacherMock();
    setup?.(mock);
    await mock.install(nb.context);
    await openChat(nb.page);
  };

  it('sends with Enter and shows thoughts, a tool card, the streamed text and a widget', async () => {
    await fresh((m) => m.seedThread('Bisheriger Verlauf', [{ role: 'user', text: 'Hallo' }, { role: 'assistant', text: 'Hallo! Wie kann ich helfen?' }]));
    const page = nb.page;
    // the earlier chat is open, with its messages
    expect(await page.getByTestId('thread-title').textContent()).toBe('Bisheriger Verlauf');
    expect(await msgs(page).count()).toBe(2);
    mock.script = heldScript;
    await typeAndSend(page, 'Wie lege ich die Hand in die C-Lage?');
    await page.locator('[data-testid="messages"] .msg.user', { hasText: 'Wie lege ich die Hand in die C-Lage?' }).waitFor();
    expect(await page.getByTestId('chat-input').inputValue()).toBe('');
    // while held: the tool card has finished, the answer is being written
    const pending = page.getByTestId('teacher-pending');
    await pending.locator('[data-testid="tool-card"][data-status="ok"]').waitFor();
    expect(await pending.getByTestId('tool-card').innerText()).toMatch(/Schaut sich deine letzten Versuche an[\s\S]*12 Versuche gefunden/);
    expect(await page.getByTestId('teacher').getAttribute('data-busy')).toBe('true');
    expect(await page.getByTestId('chat-stop').isVisible()).toBe(true);
    expect(await page.locator('[data-testid="messages"]').getAttribute('aria-busy')).toBe('true');
    mock.release();
    await idle(page);
    const answer = assistant(page).last();
    expect(await answer.innerText()).toContain('Leg den Daumen der rechten Hand auf das c¹');
    expect(await answer.locator('strong').first().textContent()).toBe('Daumen');
    // thoughts are there but closed; the tool card opens to show what was looked up
    const thinking = answer.getByTestId('thinking');
    expect(await thinking.getAttribute('open')).toBeNull();
    expect(await thinking.locator('summary').textContent()).toBe('Gedanken');
    await answer.locator('[data-testid="tool-card"] summary').click();
    expect(await answer.locator('.tool-input').innerText()).toContain('limit: 10');
    // the widget
    const widget = answer.locator('[data-testid="chat-widget"][data-type="keyboard"]');
    expect(await widget.isVisible()).toBe(true);
    expect(await widget.innerText()).toContain('Rechte Hand in der C-Lage');
    expect(await page.getByTestId('chat-stop').count()).toBe(0);
    expect(mock.requests.filter((r) => r.method === 'POST' && r.path.endsWith('/messages')).map((r) => r.body)).toEqual([{ kind: 'chat', message: 'Wie lege ich die Hand in die C-Lage?' }]);
  });

  it('Shift+Enter makes a new line instead of sending', async () => {
    await fresh();
    const input = nb.page.getByTestId('chat-input');
    await input.fill('Zeile eins');
    await input.press('Shift+Enter');
    await input.pressSequentially('Zeile zwei');
    expect(await input.inputValue()).toBe('Zeile eins\nZeile zwei');
    expect(mock.requests.filter((r) => r.method === 'POST')).toEqual([]);
    await input.fill('');
  });

  it('slash commands: popup with keyboard navigation, Escape closes, Enter runs', async () => {
    await fresh();
    const page = nb.page;
    const input = page.getByTestId('chat-input');
    await input.fill('/');
    const popup = page.getByTestId('command-popup');
    await popup.waitFor();
    expect(await popup.locator('[role="option"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-command')))).toEqual(['review', 'weekly', 'new', 'notes', 'stop', 'model']);
    expect(await popup.innerText()).toContain('Wochenrückblick');
    expect(await input.getAttribute('aria-expanded')).toBe('true');
    const selected = () => popup.locator('[aria-selected="true"]').getAttribute('data-command');
    expect(await selected()).toBe('review');
    await input.press('ArrowDown');
    expect(await selected()).toBe('weekly');
    await input.press('ArrowUp');
    await input.press('ArrowUp');
    expect(await selected()).toBe('model');
    await input.press('ArrowUp');
    expect(await selected()).toBe('stop');
    expect(await input.getAttribute('aria-activedescendant')).toMatch(/-stop$/);
    await input.press('Escape');
    expect(await popup.count()).toBe(0);
    // filtering, then Enter runs the weekly review
    await input.fill('/we');
    expect(await popup.locator('[role="option"]').count()).toBe(1);
    await input.press('Enter');
    await page.locator('[data-testid="messages"] .msg.user[data-kind="weekly"]').waitFor();
    await idle(page);
    expect(mock.requests.find((r) => r.method === 'POST' && r.path.endsWith('/messages'))?.body).toEqual({ kind: 'weekly' });
    // /notes jumps to the teacher's notes
    await input.fill('/notes');
    await input.press('Enter');
    await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe('notes');
    // a typed full command with Enter, too
    await input.fill('/review');
    await input.press('Enter');
    await page.locator('[data-testid="messages"] .msg.user[data-kind="evaluation"]').waitFor();
    await idle(page);
  });

  it('stop: the answer stops, what was written stays, the stop reaches the server', async () => {
    await fresh();
    const page = nb.page;
    mock.script = heldScript;
    await typeAndSend(page, 'Erzähl mir alles über Tonleitern');
    await page.locator('[data-testid="teacher-pending"] [data-testid="tool-card"][data-status="ok"]').waitFor();
    await page.getByTestId('chat-stop').click();
    await page.getByTestId('teacher-stopped').waitFor();
    await idle(page);
    expect(mock.requests.some((r) => r.method === 'POST' && /\/runs\/[^/]+\/stop$/.test(r.path))).toBe(true);
    expect(await assistant(page).last().innerText()).toContain('Zu „Erzähl mir alles über Tonleitern“');
    // the rest of the answer never came
    expect(await assistant(page).last().getByTestId('chat-widget').count()).toBe(0);
  });

  it('/stop stops too', async () => {
    await fresh();
    const page = nb.page;
    mock.script = heldScript;
    await typeAndSend(page, 'Noch eine lange Antwort');
    await page.locator('[data-testid="teacher-pending"] [data-testid="tool-card"]').waitFor();
    await typeAndSend(page, '/stop');
    await page.getByTestId('teacher-stopped').waitFor();
    await idle(page);
  });

  it('typing while the teacher writes queues the message; both are answered in order', async () => {
    await fresh();
    const page = nb.page;
    mock.script = (kind, text) => (text === 'Erste Frage' ? heldScript(kind, text) : defaultScript(kind, text));
    await typeAndSend(page, 'Erste Frage');
    await page.locator('[data-testid="teacher-pending"] [data-testid="tool-card"]').waitFor();
    // the box stays usable while the teacher writes
    expect(await page.getByTestId('chat-input').isEnabled()).toBe(true);
    await typeAndSend(page, 'Zweite Frage');
    const queued = page.locator('[data-testid="messages"] .msg.user[data-queued="true"]');
    await queued.waitFor();
    expect(await queued.innerText()).toContain('wartet …');
    await page.getByTestId('queue-hint').waitFor();
    mock.release();
    await expect.poll(() => assistant(page).count(), { timeout: 15_000 }).toBe(2);
    await idle(page);
    const order = await msgs(page).evaluateAll((els) => els.map((e) => `${e.getAttribute('data-role')}:${(e.textContent ?? '').slice(0, 30)}`));
    expect(order.map((o) => o.split(':')[0])).toEqual(['user', 'assistant', 'user', 'assistant']);
    expect(order[0]).toContain('Erste Frage');
    expect(order[2]).toContain('Zweite Frage');
    expect(await queued.count()).toBe(0);
  });

  it('a waiting message can be taken back', async () => {
    await fresh();
    const page = nb.page;
    mock.script = (kind, text) => (text === 'Lang' ? heldScript(kind, text) : defaultScript(kind, text));
    await typeAndSend(page, 'Lang');
    await page.locator('[data-testid="teacher-pending"] [data-testid="tool-card"]').waitFor();
    await typeAndSend(page, 'Doch nicht');
    await page.getByTestId('queued-cancel').click();
    await expect.poll(() => page.locator('[data-queued="true"]').count()).toBe(0);
    expect(mock.runOf('Doch nicht')?.status).toBe('stopped');
    mock.release();
    await idle(page);
    expect(await assistant(page).count()).toBe(1);
  });

  it('a reload mid-answer picks the running answer up again', async () => {
    await fresh();
    const page = nb.page;
    mock.script = heldScript;
    await typeAndSend(page, 'Was übe ich heute?');
    await page.locator('[data-testid="teacher-pending"] [data-testid="tool-card"][data-status="ok"]').waitFor();
    // the run belongs to the thread now (as the server reports it after a reload)
    const thread = mock.threads[0]!;
    expect(thread.activeRunId).not.toBeNull();
    await page.reload();
    await waitAttr(page, 'teacher', 'data-mode', (v) => v === 'threads');
    const pending = page.getByTestId('teacher-pending');
    await pending.locator('[data-testid="tool-card"][data-status="ok"]').waitFor();
    expect(await pending.innerText()).toContain('Zu „Was übe ich heute?“');
    expect(await page.getByTestId('chat-stop').isVisible()).toBe(true);
    // the replay started at the beginning; nothing shows twice
    expect(await page.locator('[data-testid="messages"] .msg.user').count()).toBe(1);
    mock.release();
    await idle(page);
    expect(await assistant(page).count()).toBe(1);
    expect(await assistant(page).last().innerText()).toContain('Leg den Daumen');
    const after = mock.requests.filter((r) => r.path.includes('/events')).map((r) => r.path);
    expect(after.length).toBeGreaterThan(1);
  });

  it('a failed answer can be tried again', async () => {
    await fresh();
    const page = nb.page;
    mock.script = () => [{ type: 'run_done', status: 'error', message: null, error: { code: 'teacher_unavailable', message: 'Der Lehrer ist gerade nicht erreichbar.' } }];
    await typeAndSend(page, 'Hallo?');
    const error = page.getByTestId('teacher-error');
    await error.waitFor();
    expect(await error.innerText()).toContain('nicht erreichbar');
    mock.script = defaultScript;
    await page.getByTestId('teacher-retry').click();
    await expect.poll(() => assistant(page).count()).toBe(1);
    await idle(page);
    expect(await error.count()).toBe(0);
    expect(mock.requests.filter((r) => r.method === 'POST' && r.path.endsWith('/messages')).map((r) => r.body)).toEqual([
      { kind: 'chat', message: 'Hallo?' },
      { kind: 'chat', message: 'Hallo?' },
    ]);
  });

  it('threads: new chat, title from the first message, switch, rename, archive and restore', async () => {
    await fresh((m) => {
      m.seedThread('Bisheriger Verlauf', [{ role: 'user', text: 'Alte Frage' }, { role: 'assistant', text: 'Alte Antwort' }]);
    });
    const page = nb.page;
    const items = page.locator('[data-testid="thread-item"][data-archived="false"]');
    expect(await items.count()).toBe(1);
    await page.getByTestId('thread-new').click();
    expect(await page.getByTestId('thread-title').textContent()).toBe('Neues Gespräch');
    expect(await msgs(page).count()).toBe(0);
    // the focus is in the message box, ready to type
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe('chat-input');
    await typeAndSend(page, 'Wie halte ich das Handgelenk?');
    await idle(page);
    await expect.poll(() => items.count()).toBe(2);
    expect(await page.locator('[data-testid="thread-item"][aria-current="true"]').innerText()).toContain('Wie halte ich das Handgelenk?');
    // switch back and forth
    await items.filter({ hasText: 'Bisheriger Verlauf' }).click();
    await page.locator('[data-testid="messages"] .msg', { hasText: 'Alte Antwort' }).waitFor();
    expect(await msgs(page).count()).toBe(2);
    await items.filter({ hasText: 'Handgelenk' }).click();
    await page.locator('[data-testid="messages"] .msg.user', { hasText: 'Wie halte ich das Handgelenk?' }).waitFor();
    // rename
    await page.getByTestId('thread-rename').click();
    await page.getByTestId('thread-title-input').fill('Handhaltung');
    await page.getByTestId('thread-title-input').press('Enter');
    await expect.poll(() => page.getByTestId('thread-title').textContent()).toBe('Handhaltung');
    expect(mock.requests.find((r) => r.method === 'PATCH')?.body).toEqual({ title: 'Handhaltung' });
    // archive: gone from the list, a fresh chat is open; the archive brings it back
    await page.getByTestId('thread-archive').click();
    await expect.poll(() => items.count()).toBe(1);
    expect(await page.getByTestId('thread-title').textContent()).toBe('Neues Gespräch');
    await page.getByTestId('thread-archive-toggle').click();
    await page.locator('[data-testid="thread-item"][data-archived="true"]', { hasText: 'Handhaltung' }).waitFor();
    await page.getByTestId('thread-restore').click();
    await expect.poll(() => items.count()).toBe(2);
    // /new starts a new chat too
    await items.filter({ hasText: 'Handhaltung' }).click();
    await page.locator('[data-testid="messages"] .msg.user').first().waitFor();
    await typeAndSend(page, '/new');
    await expect.poll(() => msgs(page).count()).toBe(0);
    expect(await page.getByTestId('thread-title').textContent()).toBe('Neues Gespräch');
  });

  it('the open chat is remembered across a reload', async () => {
    await fresh((m) => {
      m.seedThread('Neuer', [{ role: 'user', text: 'A' }]);
      m.seedThread('Älterer', [{ role: 'user', text: 'B' }]);
    });
    const page = nb.page;
    await page.locator('[data-testid="thread-item"]', { hasText: 'Älterer' }).click();
    await page.locator('[data-testid="messages"] .msg.user', { hasText: 'B' }).waitFor();
    await page.reload();
    await waitAttr(page, 'messages', 'data-loading', (v) => v === 'false');
    await page.locator('[data-testid="messages"] .msg.user', { hasText: 'B' }).waitFor();
    expect(await page.getByTestId('thread-title').textContent()).toBe('Älterer');
  });

  it('autoscroll follows the answer, stops when the learner scrolls up and offers a jump back', async () => {
    const long = Array.from({ length: 16 }, (_, i) => [{ role: 'user' as const, text: `Frage ${i}` }, { role: 'assistant' as const, text: `Antwort ${i}\n\nmit einem zweiten Absatz` }]).flat();
    await fresh((m) => m.seedThread('Lang', long));
    const page = nb.page;
    const list = page.getByTestId('messages');
    const distance = () => list.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);
    // opening the chat shows its end
    await expect.poll(distance).toBeLessThan(5);
    mock.script = (kind, text) => [...defaultScript(kind, text).slice(0, 6), { type: 'hold' }, ...defaultScript(kind, text).slice(6)];
    await typeAndSend(page, 'Noch was');
    await page.locator('[data-testid="teacher-pending"] [data-testid="tool-card"]').waitFor();
    await expect.poll(distance).toBeLessThan(5);
    // the learner scrolls up to read; the answer goes on without moving the list
    await list.evaluate((el) => el.scrollTo({ top: 0 }));
    await sleep(100);
    mock.release();
    await page.getByTestId('new-messages').waitFor();
    await idle(page);
    expect(await list.evaluate((el) => el.scrollTop)).toBe(0);
    await page.getByTestId('new-messages').click();
    await expect.poll(distance).toBeLessThan(5);
    expect(await page.getByTestId('new-messages').count()).toBe(0);
  });

  it('images: a pasted screenshot is scaled, uploaded with progress, sent without text and opens large', async () => {
    await fresh();
    const page = nb.page;
    await pastePng(page, 3000, 1200);
    const item = page.getByTestId('attach-item');
    await waitAttr(page, 'attach-item', 'data-status', (v) => v === 'done');
    expect(await item.count()).toBe(1);
    // scaled to 2000 px on the long edge, still PNG (a screenshot under 5 MB), name kept
    const upload = mock.requests.find((r) => r.path === '/teacher/attachments')!.body as { mime: string; width: number; height: number; name: string };
    expect(upload).toMatchObject({ mime: 'image/png', width: 2000, height: 800, name: 'Bildschirmfoto.png' });
    // an image alone is a message: Enter with an empty box sends it
    expect(await page.getByTestId('chat-send').isEnabled()).toBe(true);
    await page.getByTestId('chat-input').press('Enter');
    const sent = page.locator('[data-testid="messages"] .msg.user [data-testid="msg-image"] img');
    await sent.waitFor();
    await expect.poll(() => sent.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(2000);
    expect(await page.getByTestId('attach-tray').count()).toBe(0);
    const post = mock.requests.find((r) => r.method === 'POST' && r.path.endsWith('/messages'))!.body as { kind: string; message?: string; attachmentIds: string[] };
    expect(post.kind).toBe('chat');
    expect(post.message).toBeUndefined();
    expect(post.attachmentIds).toHaveLength(1);
    await idle(page);
    expect(await assistant(page).last().innerText()).toContain('1 Bild angesehen');
    // the lightbox: opens on click, Escape closes it, the focus goes back to the thumbnail
    await page.getByTestId('msg-image').click();
    const box = page.getByTestId('lightbox');
    await box.waitFor();
    expect(await box.evaluate((d: HTMLDialogElement) => d.open)).toBe(true);
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe('lightbox-close');
    await page.keyboard.press('Escape');
    await box.waitFor({ state: 'detached' });
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe('msg-image');
    // a reload shows the stored images again
    await page.reload();
    await waitAttr(page, 'messages', 'data-loading', (v) => v === 'false');
    await page.locator('[data-testid="msg-image"] img').waitFor();
  });

  it('images: drop onto the chat, only images, at most four, remove with ✕, send with text', async () => {
    await fresh();
    const page = nb.page;
    await dropFiles(page, [{ png: [400, 300] }, { text: 'kein Bild' }, { png: [300, 400] }]);
    await expect.poll(() => page.locator('[data-testid="attach-item"][data-status="done"]').count()).toBe(2);
    expect(await page.getByTestId('attach-note').innerText()).toContain('Nur Bilder');
    await page.getByTestId('attach-remove').first().click();
    expect(await page.getByTestId('attach-item').count()).toBe(1);
    await dropFiles(page, [{ png: [50, 50] }, { png: [60, 60] }, { png: [70, 70] }, { png: [80, 80] }]);
    await expect.poll(() => page.locator('[data-testid="attach-item"][data-status="done"]').count()).toBe(4);
    expect(await page.getByTestId('attach-note').innerText()).toContain('Höchstens 4 Bilder');
    // the attach button is there for picking files (and the camera on phones)
    expect(await page.getByTestId('attach-input').getAttribute('accept')).toBe('image/*');
    await typeAndSend(page, 'Sind das die richtigen Tasten?');
    await page.locator('[data-testid="messages"] .msg.user', { hasText: 'Sind das die richtigen Tasten?' }).waitFor();
    expect(await page.locator('[data-testid="messages"] .msg.user [data-testid="msg-image"]').count()).toBe(4);
    await idle(page);
    expect(await assistant(page).last().innerText()).toContain('4 Bilder angesehen');
  });

  it('model: the picker shows the model and effort, a change applies to the next answer, /model opens it', async () => {
    await fresh((m) => m.seedThread('Bisheriger Verlauf', [{ role: 'user', text: 'Hallo' }]));
    const page = nb.page;
    const button = page.getByTestId('model-button');
    expect(await button.innerText()).toMatch(/Sonnet\s*· mittel/);
    await button.click();
    const panel = page.getByTestId('model-panel');
    await panel.waitFor();
    expect(await panel.innerText()).toContain('Am gründlichsten');
    // keyboard: the checked model has the focus, arrows move the choice
    expect(await page.evaluate(() => (document.activeElement as HTMLInputElement | null)?.value)).toBe('claude-sonnet-test');
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => mock.requests.filter((r) => r.method === 'PATCH').map((r) => r.body)).toEqual([{ model: 'claude-opus-test', effort: null }]);
    await panel.locator('[data-effort="high"]').click();
    await expect.poll(() => mock.requests.filter((r) => r.method === 'PATCH').length).toBe(2);
    expect(mock.requests.filter((r) => r.method === 'PATCH')[1]!.body).toEqual({ model: 'claude-opus-test', effort: 'high' });
    await page.keyboard.press('Escape');
    await panel.waitFor({ state: 'detached' });
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe('model-button');
    expect(await button.innerText()).toMatch(/Opus\s*· gründlich/);
    await typeAndSend(page, 'Was ist ein Akkord?');
    await idle(page);
    const tag = assistant(page).last().getByTestId('msg-model');
    expect(await tag.getAttribute('data-model')).toBe('claude-opus-test');
    expect(await tag.textContent()).toBe('Geschrieben von Opus');
    await typeAndSend(page, '/model');
    await panel.waitFor();
    await page.keyboard.press('Escape');
  });

  it('model: chosen in a new chat, it is set on the chat the first message creates', async () => {
    await fresh();
    const page = nb.page;
    await page.getByTestId('model-button').click();
    await page.locator('[data-testid="model-panel"] [data-model="claude-opus-test"]').click();
    await page.keyboard.press('Escape');
    expect(await page.getByTestId('model-button').innerText()).toContain('Opus');
    await typeAndSend(page, 'Hallo');
    await idle(page);
    expect(mock.requests.filter((r) => r.method === 'PATCH').map((r) => r.body)).toEqual([{ model: 'claude-opus-test', effort: null }]);
    expect(await assistant(page).last().getByTestId('msg-model').getAttribute('data-model')).toBe('claude-opus-test');
  });

  it('model: without a choice from the server there is no picker and no /model', async () => {
    await fresh((m) => (m.models = null));
    const page = nb.page;
    expect(await page.getByTestId('model-picker').count()).toBe(0);
    await page.getByTestId('chat-input').fill('/m');
    expect(await page.getByTestId('command-popup').count()).toBe(0);
    await page.getByTestId('chat-input').fill('');
  });

  it('phone: the chat list is a drawer, the page does not scroll sideways, sending works', async () => {
    const phone = await openNotebook(server.url, { sub: `e2e-chat-phone-${randomUUID()}`, name: 'Phone' }, { midi: false, viewport: { width: 390, height: 844 }, mobile: true });
    try {
      const page = phone.page;
      expect((await page.request.get(`${server.url}/api/state`)).ok()).toBe(true);
      const m = new TeacherMock();
      m.seedThread('Bisheriger Verlauf', [{ role: 'user', text: 'Hallo' }, { role: 'assistant', text: 'Hallo!' }]);
      m.seedThread('Takt 7–8');
      await m.install(phone.context);
      await openChat(page);
      const drawer = page.getByTestId('threads');
      expect(await drawer.isVisible()).toBe(false);
      await page.getByTestId('threads-toggle').click();
      await waitAttr(page, 'threads', 'data-open', (v) => v === 'true');
      await expect.poll(() => drawer.isVisible()).toBe(true);
      // slid in completely
      await expect.poll(async () => (await drawer.boundingBox())!.x).toBe(0);
      const box = await drawer.boundingBox();
      expect(box!.width).toBeLessThanOrEqual(390);
      // a thread item is a comfortable touch target
      const item = page.locator('[data-testid="thread-item"]', { hasText: 'Takt 7–8' });
      expect((await item.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await item.click();
      await waitAttr(page, 'threads', 'data-open', (v) => v === 'false');
      expect(await page.getByTestId('thread-title').textContent()).toBe('Takt 7–8');
      // Escape closes the drawer as well
      await page.getByTestId('threads-toggle').click();
      await waitAttr(page, 'threads', 'data-open', (v) => v === 'true');
      await page.keyboard.press('Escape');
      await waitAttr(page, 'threads', 'data-open', (v) => v === 'false');
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
      m.script = heldScript;
      await page.getByTestId('chat-input').fill('Wo ist das c?');
      await page.getByTestId('chat-send').click();
      await page.locator('[data-testid="teacher-pending"] [data-testid="tool-card"]').waitFor();
      // stop and send side by side with the text box, all inside the screen
      for (const id of ['chat-input', 'chat-stop', 'chat-send']) {
        const b = (await page.getByTestId(id).boundingBox())!;
        expect(b.x, id).toBeGreaterThanOrEqual(0);
        expect(b.x + b.width, id).toBeLessThanOrEqual(390);
        expect(b.height, id).toBeGreaterThanOrEqual(44);
      }
      m.release();
      await idle(page);
      await page.locator('[data-testid="messages"] [data-testid="chat-widget"]').waitFor();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
    } finally {
      await phone.close();
    }
  });

  it('English: the chat speaks the learner’s language', async () => {
    await fresh();
    const page = nb.page;
    await page.request.put(`${server.url}/api/settings`, { data: { language: 'en' } });
    try {
      await openChat(page);
      expect(await page.getByTestId('thread-new').textContent()).toBe('+ New chat');
      expect(await page.getByTestId('thread-title').textContent()).toBe('New chat');
      await page.getByTestId('chat-input').fill('/');
      const popup = page.getByTestId('command-popup');
      expect(await popup.innerText()).toContain('Weekly review');
      // the same command names as in German, only the descriptions are translated
      expect(await popup.locator('[role="option"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-command')))).toEqual(['review', 'weekly', 'new', 'notes', 'stop', 'model']);
      expect(await popup.locator('code').allTextContents()).toEqual(['/review', '/weekly', '/new', '/notes', '/stop', '/model']);
      await page.getByTestId('chat-input').fill('');
      mock.script = heldScript;
      await typeAndSend(page, 'Hi');
      await page.locator('[data-testid="teacher-pending"] [data-testid="tool-card"]').waitFor();
      expect(await page.getByTestId('chat-stop').innerText()).toContain('Stop');
      mock.release();
      await idle(page);
      expect(await assistant(page).last().getByTestId('thinking').locator('summary').textContent()).toBe('Thoughts');
    } finally {
      await page.request.put(`${server.url}/api/settings`, { data: { language: 'de' } });
    }
  });

  afterAll(async () => {
    await nb?.context.unrouteAll({ behavior: 'ignoreErrors' });
  });
});

// ---- Part 2: the server's engine with the stub teacher. NEEDS THE ENGINE (harness endpoints on the server).
describe('teacher chat on the server engine (TEACHER_STUB)', () => {
  const needEngine = (skip: () => void) => {
    if (!engine) skip();
  };

  it('[engine] send: tool card, thoughts and a widget from the stub teacher; the thread gets its title', async (ctx) => {
    needEngine(ctx.skip);
    const page = nb.page;
    await openChat(page);
    await page.getByTestId('thread-new').click();
    await typeAndSend(page, 'Wie lege ich die Hand in die C-Lage?');
    await page.locator('[data-testid="tool-card"]').first().waitFor({ timeout: 30_000 });
    await idle(page);
    const answer = assistant(page).last();
    expect(await answer.locator('[data-testid="tool-card"][data-status="ok"]').count()).toBeGreaterThan(0);
    expect(await answer.getByTestId('chat-widget').count()).toBeGreaterThan(0);
    expect(await answer.getByTestId('thinking').count()).toBeGreaterThan(0);
    expect(await page.locator('[data-testid="thread-item"][aria-current="true"]').innerText()).toContain('Wie lege ich');
  });

  it('[engine] a practice widget opens the practice page with its presets', async (ctx) => {
    needEngine(ctx.skip);
    const page = nb.page;
    const practice = page.locator('[data-testid="chat-widget"][data-type="practice"]').last();
    if (!(await practice.count())) ctx.skip();
    await practice.locator('a, button').first().click();
    await page.waitForURL(/\/ueben\//);
    expect(page.url()).toMatch(/\/ueben\//);
  });

  it('[engine] a pasted screenshot reaches the teacher: the stub answer names "1 Bild"', async (ctx) => {
    needEngine(ctx.skip);
    const page = nb.page;
    await nb.context.unrouteAll({ behavior: 'ignoreErrors' });
    await openChat(page);
    await page.getByTestId('thread-new').click();
    await pastePng(page, 1200, 800);
    await waitAttr(page, 'attach-item', 'data-status', (v) => v === 'done');
    await typeAndSend(page, 'Schau mal');
    await page.locator('[data-testid="messages"] .msg.user [data-testid="msg-image"] img').waitFor();
    await idle(page);
    expect(await assistant(page).last().innerText()).toContain('1 Bild');
    await expect.poll(() => page.locator('[data-testid="msg-image"] img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  });

  it('[engine] switching the model: the stub answer names the model id and carries its tag', async (ctx) => {
    needEngine(ctx.skip);
    const page = nb.page;
    await openChat(page);
    await page.getByTestId('thread-new').click();
    const picker = page.getByTestId('model-picker');
    if (!(await picker.count())) ctx.skip();
    await page.getByTestId('model-button').click();
    const other = page.locator('[data-testid="model-panel"] .model-option:not(.current)').first();
    const id = (await other.getAttribute('data-model'))!;
    await other.click();
    await page.keyboard.press('Escape');
    await typeAndSend(page, 'Welches Modell bist du?');
    await idle(page);
    const answer = assistant(page).last();
    expect(await answer.innerText()).toContain(id);
    expect(await answer.getByTestId('msg-model').getAttribute('data-model')).toBe(id);
  });

  it('[engine] reload mid-run reattaches; queue; stop', async (ctx) => {
    needEngine(ctx.skip);
    const page = nb.page;
    await openChat(page);
    await page.getByTestId('thread-new').click();
    await typeAndSend(page, 'Erste Frage');
    await typeAndSend(page, 'Zweite Frage');
    // the second one waits (unless the stub was quicker than the second Enter)
    await page.reload();
    await waitAttr(page, 'teacher', 'data-mode', (v) => v === 'threads');
    await expect.poll(() => assistant(page).count(), { timeout: 60_000 }).toBe(2);
    await idle(page);
    const roles = await msgs(page).evaluateAll((els) => els.map((e) => e.getAttribute('data-role')));
    expect(roles).toEqual(['user', 'assistant', 'user', 'assistant']);
    await typeAndSend(page, 'Dritte Frage');
    await page.getByTestId('chat-stop').click().catch(() => {});
    await idle(page);
  });
});

// ---- Part 3: a server without threads (older endpoints) – the same UI over the legacy adapter.
describe('teacher chat on a server without threads', () => {
  it('streams the stub teacher with tool cards and keeps the conversation', async (ctx) => {
    if (engine) ctx.skip();
    const page = nb.page;
    await nb.context.unrouteAll({ behavior: 'ignoreErrors' });
    await openChat(page, 'legacy');
    // one conversation: no chat list
    expect(await page.getByTestId('threads').count()).toBe(0);
    await page.getByTestId('chat-input').fill('/');
    expect(await page.locator('[data-testid="command-popup"] [role="option"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-command')))).toEqual(['review', 'weekly', 'notes', 'stop']);
    await page.getByTestId('chat-input').fill('');
    const before = await assistant(page).count();
    await typeAndSend(page, 'Wo fange ich heute an?');
    await expect.poll(() => assistant(page).count(), { timeout: 30_000 }).toBe(before + 1);
    await idle(page);
    // the tool card came from the old stream's tool event, finished when the text began
    await page.locator('[data-testid="tool-card"][data-tool="get_learner_profile"][data-status="ok"]').waitFor();
    expect(await page.locator('[data-testid="tool-card"][data-tool="get_learner_profile"]').first().innerText()).toContain('Liest dein Lernprofil');
    // after a reload the stored answer is plain text
    await page.reload();
    await waitAttr(page, 'teacher', 'data-mode', (v) => v === 'legacy');
    await expect.poll(() => assistant(page).count()).toBe(before + 1);
  });
});
