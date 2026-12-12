// The teacher chat as a harness, end to end against the server's engine with the stub teacher (TEACHER_STUB=1):
// threads, streamed answers with thoughts, tool cards and widgets, stop, queue, reattach after a reload, slash
// commands, autoscroll, images, model choice, the practice deep link, phone drawer.
//
// The stub: "langsam" in a message makes it slow (seconds) for stop/queue/reload; "C-Lage" → show_keyboard tool card
// + keyboard widget; "Takt 7–8 links" → score excerpt + practice button; it names the images it got
// ("Ich sehe 1 Bild (name.png).") and the model it was asked to be ("(Modell: <id>)"); "Video" → a WebSearch tool card
// and a video card (show_video, a made-up YouTube id – the tests only read the link, nothing goes to the internet).

import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import type { ChatModelsResponse, ChatThread } from '../../src/shared/teacherChat';
import { connect } from '../../src/server/db';
import { CONTEXT_BUDGET } from '../../src/shared/teacherChat';
import { openNotebook, startServer, waitAttr, type Notebook, type ServerHandle } from './harness';

let server: ServerHandle;
let nb: Notebook;
let models: ChatModelsResponse;

beforeAll(async () => {
  server = await startServer({ TEACHER_STUB: '1' });
  nb = await openNotebook(server.url, { sub: `e2e-chat-${randomUUID()}`, name: 'Chat Tester' }, { midi: false, viewport: { width: 1280, height: 800 } });
  nb.page.on('pageerror', (e) => server.logs.push(`PAGEERROR ${e.message}\n`));
  // the first visit creates the account
  expect((await nb.page.request.get(`${server.url}/api/state`)).ok()).toBe(true);
  models = await (await nb.page.request.get(`${server.url}/api/teacher/models`)).json();
});

afterAll(async () => {
  await nb?.close();
  await server?.stop();
  expect(server?.logs.filter((l) => l.startsWith('PAGEERROR')) ?? []).toEqual([]);
});

const msgs = (page: Page) => page.locator('[data-testid="messages"] .msg:not(.pending)');
const assistant = (page: Page) => page.locator('[data-testid="messages"] .msg.assistant:not(.pending)');
const pending = (page: Page) => page.getByTestId('teacher-pending');
const idle = (page: Page, timeout = 30_000) => waitAttr(page, 'teacher', 'data-busy', (v) => v === 'false', timeout);
const api = async (page: Page, path: string) => (await page.request.get(`${server.url}/api${path}`)).json();

async function openChat(page: Page) {
  await page.goto(`${server.url}/lehrer`);
  await waitAttr(page, 'teacher', 'data-mode', (v) => v === 'threads');
  await waitAttr(page, 'teacher', 'data-enabled', (v) => v === 'true');
  await waitAttr(page, 'messages', 'data-loading', (v) => v === 'false');
}

/** A fresh, empty chat (the thread is created with its first message). */
async function newChat(page: Page) {
  await openChat(page);
  await page.getByTestId('thread-new').click();
  await expect.poll(() => msgs(page).count()).toBe(0);
}

async function typeAndSend(page: Page, text: string) {
  const input = page.getByTestId('chat-input');
  await input.fill(text);
  await input.press('Enter');
}

const currentThread = async (page: Page): Promise<ChatThread> => {
  const id = await page.getByTestId('messages').getAttribute('data-thread');
  return (await api(page, `/teacher/threads/${id}`)).thread;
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

describe('teacher chat', () => {
  it('sends with Enter and shows thoughts, tool cards, the streamed text, a keyboard widget and the model', async () => {
    const page = nb.page;
    await newChat(page);
    // an empty chat offers example questions and says what the quick actions are for
    await page.getByTestId('suggestions').waitFor();
    expect(await page.locator('.quick-help').count()).toBe(1);
    await typeAndSend(page, 'Wie lege ich die Hand in die C-Lage?');
    await page.locator('[data-testid="messages"] .msg.user', { hasText: 'Wie lege ich die Hand in die C-Lage?' }).waitFor();
    expect(await page.getByTestId('chat-input').inputValue()).toBe('');
    await idle(page);
    const answer = assistant(page).last();
    // thoughts are there but closed
    const thinking = answer.getByTestId('thinking');
    expect(await thinking.getAttribute('open')).toBeNull();
    expect(await thinking.locator('summary').textContent()).toBe('Gedanken');
    // one card per tool call, all finished, with a human label; the widget tool among them
    const cards = answer.getByTestId('tool-card');
    expect(await cards.count()).toBeGreaterThanOrEqual(3);
    expect(await answer.locator('[data-testid="tool-card"][data-status="running"]').count()).toBe(0);
    const show = answer.locator('[data-testid="tool-card"][data-tool="show_keyboard"]');
    expect(await show.getAttribute('data-status')).toBe('ok');
    expect(await show.locator('.tool-label').textContent()).not.toBe('show_keyboard');
    // the card opens to show what was asked for
    await show.locator('summary').click();
    // in the learner's words, not the model's keys
    expect(await show.locator('.tool-input').innerText()).toContain('Töne:');
    expect(await show.locator('.tool-input').innerText()).not.toMatch(/notes|_/);
    // the widget, drawn
    const widget = answer.locator('[data-testid="chat-widget"][data-type="keyboard"]');
    expect(await widget.isVisible()).toBe(true);
    expect(await widget.innerText()).toContain('C-Lage');
    // the text names the model, the tag under the answer too
    expect(await answer.innerText()).toContain(`(Modell: ${models.default})`);
    expect(await answer.getByTestId('msg-model').getAttribute('data-model')).toBe(models.default);
    // the chat got its title from the first message
    await expect.poll(() => page.locator('[data-testid="thread-item"][aria-current="true"]').innerText()).toContain('C-Lage');
    expect(await page.getByTestId('chat-stop').count()).toBe(0);
    // once the chat runs, the room belongs to it: no example questions, no help line
    expect(await page.getByTestId('suggestions').count()).toBe(0);
    expect(await page.locator('.quick-help').count()).toBe(0);
    // icon, text and chevron of a card sit on one line; a long outcome wraps inside the text
    const head = show.locator('summary');
    const [icon, text] = [(await head.locator('.tool-icon').boundingBox())!, (await head.locator('.tool-text').boundingBox())!];
    expect(icon.x + icon.width).toBeLessThanOrEqual(text.x);
    expect(Math.abs(icon.y - text.y)).toBeLessThan(8);
    // the messages scroll inside the card, and the message box stays in the window with the page at the top
    await page.evaluate(() => window.scrollTo(0, 0));
    const box = (await page.getByTestId('chat-input').boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(800);
  });

  it('Shift+Enter makes a new line instead of sending', async () => {
    const page = nb.page;
    await newChat(page);
    let posts = 0;
    const count = (r: { method: () => string; url: () => string }) => r.method() === 'POST' && r.url().includes('/api/teacher/') && (posts += 1);
    page.on('request', count);
    const input = page.getByTestId('chat-input');
    await input.fill('Zeile eins');
    await input.press('Shift+Enter');
    await input.pressSequentially('Zeile zwei');
    expect(await input.inputValue()).toBe('Zeile eins\nZeile zwei');
    page.off('request', count);
    expect(posts).toBe(0);
    await input.fill('');
  });

  it('slash commands: popup with keyboard navigation, Escape closes, Enter runs', async () => {
    const page = nb.page;
    await newChat(page);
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

  it('stop: the answer stops and what was written stays; /stop works too', async () => {
    const page = nb.page;
    await newChat(page);
    await typeAndSend(page, 'Erzähl mir langsam alles über Tonleitern');
    await pending(page).locator('[data-testid="tool-card"]').first().waitFor();
    expect(await page.getByTestId('teacher').getAttribute('data-busy')).toBe('true');
    expect(await page.locator('[data-testid="messages"]').getAttribute('aria-busy')).toBe('true');
    await page.getByTestId('chat-stop').click();
    await page.getByTestId('teacher-stopped').waitFor();
    await idle(page);
    const run = (await api(page, `/teacher/threads/${await page.getByTestId('messages').getAttribute('data-thread')}`)).runs;
    expect(run).toEqual([]);
    // what was written before the stop stays (thoughts and the first tool card)
    expect(await assistant(page).last().getByTestId('tool-card').count()).toBeGreaterThan(0);

    await typeAndSend(page, 'Noch einmal langsam bitte');
    await pending(page).locator('[data-testid="tool-card"]').first().waitFor();
    await typeAndSend(page, '/stop');
    await expect.poll(() => page.getByTestId('teacher-stopped').count()).toBe(2);
    await idle(page);
  });

  it('typing while the teacher writes queues the message; both are answered in order', async () => {
    const page = nb.page;
    await newChat(page);
    await typeAndSend(page, 'Erste Frage, langsam bitte');
    await pending(page).waitFor();
    expect(await page.getByTestId('chat-input').isEnabled()).toBe(true);
    await typeAndSend(page, 'Zweite Frage');
    const queued = page.locator('[data-testid="messages"] .msg.user[data-queued="true"]');
    await queued.waitFor();
    expect(await queued.innerText()).toContain('wartet …');
    await page.getByTestId('queue-hint').waitFor();
    await expect.poll(() => assistant(page).count(), { timeout: 60_000 }).toBe(2);
    await idle(page);
    const order = await msgs(page).evaluateAll((els) => els.map((e) => `${e.getAttribute('data-role')}:${(e.textContent ?? '').slice(0, 30)}`));
    expect(order.map((o) => o.split(':')[0])).toEqual(['user', 'assistant', 'user', 'assistant']);
    expect(order[0]).toContain('Erste Frage');
    expect(order[2]).toContain('Zweite Frage');
    expect(await queued.count()).toBe(0);
  });

  it('a waiting message can be taken back', async () => {
    const page = nb.page;
    await newChat(page);
    await typeAndSend(page, 'Lang und langsam');
    await pending(page).waitFor();
    await typeAndSend(page, 'Doch nicht');
    await page.getByTestId('queued-cancel').click();
    await expect.poll(() => page.locator('[data-queued="true"]').count()).toBe(0);
    await idle(page, 60_000);
    expect(await assistant(page).count()).toBe(1);
    expect(await page.getByTestId('teacher-stopped').count()).toBe(1);
    // the question typed first is the one answered (a fresh chat: the second must not overtake the first)
    expect(await msgs(page).evaluateAll((els) => els.map((e) => `${e.getAttribute('data-role')}:${(e.querySelector('p')?.textContent ?? '').slice(0, 20)}`)))
      .toEqual(['user:Lang und langsam', expect.stringMatching(/^assistant:/), 'user:Doch nicht']);
  });

  it('a reload mid-answer picks the running answer and the waiting one up again', async () => {
    const page = nb.page;
    await newChat(page);
    await typeAndSend(page, 'Was übe ich heute? Langsam bitte');
    await pending(page).locator('[data-testid="tool-card"]').first().waitFor();
    await typeAndSend(page, 'Und morgen?');
    await page.locator('[data-queued="true"]').waitFor();
    await page.reload();
    await waitAttr(page, 'messages', 'data-loading', (v) => v === 'false');
    // the answer being written is back (replayed from the start), the second question still waits
    await pending(page).waitFor();
    expect(await page.getByTestId('chat-stop').isVisible()).toBe(true);
    expect(await page.locator('[data-testid="messages"] .msg.user').count()).toBe(2);
    await expect.poll(() => assistant(page).count(), { timeout: 60_000 }).toBe(2);
    await idle(page);
    expect(await msgs(page).evaluateAll((els) => els.map((e) => e.getAttribute('data-role')))).toEqual(['user', 'assistant', 'user', 'assistant']);
    expect(await assistant(page).first().innerText()).toContain('Modell:');
  });

  it('a failed answer can be tried again', async () => {
    const page = nb.page;
    await newChat(page);
    // the run's stream reports an error (the stub itself does not fail)
    const events = /\/api\/teacher\/runs\/([^/]+)\/events/;
    await page.route(events, async (route) => {
      const runId = events.exec(route.request().url())![1]!;
      const ev = { seq: 1, runId, type: 'run_done', status: 'error', message: null, error: { code: 'teacher_unavailable', message: 'Der Lehrer ist gerade nicht erreichbar.' } };
      await route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: `event: run_done\nid: 1\ndata: ${JSON.stringify(ev)}\n\n` });
    });
    await typeAndSend(page, 'Hallo?');
    const error = page.getByTestId('teacher-error');
    await error.waitFor();
    expect(await error.innerText()).toContain('nicht erreichbar');
    await page.unroute(events);
    await page.getByTestId('teacher-retry').click();
    await expect.poll(() => error.count()).toBe(0);
    await idle(page);
    expect(await assistant(page).last().innerText()).toContain('Modell:');
  });

  it('threads: new chat, switch, rename, archive and restore, /new', async () => {
    const page = nb.page;
    await newChat(page);
    await typeAndSend(page, 'Wie halte ich das Handgelenk?');
    await idle(page);
    await newChat(page);
    expect(await page.getByTestId('thread-title').textContent()).toBe('Neues Gespräch');
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe('chat-input');
    await typeAndSend(page, 'Was ist ein Akkord?');
    await idle(page);
    const items = page.locator('[data-testid="thread-item"][data-archived="false"]');
    await expect.poll(() => page.locator('[data-testid="thread-item"][aria-current="true"]').innerText()).toContain('Akkord');
    // switch back and forth
    await items.filter({ hasText: 'Handgelenk' }).first().click();
    await page.locator('[data-testid="messages"] .msg.user', { hasText: 'Wie halte ich das Handgelenk?' }).waitFor();
    expect(await msgs(page).count()).toBe(2);
    // rename
    await page.getByTestId('thread-rename').click();
    await page.getByTestId('thread-title-input').fill('Handhaltung');
    await page.getByTestId('thread-title-input').press('Enter');
    await expect.poll(() => page.getByTestId('thread-title').textContent()).toBe('Handhaltung');
    expect((await currentThread(page)).title).toBe('Handhaltung');
    // archive: gone from the list, a fresh chat is open; the archive brings it back
    const before = await items.count();
    await page.getByTestId('thread-archive').click();
    await expect.poll(() => items.count()).toBe(before - 1);
    expect(await page.getByTestId('thread-title').textContent()).toBe('Neues Gespräch');
    expect((await api(page, '/teacher/threads?archived=1')).threads.map((t: ChatThread) => t.title)).toContain('Handhaltung');
    await page.getByTestId('thread-archive-toggle').click();
    const archived = page.locator('[data-testid="thread-item"][data-archived="true"]', { hasText: 'Handhaltung' });
    await archived.waitFor();
    await archived.locator('xpath=..').getByTestId('thread-restore').click();
    await expect.poll(() => items.count()).toBe(before);
    expect((await api(page, '/teacher/threads?archived=1')).threads).toEqual([]);
    // /new starts a new chat too
    await items.first().click();
    await page.locator('[data-testid="messages"] .msg.user').first().waitFor();
    await typeAndSend(page, '/new');
    await expect.poll(() => msgs(page).count()).toBe(0);
    expect(await page.getByTestId('thread-title').textContent()).toBe('Neues Gespräch');
  });

  it('the open chat is remembered across a reload', async () => {
    const page = nb.page;
    await newChat(page);
    await typeAndSend(page, 'Merk dir diesen Chat');
    await idle(page);
    await page.reload();
    await waitAttr(page, 'messages', 'data-loading', (v) => v === 'false');
    await page.locator('[data-testid="messages"] .msg.user', { hasText: 'Merk dir diesen Chat' }).waitFor();
  });

  it('autoscroll follows the answer, stops when the learner scrolls up and offers a jump back', async () => {
    const page = nb.page;
    await newChat(page);
    for (let i = 0; i < 4; i++) {
      await typeAndSend(page, `Frage ${i}`);
      await expect.poll(() => assistant(page).count()).toBe(i + 1);
      await idle(page);
    }
    const list = page.getByTestId('messages');
    const distance = () => list.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);
    expect(await list.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    await expect.poll(distance).toBeLessThan(5);
    await typeAndSend(page, 'Noch was, langsam');
    await pending(page).waitFor();
    await expect.poll(distance).toBeLessThan(5);
    // the learner scrolls up to read; the answer goes on without moving the list
    await list.evaluate((el) => el.scrollTo({ top: 0 }));
    await page.getByTestId('new-messages').waitFor({ timeout: 20_000 });
    expect(await list.evaluate((el) => el.scrollTop)).toBe(0);
    await page.getByTestId('new-messages').click();
    await expect.poll(distance).toBeLessThan(5);
    expect(await page.getByTestId('new-messages').count()).toBe(0);
    await idle(page, 60_000);
  });

  it('images: a pasted screenshot is scaled, sent without text, named by the teacher and opens large', async () => {
    const page = nb.page;
    await newChat(page);
    await pastePng(page, 3000, 1200);
    await waitAttr(page, 'attach-item', 'data-status', (v) => v === 'done');
    expect(await page.getByTestId('attach-item').count()).toBe(1);
    expect(await page.getByTestId('chat-send').isEnabled()).toBe(true);
    // an image alone is a message: Enter with an empty box sends it
    await page.getByTestId('chat-input').press('Enter');
    const sent = page.locator('[data-testid="messages"] .msg.user [data-testid="msg-image"] img');
    await sent.waitFor();
    // scaled to 2000 px on the long edge before the upload
    await expect.poll(() => sent.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(2000);
    expect(await sent.evaluate((img: HTMLImageElement) => img.naturalHeight)).toBe(800);
    expect(await page.getByTestId('attach-tray').count()).toBe(0);
    await idle(page);
    expect(await assistant(page).last().innerText()).toContain('Ich sehe 1 Bild (Bildschirmfoto.png)');
    // the lightbox: opens on click, Escape closes it, the focus goes back to the thumbnail
    await page.getByTestId('msg-image').click();
    const box = page.getByTestId('lightbox');
    await box.waitFor();
    expect(await box.evaluate((d: HTMLDialogElement) => d.open)).toBe(true);
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe('lightbox-close');
    await page.keyboard.press('Escape');
    await box.waitFor({ state: 'detached' });
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe('msg-image');
    // a reload shows the stored image again
    await page.reload();
    await waitAttr(page, 'messages', 'data-loading', (v) => v === 'false');
    await expect.poll(() => page.locator('[data-testid="msg-image"] img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(2000);
  });

  it('images: drop onto the chat, only images, at most four, remove with ✕, send with text', async () => {
    const page = nb.page;
    await newChat(page);
    await dropFiles(page, [{ png: [400, 300] }, { text: 'kein Bild' }, { png: [300, 400] }]);
    await expect.poll(() => page.locator('[data-testid="attach-item"][data-status="done"]').count()).toBe(2);
    expect(await page.getByTestId('attach-note').innerText()).toContain('Nur Bilder');
    await page.getByTestId('attach-remove').first().click();
    expect(await page.getByTestId('attach-item').count()).toBe(1);
    await dropFiles(page, [{ png: [50, 50] }, { png: [60, 60] }, { png: [70, 70] }, { png: [80, 80] }]);
    await expect.poll(() => page.locator('[data-testid="attach-item"][data-status="done"]').count()).toBe(4);
    expect(await page.getByTestId('attach-note').innerText()).toContain('Höchstens 4 Bilder');
    expect(await page.getByTestId('attach-input').getAttribute('accept')).toBe('image/*');
    await typeAndSend(page, 'Sind das die richtigen Tasten?');
    await page.locator('[data-testid="messages"] .msg.user', { hasText: 'Sind das die richtigen Tasten?' }).waitFor();
    expect(await page.locator('[data-testid="messages"] .msg.user [data-testid="msg-image"]').count()).toBe(4);
    await idle(page);
    expect(await assistant(page).last().innerText()).toContain('Ich sehe 4 Bilder');
  });

  it('model: the picker shows model and effort; a change applies to the next answer; /model opens it', async () => {
    const page = nb.page;
    await newChat(page);
    await typeAndSend(page, 'Hallo');
    await idle(page);
    const other = models.models.find((m) => m.id !== models.default)!;
    const button = page.getByTestId('model-button');
    const label = (id: string) => models.models.find((m) => m.id === id)!.label;
    const effortButton = page.getByTestId('effort-button');
    // model and effort sit inside the message box as two small dropdowns
    expect(await button.innerText()).toContain(label(models.default));
    expect(await effortButton.innerText()).toContain('mittel');
    const box = (await page.locator('.composer-box').boundingBox())!;
    for (const b of [await button.boundingBox(), await effortButton.boundingBox(), await page.getByTestId('chat-send').boundingBox()]) {
      expect(b!.y).toBeGreaterThan(box.y);
      expect(b!.y + b!.height).toBeLessThanOrEqual(box.y + box.height);
    }
    await button.click();
    const panel = page.getByTestId('model-panel');
    await panel.waitFor();
    expect(await panel.innerText()).toContain(other.description.de);
    // the whole panel is in the window and clear of the top bar
    const topbar = (await page.locator('.topbar').boundingBox())!;
    await expect.poll(async () => (await panel.boundingBox())!.y).toBeGreaterThanOrEqual(topbar.y + topbar.height);
    const pb = (await panel.boundingBox())!;
    expect(pb.y + pb.height).toBeLessThanOrEqual(800);
    // keyboard: the checked model has the focus
    expect(await page.evaluate(() => (document.activeElement as HTMLInputElement | null)?.value)).toBe(models.default);
    await panel.locator(`[data-model="${other.id}"]`).click();
    await expect.poll(async () => (await currentThread(page)).model).toBe(other.id);
    await page.keyboard.press('Escape');
    await panel.waitFor({ state: 'detached' });
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe('model-button');
    await effortButton.click();
    const effortPanel = page.getByTestId('effort-panel');
    await effortPanel.locator('[data-effort="high"]').click();
    await expect.poll(async () => (await currentThread(page)).effort).toBe('high');
    await page.keyboard.press('Escape');
    await effortPanel.waitFor({ state: 'detached' });
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe('effort-button');
    expect(await button.innerText()).toContain(label(other.id));
    expect(await effortButton.innerText()).toContain('gründlich');
    await typeAndSend(page, 'Welches Modell bist du?');
    await expect.poll(() => assistant(page).count()).toBe(2);
    await idle(page);
    const answer = assistant(page).last();
    expect(await answer.innerText()).toContain(`(Modell: ${other.id})`);
    expect(await answer.getByTestId('msg-model').getAttribute('data-model')).toBe(other.id);
    expect(await answer.getByTestId('msg-model').textContent()).toBe(`Geschrieben von ${label(other.id)}`);
    // the earlier answer keeps its model
    expect(await assistant(page).first().getByTestId('msg-model').getAttribute('data-model')).toBe(models.default);
    await typeAndSend(page, '/model');
    await panel.waitFor();
    await page.keyboard.press('Escape');
  });

  it('model: chosen in a new chat, it is set on the chat the first message creates', async () => {
    const page = nb.page;
    await newChat(page);
    const other = models.models.find((m) => m.id !== models.default)!;
    await page.getByTestId('model-button').click();
    await page.locator(`[data-testid="model-panel"] [data-model="${other.id}"]`).click();
    await page.keyboard.press('Escape');
    await typeAndSend(page, 'Hallo neues Modell');
    await idle(page);
    expect((await currentThread(page)).model).toBe(other.id);
    expect(await assistant(page).last().innerText()).toContain(`(Modell: ${other.id})`);
  });

  it('model: without a choice from the server there is no picker and no /model', async () => {
    const page = nb.page;
    await page.route('**/api/teacher/models', (route) => route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"not_found"}' }));
    try {
      await openChat(page);
      expect(await page.getByTestId('model-picker').count()).toBe(0);
      await page.getByTestId('chat-input').fill('/m');
      expect(await page.getByTestId('command-popup').count()).toBe(0);
      await page.getByTestId('chat-input').fill('');
    } finally {
      await page.unroute('**/api/teacher/models');
    }
  });

  it('"Takt 7–8 links": score excerpt and a practice button that opens the practice page with its presets', async () => {
    const page = nb.page;
    await newChat(page);
    await typeAndSend(page, 'Takt 7–8 links fällt mir schwer');
    await idle(page);
    const answer = assistant(page).last();
    expect(await answer.locator('[data-testid="chat-widget"][data-type="score_excerpt"]').count()).toBe(1);
    expect(await answer.locator('[data-testid="tool-card"][data-tool="show_score_excerpt"]').getAttribute('data-status')).toBe('ok');
    const practice = answer.locator('[data-testid="chat-widget"][data-type="practice"]').last();
    await practice.getByTestId('widget-practice-open').click();
    await page.waitForURL(/\/ueben\/[^?]+\?/);
    const search = new URL(page.url()).searchParams;
    expect(Object.fromEntries(search)).toMatchObject({ mode: 'play', hands: 'L', bars: '7-8', tempo: '60', preset: 'teacher' });
    const preset = page.getByTestId('practice-preset');
    await preset.waitFor();
    expect(await preset.textContent()).toMatch(/^Vom Lehrer eingestellt: Takt 7–8 · linke Hand · Spielmodus · 60 %/);
  });

  it('a video question: the web search card names the query, the video card links to the video at its start', async () => {
    const page = nb.page;
    // nothing of YouTube is loaded during the test (preview image, player)
    const external: string[] = [];
    await page.route(/^https:\/\/(img\.youtube\.com|www\.youtube-nocookie\.com|www\.youtube\.com)\//, (route) => {
      external.push(route.request().url());
      return route.abort();
    });
    try {
      await newChat(page);
      await typeAndSend(page, 'Hast du ein Video zum Daumenuntersatz?');
      await idle(page);
      const answer = assistant(page).last();
      const search = answer.locator('[data-testid="tool-card"][data-tool="WebSearch"]');
      expect(await search.getAttribute('data-status')).toBe('ok');
      expect(await search.textContent()).toMatch(/Sucht im Web nach „Klavier Daumenuntersatz Tonleiter Video“.*1 Treffer/);
      expect(await answer.locator('[data-testid="tool-card"][data-tool="show_video"]').getAttribute('data-status')).toBe('ok');
      const card = answer.locator('[data-testid="chat-widget"][data-type="video"]').getByTestId('widget-video');
      expect(await card.getAttribute('data-provider')).toBe('youtube');
      const link = card.getByTestId('widget-video-open');
      expect(await link.textContent()).toBe('Daumenuntersatz in der C-Dur-Tonleiter');
      expect(await link.getAttribute('href')).toBe('https://www.youtube.com/watch?v=tastenTier1&t=83s');
      expect(await link.getAttribute('target')).toBe('_blank');
      expect(await link.getAttribute('rel')).toMatch(/noopener/);
      expect(await card.getByTestId('widget-video-thumb').getAttribute('href')).toBe('https://www.youtube.com/watch?v=tastenTier1&t=83s');
      expect(await card.locator('img').getAttribute('src')).toBe('https://img.youtube.com/vi/tastenTier1/hqdefault.jpg');
      expect(await card.textContent()).toContain('Tastentier · YouTube · ab 1:23');
      expect(await card.textContent()).toContain('Achte ab 1:23 auf den Daumen.');
      // no player until the learner asks for it; then the no-cookie one, at the start
      expect(await card.locator('iframe').count()).toBe(0);
      await card.getByTestId('widget-video-play').click();
      expect(await card.getByTestId('widget-video-frame').getAttribute('src')).toBe('https://www.youtube-nocookie.com/embed/tastenTier1?autoplay=1&rel=0&start=83');
      expect(external.every((u) => /^https:\/\/(img\.youtube\.com|www\.youtube-nocookie\.com)\//.test(u))).toBe(true);
    } finally {
      await page.unroute(/^https:\/\/(img\.youtube\.com|www\.youtube-nocookie\.com|www\.youtube\.com)\//);
    }
  });

  it('delete: the chat is gone for good, the other chats stay', async () => {
    const page = nb.page;
    await newChat(page);
    await typeAndSend(page, 'Dieser Chat bleibt');
    await idle(page);
    const keep = await currentThread(page);
    await newChat(page);
    await typeAndSend(page, 'Dieser Chat wird gelöscht');
    await idle(page);
    const gone = await currentThread(page);
    const others = (await api(page, '/teacher/threads')).threads.map((t: ChatThread) => t.id).filter((id: string) => id !== gone.id);
    expect(others).toContain(keep.id);
    // asked once more; "Abbrechen" keeps it
    await page.getByTestId('thread-delete').click();
    await page.getByTestId('thread-delete-confirm').waitFor();
    await page.getByTestId('thread-delete-confirm').getByRole('button', { name: 'Abbrechen' }).click();
    expect(await page.getByTestId('thread-delete-confirm').count()).toBe(0);
    await page.getByTestId('thread-delete').click();
    await page.getByTestId('thread-delete-yes').click();
    await expect.poll(() => page.locator(`[data-testid="thread-item"][data-id="${gone.id}"]`).count()).toBe(0);
    expect(await page.getByTestId('thread-title').textContent()).toBe('Neues Gespräch');
    expect((await page.request.get(`${server.url}/api/teacher/threads/${gone.id}`)).status()).toBe(404);
    const after = [...(await api(page, '/teacher/threads')).threads, ...(await api(page, '/teacher/threads?archived=1')).threads].map((t: ChatThread) => t.id);
    expect(after).not.toContain(gone.id);
    expect(after.sort()).toEqual([...others].sort());
    await page.locator(`[data-testid="thread-item"][data-id="${keep.id}"]`).click();
    await page.locator('[data-testid="messages"] .msg.user', { hasText: 'Dieser Chat bleibt' }).waitFor();
  });

  it('a long chat suggests a new one, which takes the gist of the old one along', async () => {
    const page = nb.page;
    await newChat(page);
    await typeAndSend(page, 'Ein langer Chat');
    await idle(page);
    const long = await currentThread(page);
    expect(await page.getByTestId('context-full').count()).toBe(0);
    const sql = connect(process.env.DATABASE_URL!, 1);
    try {
      await sql`
        INSERT INTO chat_messages (user_id, thread_id, role, kind, content)
        SELECT user_id, id, 'user', 'chat', 'Frage ' || g FROM chat_threads, generate_series(1, ${CONTEXT_BUDGET.userMessages}) g WHERE id = ${long.id}`;
    } finally {
      await sql.end({ timeout: 2 });
    }
    await page.reload();
    await waitAttr(page, 'messages', 'data-loading', (v) => v === 'false');
    await page.getByTestId('context-full').waitFor();
    await page.getByTestId('context-full-new').click();
    await expect.poll(() => msgs(page).count()).toBe(0);
    expect(await page.getByTestId('continuing-note').textContent()).toContain('Ein langer Chat');
    await typeAndSend(page, 'Weiter im neuen Chat');
    await idle(page);
    const next = await currentThread(page);
    expect(next.id).not.toBe(long.id);
    expect(next.continuedFrom).toBe(long.id);
    expect(await page.getByTestId('context-full').count()).toBe(0);
  });

  it('English: the chat speaks the learner’s language, the command names stay the same', async () => {
    const page = nb.page;
    await page.request.put(`${server.url}/api/settings`, { data: { language: 'en' } });
    try {
      await newChat(page);
      expect(await page.getByTestId('thread-new').textContent()).toBe('+ New chat');
      expect(await page.getByTestId('thread-title').textContent()).toBe('New chat');
      await page.getByTestId('chat-input').fill('/');
      const popup = page.getByTestId('command-popup');
      expect(await popup.innerText()).toContain('Weekly review');
      expect(await popup.locator('code').allTextContents()).toEqual(['/review', '/weekly', '/new', '/notes', '/stop', '/model']);
      await page.getByTestId('chat-input').fill('');
      await typeAndSend(page, 'Hi, slowly please');
      await pending(page).waitFor();
      expect(await page.getByTestId('chat-stop').getAttribute('aria-label')).toBe('Stop the answer');
      await idle(page, 60_000);
      expect(await assistant(page).last().getByTestId('thinking').locator('summary').textContent()).toBe('Thoughts');
    } finally {
      await page.request.put(`${server.url}/api/settings`, { data: { language: 'de' } });
    }
  });

  it('phone: the chat list is a drawer, the page does not scroll sideways, sending works', async () => {
    const phone = await openNotebook(server.url, { sub: `e2e-chat-phone-${randomUUID()}`, name: 'Phone' }, { midi: false, viewport: { width: 390, height: 844 }, mobile: true });
    try {
      const page = phone.page;
      expect((await page.request.get(`${server.url}/api/state`)).ok()).toBe(true);
      await openChat(page);
      await typeAndSend(page, 'Erster Chat');
      await idle(page);
      // the message box rests right above the tab bar and covers nothing but the chat behind it
      // (at the top of the page its own place is below the fold: there it sticks)
      await page.evaluate(() => document.querySelector('main')!.scrollTo(0, 0));
      const tabbar = (await page.locator('.tabbar').boundingBox())!;
      const gap = async () => tabbar.y - (await page.locator('.composer').evaluate((el) => el.getBoundingClientRect().bottom));
      await expect.poll(gap).toBeGreaterThanOrEqual(0);
      expect(await gap()).toBeLessThanOrEqual(10);
      await page.getByTestId('threads-toggle').click();
      await page.getByTestId('thread-new').click();
      await typeAndSend(page, 'Zweiter Chat mit einem sehr langen Titel, der nicht in die Liste passt');
      await idle(page);
      const drawer = page.getByTestId('threads');
      await waitAttr(page, 'threads', 'data-open', (v) => v === 'false');
      await expect.poll(() => drawer.isVisible()).toBe(false);
      await page.getByTestId('threads-toggle').click();
      await waitAttr(page, 'threads', 'data-open', (v) => v === 'true');
      await expect.poll(async () => (await drawer.boundingBox())!.x).toBe(0);
      expect((await drawer.boundingBox())!.width).toBeLessThanOrEqual(390);
      // a long title is cut with an ellipsis inside the drawer
      const long = (await page.locator('[data-testid="thread-item"]', { hasText: 'Zweiter Chat' }).boundingBox())!;
      const db = (await drawer.boundingBox())!;
      expect(long.x + long.width).toBeLessThanOrEqual(db.x + db.width);
      const item = page.locator('[data-testid="thread-item"]', { hasText: 'Erster Chat' });
      expect((await item.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await item.click();
      await waitAttr(page, 'threads', 'data-open', (v) => v === 'false');
      await page.locator('[data-testid="messages"] .msg.user', { hasText: 'Erster Chat' }).waitFor();
      // Escape closes the drawer as well
      await page.getByTestId('threads-toggle').click();
      await waitAttr(page, 'threads', 'data-open', (v) => v === 'true');
      await page.keyboard.press('Escape');
      await waitAttr(page, 'threads', 'data-open', (v) => v === 'false');
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
      await page.getByTestId('chat-input').fill('Wo ist das c? Langsam bitte');
      await page.getByTestId('chat-send').click();
      await pending(page).waitFor();
      // the round button stops while the box is empty and sends (queues) once there is text; all inside the screen
      const inside = async (ids: string[]) => {
        for (const id of ids) {
          const b = (await page.getByTestId(id).boundingBox())!;
          expect(b.x, id).toBeGreaterThanOrEqual(0);
          expect(b.x + b.width, id).toBeLessThanOrEqual(390);
          expect(b.height, id).toBeGreaterThanOrEqual(44);
        }
      };
      await inside(['chat-input', 'chat-stop', 'attach-button', 'model-button', 'effort-button']);
      expect(await page.getByTestId('chat-send').count()).toBe(0);
      await page.getByTestId('chat-input').fill('Und danach?');
      await inside(['chat-send']);
      expect(await page.getByTestId('chat-stop').count()).toBe(0);
      await page.getByTestId('chat-input').fill('');
      await idle(page, 60_000);
      await page.locator('[data-testid="messages"] [data-testid="chat-widget"]').first().waitFor();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
    } finally {
      await phone.close();
    }
  });
});
