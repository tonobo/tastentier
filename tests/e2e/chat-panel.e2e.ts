// The floating chat: the Tastentier in the corner of every page opens a panel with the same chat as /lehrer. It sends
// the page the learner is on (shown as a chip that can be removed), keeps a run going when it closes, and is a
// full-screen sheet on phones. Against the stub teacher (TEACHER_STUB=1), which names the page title it received.
//
// PANEL_SHOTS=<dir> also writes screenshots of the desktop panel and the phone sheet.

import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { openNotebook, startServer, waitAttr, type Notebook, type ServerHandle } from './harness';

let server: ServerHandle;
let nb: Notebook;
const SHOTS = process.env.PANEL_SHOTS;
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  // the panel fades in: wait until it stands
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(SHOTS, name) });
};

beforeAll(async () => {
  server = await startServer({ TEACHER_STUB: '1' });
  nb = await openNotebook(server.url, { sub: `e2e-panel-${randomUUID()}`, name: 'Panel Tester' }, { midi: false, viewport: { width: 1280, height: 860 } });
  nb.page.on('pageerror', (e) => server.logs.push(`PAGEERROR ${e.message}\n`));
  expect((await nb.page.request.get(`${server.url}/api/state`)).ok()).toBe(true);
});

afterAll(async () => {
  await nb?.close();
  await server?.stop();
  expect(server?.logs.filter((l) => l.startsWith('PAGEERROR')) ?? []).toEqual([]);
});

const panel = (page: Page) => page.getByTestId('chat-panel');
const answers = (page: Page) => panel(page).locator('[data-testid="messages"] .msg.assistant:not(.pending)');
const idle = (page: Page, timeout = 60_000) => waitAttr(page, 'chat-panel', 'data-busy', (v) => v === 'false', timeout);
const active = (page: Page) => page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? document.activeElement?.tagName ?? '');

async function openPanel(page: Page) {
  await page.getByTestId('chat-launcher').click();
  await panel(page).waitFor();
  await waitAttr(page, 'chat-panel', 'data-enabled', (v) => v === 'true');
  await waitAttr(page, 'messages', 'data-loading', (v) => v === 'false');
}

async function ask(page: Page, text: string) {
  const input = panel(page).getByTestId('chat-input');
  await input.fill(text);
  await input.press('Enter');
}

describe('floating chat panel', () => {
  it('opens from the practice page, says what it refers to and sends the page along', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/ueben/u1-c-finden?bars=3-4`);
    await page.getByTestId('practice').waitFor();
    // the mascot sits bottom right
    const launcher = page.getByTestId('chat-launcher');
    await launcher.waitFor();
    const lb = (await launcher.boundingBox())!;
    expect(lb.x + lb.width).toBeGreaterThan(1280 - 40);
    expect(lb.y + lb.height).toBeGreaterThan(860 - 40);
    expect(await launcher.getAttribute('aria-label')).toBe('Deinen Lehrer fragen');

    await openPanel(page);
    // anchored bottom right, about 640 × 780, the focus in the message box
    const pb = (await panel(page).boundingBox())!;
    expect(pb.width).toBeGreaterThan(600);
    expect(pb.width).toBeLessThanOrEqual(640);
    expect(pb.height).toBeGreaterThan(700);
    expect(pb.x + pb.width).toBeGreaterThan(1280 - 30);
    expect(await panel(page).getAttribute('role')).toBe('dialog');
    expect(await panel(page).getAttribute('aria-modal')).toBe('false');
    expect(await active(page)).toBe('chat-input');
    expect(await launcher.isVisible()).toBe(false);
    // header: name, the chat's title, icon buttons with names
    expect(await panel(page).locator('.panel-name').textContent()).toBe('Dein Lehrer');
    expect(await page.getByTestId('panel-thread-title').textContent()).toBe('Neues Gespräch');
    for (const [id, label] of [['panel-history', 'Verlauf'], ['panel-new', 'Neuer Chat'], ['panel-expand', 'Breiter'], ['panel-full', 'Als ganze Seite öffnen'], ['panel-close', 'Schließen']]) {
      expect(await page.getByTestId(id).getAttribute('aria-label'), id).toBe(label);
      expect(await page.getByTestId(id).getAttribute('title'), id).toBe(label);
    }
    // empty: the mascot and what it can do
    expect(await page.getByTestId('panel-empty').innerText()).toContain('Dein Lehrer kennt die Seite, auf der du bist');
    // the composer: one box, placeholder, model and effort inside, round send button
    expect(await panel(page).getByTestId('chat-input').getAttribute('placeholder')).toBe('Frag deinen Lehrer');
    expect(await panel(page).locator('.composer-box [data-testid="model-button"]').count()).toBe(1);
    expect(await panel(page).locator('.composer-box [data-testid="effort-button"]').count()).toBe(1);
    expect(await panel(page).locator('.composer-box [data-testid="chat-send"]').count()).toBe(1);
    // the chip names the piece and the bars
    const chip = page.getByTestId('context-chip');
    expect(await chip.locator('span').first().innerText()).toBe('Bezieht sich auf: Alle C finden · Takt 3–4');
    await shot(page, 'desktop-empty.png');

    await ask(page, 'Was mache ich hier falsch?');
    await expect.poll(() => answers(page).count(), { timeout: 30_000 }).toBe(1);
    await idle(page);
    expect(await answers(page).first().innerText()).toContain('Du bist gerade bei „Alle C finden“');
    await expect.poll(() => page.getByTestId('panel-thread-title').textContent()).toContain('Was mache ich');
    await shot(page, 'desktop-answer.png');

    // the chip can be removed: the next question goes without the page
    await page.getByTestId('context-chip-remove').click();
    expect(await chip.count()).toBe(0);
    expect(await active(page)).toBe('chat-input');
    await ask(page, 'Und ganz allgemein?');
    await expect.poll(() => answers(page).count(), { timeout: 30_000 }).toBe(2);
    await idle(page);
    expect(await answers(page).last().innerText()).not.toContain('Du bist gerade bei');
  });

  it('wider, Escape closes, the focus stays inside and goes back to the mascot', async () => {
    const page = nb.page;
    await page.getByTestId('panel-expand').click();
    await waitAttr(page, 'chat-panel', 'data-wide', (v) => v === 'true');
    await expect.poll(async () => (await panel(page).boundingBox())!.width).toBeGreaterThan(900);
    expect(await page.getByTestId('panel-expand').getAttribute('aria-pressed')).toBe('true');
    await page.getByTestId('panel-expand').click();
    await expect.poll(async () => (await panel(page).boundingBox())!.width).toBeLessThanOrEqual(640);
    // focus trap: Shift+Tab from the first control goes to the last one, Tab from there back to the first
    await page.getByTestId('panel-history').focus();
    await page.keyboard.press('Shift+Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('[data-testid="chat-panel"]'))).toBe(true);
    await page.keyboard.press('Tab');
    expect(await active(page)).toBe('panel-history');
    // Escape inside a dropdown closes the dropdown, not the panel
    await panel(page).getByTestId('effort-button').click();
    await page.getByTestId('effort-panel').waitFor();
    await page.keyboard.press('Escape');
    await page.getByTestId('effort-panel').waitFor({ state: 'detached' });
    expect(await panel(page).isVisible()).toBe(true);
    await page.keyboard.press('Escape');
    await panel(page).waitFor({ state: 'detached' });
    await expect.poll(() => active(page)).toBe('chat-launcher');
  });

  it('new chat and history: chats are listed and can be switched', async () => {
    const page = nb.page;
    await openPanel(page);
    // the open chat is still there
    expect(await answers(page).count()).toBe(2);
    await page.getByTestId('panel-new').click();
    await page.getByTestId('panel-empty').waitFor();
    expect(await page.getByTestId('panel-thread-title').textContent()).toBe('Neues Gespräch');
    await ask(page, 'Ein zweiter Chat');
    await expect.poll(() => answers(page).count(), { timeout: 30_000 }).toBe(1);
    await idle(page);
    await page.getByTestId('panel-history').click();
    const items = page.getByTestId('panel-thread');
    await expect.poll(() => items.count()).toBe(2);
    expect(await page.getByTestId('panel-history').getAttribute('aria-expanded')).toBe('true');
    expect(await items.first().getAttribute('aria-current')).toBe('true');
    await items.filter({ hasText: 'Was mache ich' }).click();
    await expect.poll(() => answers(page).count()).toBe(2);
    expect(await page.getByTestId('panel-history-list').count()).toBe(0);
    expect(await page.getByTestId('panel-thread-title').textContent()).toContain('Was mache ich');
  });

  it('closing keeps the run: the mascot thinks, then shows a dot; the answer is there on reopening and on /lehrer', async () => {
    const page = nb.page;
    await ask(page, 'Erklär mir das bitte langsam');
    await panel(page).getByTestId('teacher-pending').waitFor();
    await page.getByTestId('panel-close').click();
    await panel(page).waitFor({ state: 'detached' });
    const launcher = page.getByTestId('chat-launcher');
    expect(await launcher.getAttribute('data-state')).toBe('thinking');
    expect(await launcher.locator('.launcher-dots').count()).toBe(1);
    // the answer arrives while the panel is closed
    await waitAttr(page, 'chat-launcher', 'data-state', (v) => v === 'unseen', 60_000);
    expect(await launcher.locator('.launcher-dot').count()).toBe(1);
    expect(await launcher.getAttribute('aria-label')).toContain('Neue Antwort');
    await openPanel(page);
    expect(await answers(page).count()).toBe(3);
    expect(await answers(page).last().innerText()).toContain('Modell:');
    await page.getByTestId('panel-close').click();
    expect(await launcher.getAttribute('data-state')).toBe('idle');
    // the full page shows the same chat; there the page is the chat, no mascot button
    await openPanel(page);
    await page.getByTestId('panel-full').click();
    await page.waitForURL(/\/lehrer$/);
    await waitAttr(page, 'messages', 'data-loading', (v) => v === 'false');
    await page.locator('[data-testid="teacher"] .msg.user', { hasText: 'Erklär mir das bitte langsam' }).waitFor();
    expect(await page.getByTestId('chat-launcher').count()).toBe(0);
    expect(await page.getByTestId('chat-panel').count()).toBe(0);
  });

  it('on other pages: a lesson names itself; Today sends only where the learner is', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/lernpfad/u1-haltung`);
    await page.getByTestId('chat-launcher').click();
    await panel(page).waitFor();
    const chip = page.getByTestId('context-chip');
    await chip.waitFor();
    expect(await chip.getAttribute('data-page')).toBe('lesson');
    expect(await chip.locator('span').first().innerText()).toBe('Bezieht sich auf: Sitzen und die lockere Hand');
    await page.keyboard.press('Escape');
    await page.goto(`${server.url}/`);
    await page.getByTestId('chat-launcher').click();
    await panel(page).waitFor();
    expect(await page.getByTestId('context-chip').count()).toBe(0);
    await page.keyboard.press('Escape');
  });

  it('a message written elsewhere (another device) is there when the chat comes on screen again', async () => {
    const page = nb.page;
    // the app stays open on Today; the open chat gets a message through the API, as from a second device
    await page.getByTestId('chat-launcher').click();
    await panel(page).waitFor();
    await waitAttr(page, 'messages', 'data-loading', (v) => v === 'false');
    const threadId = (await panel(page).getByTestId('messages').getAttribute('data-thread'))!;
    expect(threadId).not.toBe('');
    const before = await answers(page).count();
    await page.keyboard.press('Escape');
    await panel(page).waitFor({ state: 'detached' });
    const r = await page.request.post(`${server.url}/api/teacher/threads/${threadId}/messages`, { data: { kind: 'chat', message: 'Vom Handy geschrieben' } });
    expect(r.ok()).toBe(true);
    await page.getByTestId('chat-launcher').click();
    await panel(page).waitFor();
    await panel(page).locator('.msg.user', { hasText: 'Vom Handy geschrieben' }).waitFor();
    // and its answer (the run is followed, or already stored)
    await expect.poll(() => answers(page).count(), { timeout: 30_000 }).toBe(before + 1);
    await idle(page);
    expect(await panel(page).locator('.msg.user', { hasText: 'Vom Handy geschrieben' }).count()).toBe(1);
    await page.keyboard.press('Escape');
  });

  it('the mascot never lies on the on-screen keyboard: phone (also during "Show me"), landscape, a narrow window', async () => {
    const phone = await openNotebook(server.url, { sub: `e2e-panel-keys-${randomUUID()}`, name: 'Keys' }, { midi: false, viewport: { width: 390, height: 844 }, mobile: true });
    try {
      const page = phone.page;
      expect((await page.request.get(`${server.url}/api/state`)).ok()).toBe(true);
      /** the mascot button and the keyboard block (hands line, keys) do not overlap; the button is on screen */
      const clear = async (what: string) => {
        await expect.poll(async () => page.evaluate(() => {
          const l = document.querySelector<HTMLElement>('[data-testid="chat-launcher"]')!;
          if (getComputedStyle(l).visibility === 'hidden' || getComputedStyle(l).display === 'none') return 'hidden';
          const a = l.getBoundingClientRect();
          if (a.top < 0 || a.right > innerWidth + 1) return 'off screen';
          for (const k of document.querySelectorAll('[data-testid="keyboard-wrap"]')) {
            const b = k.getBoundingClientRect();
            if (b.width && b.height && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) return 'on the keyboard';
          }
          return 'clear';
        }), { message: what, timeout: 5000 }).toBe('clear');
      };
      /** a tap in the middle of an element reaches it (nothing lies on top) */
      const reachable = (testId: string) => page.evaluate((id) => {
        const el = document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
        const b = el.getBoundingClientRect();
        const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
        return !!top && (top === el || el.contains(top));
      }, testId);

      await page.goto(`${server.url}/ueben/u1-c-finden`);
      await page.getByTestId('practice').waitFor();
      await page.getByTestId('hand-R').waitFor();
      await clear('phone, before a run');
      expect(await reachable('simulate')).toBe(true);
      // "Show me": the transport takes the line above the keys – every button of it stays free
      await page.getByTestId('simulate').click();
      await page.getByTestId('sim').waitFor();
      await clear('phone, during the simulation');
      for (const id of ['sim-prev', 'sim-play', 'sim-next', 'sim-close']) expect(await reachable(id), id).toBe(true);
      await page.getByTestId('sim-close').click();
      await waitAttr(page, 'practice', 'data-phase', (v) => v === 'idle');
      // a learn run: the mascot is a small dot, and still not on the keys
      await page.getByTestId('start').click();
      await waitAttr(page, 'practice', 'data-phase', (v) => v === 'running');
      await clear('phone, during a learn run');
      await page.getByTestId('stop').click();
      await waitAttr(page, 'practice', 'data-phase', (v) => v === 'idle');

      // landscape: the keys are docked at the bottom, the controls a rail on the right
      await page.setViewportSize({ width: 844, height: 390 });
      await waitAttr(page, 'hands-layer', 'data-mode', (v) => v === 'dots');
      await clear('landscape');

      // a narrow desktop window: the keyboard scrolls into the corner – the mascot sits on top of it, and goes back
      await page.setViewportSize({ width: 1000, height: 700 });
      await page.getByTestId('keyboard-wrap').scrollIntoViewIfNeeded();
      await page.evaluate(() => {
        const k = document.querySelector('[data-testid="keyboard-wrap"]')!.getBoundingClientRect();
        window.scrollBy(0, k.bottom - innerHeight + 10);
      });
      await clear('narrow window, keyboard in the corner');
      await page.evaluate(() => window.scrollTo(0, 0));
      await clear('narrow window, top of the page');
    } finally {
      await phone.close();
    }
  });

  it('phone: the mascot above the tab bar, the panel a full-screen sheet; sending works', async () => {
    const phone = await openNotebook(server.url, { sub: `e2e-panel-phone-${randomUUID()}`, name: 'Phone' }, { midi: false, viewport: { width: 390, height: 844 }, mobile: true });
    try {
      const page = phone.page;
      expect((await page.request.get(`${server.url}/api/state`)).ok()).toBe(true);
      await page.goto(`${server.url}/ueben/u1-c-finden?bars=3-4`);
      await page.getByTestId('practice').waitFor();
      const launcher = page.getByTestId('chat-launcher');
      await launcher.waitFor();
      // it moves on top of the on-screen keyboard above the dock (a short glide): wait until it stands clear of it
      const kb = page.locator('.practice > .keyboard-wrap');
      if (await kb.count()) {
        await expect.poll(async () => {
          const b = (await launcher.boundingBox())!;
          return b.y + b.height <= (await kb.boundingBox())!.y;
        }).toBe(true);
        await page.waitForTimeout(200);
      }
      const lb = (await launcher.boundingBox())!;
      const tabbar = (await page.locator('.tabbar').boundingBox())!;
      const dock = (await page.locator('.practice .controls').boundingBox())!;
      // above the tab bar and the practice dock, inside the screen, big enough to tap
      expect(lb.y + lb.height).toBeLessThanOrEqual(tabbar.y);
      expect(lb.y + lb.height).toBeLessThanOrEqual(dock.y + 1);
      expect(lb.x + lb.width).toBeLessThanOrEqual(390);
      // and clear of the on-screen keyboard above the dock
      if (await kb.count()) expect(lb.y + lb.height).toBeLessThanOrEqual((await kb.boundingBox())!.y + 1);
      expect(lb.height).toBeGreaterThanOrEqual(44);
      await shot(page, 'phone-launcher.png');
      await launcher.click();
      await panel(page).waitFor();
      await waitAttr(page, 'chat-panel', 'data-enabled', (v) => v === 'true');
      // the sheet covers the screen
      await expect.poll(async () => {
        const b = (await panel(page).boundingBox())!;
        return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)];
      }).toEqual([0, 0, 390, 844]);
      expect(await page.getByTestId('panel-expand').isVisible()).toBe(false);
      expect(await page.getByTestId('context-chip').locator('span').first().innerText()).toBe('Bezieht sich auf: Alle C finden · Takt 3–4');
      for (const id of ['panel-history', 'panel-new', 'panel-full', 'panel-close']) expect((await page.getByTestId(id).boundingBox())!.height, id).toBeGreaterThanOrEqual(44);
      await ask(page, 'Wo ist das tiefe C?');
      await expect.poll(() => answers(page).count(), { timeout: 30_000 }).toBe(1);
      await idle(page);
      expect(await answers(page).first().innerText()).toContain('Du bist gerade bei „Alle C finden“');
      // the message box and its buttons stay inside the screen
      for (const id of ['chat-input', 'chat-send', 'attach-button', 'model-button', 'effort-button']) {
        const b = (await panel(page).getByTestId(id).boundingBox())!;
        expect(b.x, id).toBeGreaterThanOrEqual(0);
        expect(b.x + b.width, id).toBeLessThanOrEqual(390);
        expect(b.y + b.height, id).toBeLessThanOrEqual(844);
      }
      await shot(page, 'phone-sheet.png');
      await page.getByTestId('panel-close').click();
      await panel(page).waitFor({ state: 'detached' });
      expect(await launcher.isVisible()).toBe(true);
    } finally {
      await phone.close();
    }
  });

  it('English: the panel speaks the learner’s language', async () => {
    const page = nb.page;
    await page.request.put(`${server.url}/api/settings`, { data: { language: 'en' } });
    try {
      await page.goto(`${server.url}/ueben/u1-c-finden?bars=3-4`);
      await page.getByTestId('practice').waitFor();
      expect(await page.getByTestId('chat-launcher').getAttribute('aria-label')).toBe('Ask your teacher');
      await openPanel(page);
      await page.getByTestId('panel-new').click();
      expect(await page.getByTestId('panel-empty').innerText()).toContain('Your teacher knows the page you are on');
      expect(await panel(page).getByTestId('chat-input').getAttribute('placeholder')).toBe('Ask your teacher');
      expect(await page.getByTestId('context-chip').locator('span').first().innerText()).toMatch(/^About: .+ · Bars 3–4$/);
      expect(await page.getByTestId('panel-close').getAttribute('aria-label')).toBe('Close');
      await page.keyboard.press('Escape');
    } finally {
      await page.request.put(`${server.url}/api/settings`, { data: { language: 'de' } });
    }
  });
});
