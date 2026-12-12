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
    expect(await launcher.getAttribute('aria-label')).toBe('Das Tastentier fragen');

    await openPanel(page);
    // anchored bottom right, about 640 × 780, the focus in the message box
    const pb = (await panel(page).boundingBox())!;
    expect(pb.width).toBeGreaterThan(600);
    expect(pb.width).toBeLessThanOrEqual(640);
    expect(pb.height).toBeGreaterThan(700);
    expect(pb.x + pb.width).toBeGreaterThan(1280 - 30);
    expect(await panel(page).getAttribute('role')).toBe('dialog');
    expect(await panel(page).getAttribute('aria-modal')).toBe('true');
    expect(await active(page)).toBe('chat-input');
    expect(await launcher.isVisible()).toBe(false);
    // header: name, the chat's title, icon buttons with names
    expect(await panel(page).locator('.panel-name').textContent()).toBe('Tastentier');
    expect(await page.getByTestId('panel-thread-title').textContent()).toBe('Neues Gespräch');
    for (const [id, label] of [['panel-history', 'Verlauf'], ['panel-new', 'Neuer Chat'], ['panel-expand', 'Breiter'], ['panel-full', 'Als ganze Seite öffnen'], ['panel-close', 'Schließen']]) {
      expect(await page.getByTestId(id).getAttribute('aria-label'), id).toBe(label);
      expect(await page.getByTestId(id).getAttribute('title'), id).toBe(label);
    }
    // empty: the mascot and what it can do
    expect(await page.getByTestId('panel-empty').innerText()).toContain('Das Tastentier kennt die Seite, auf der du bist');
    // the composer: one box, placeholder, model and effort inside, round send button
    expect(await panel(page).getByTestId('chat-input').getAttribute('placeholder')).toBe('Frag das Tastentier');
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

  it('phone: the mascot above the tab bar, the panel a full-screen sheet; sending works', async () => {
    const phone = await openNotebook(server.url, { sub: `e2e-panel-phone-${randomUUID()}`, name: 'Phone' }, { midi: false, viewport: { width: 390, height: 844 }, mobile: true });
    try {
      const page = phone.page;
      expect((await page.request.get(`${server.url}/api/state`)).ok()).toBe(true);
      await page.goto(`${server.url}/ueben/u1-c-finden?bars=3-4`);
      await page.getByTestId('practice').waitFor();
      const launcher = page.getByTestId('chat-launcher');
      await launcher.waitFor();
      const lb = (await launcher.boundingBox())!;
      const tabbar = (await page.locator('.tabbar').boundingBox())!;
      const dock = (await page.locator('.practice .controls').boundingBox())!;
      // above the tab bar and the practice dock, inside the screen, big enough to tap
      expect(lb.y + lb.height).toBeLessThanOrEqual(tabbar.y);
      expect(lb.y + lb.height).toBeLessThanOrEqual(dock.y + 1);
      expect(lb.x + lb.width).toBeLessThanOrEqual(390);
      // and clear of the on-screen keyboard above the dock
      const kb = page.locator('.practice > .keyboard-wrap');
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
      expect(await page.getByTestId('chat-launcher').getAttribute('aria-label')).toBe('Ask Tastentier');
      await openPanel(page);
      await page.getByTestId('panel-new').click();
      expect(await page.getByTestId('panel-empty').innerText()).toContain('Tastentier knows the page you are on');
      expect(await panel(page).getByTestId('chat-input').getAttribute('placeholder')).toBe('Ask Tastentier');
      expect(await page.getByTestId('context-chip').locator('span').first().innerText()).toMatch(/^About: .+ · Bars 3–4$/);
      expect(await page.getByTestId('panel-close').getAttribute('aria-label')).toBe('Close');
      await page.keyboard.press('Escape');
    } finally {
      await page.request.put(`${server.url}/api/settings`, { data: { language: 'de' } });
    }
  });
});
