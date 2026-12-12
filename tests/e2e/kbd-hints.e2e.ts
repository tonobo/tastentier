// The computer-key letters on the on-screen keyboard: shown without an instrument (the computer keyboard is the piano
// then), hidden as soon as a real MIDI keyboard is connected (they only clutter the keys).

import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MidiKeyboardEmulator } from '../../tools/midi-keyboard-emulator';
import { openNotebook, startServer, type ServerHandle } from './harness';

let server: ServerHandle;
let emu: MidiKeyboardEmulator;

beforeAll(async () => {
  server = await startServer();
  emu = new MidiKeyboardEmulator({ seed: 11 }).open();
});

afterAll(async () => {
  emu?.close();
  await server?.stop();
});

async function hintCount(midi: boolean): Promise<{ hints: number; midiAttr: string | null }> {
  const nb = await openNotebook(server.url, { sub: `kbd-hints-${midi}-${randomUUID()}`, name: 'Keys' }, { midi, viewport: { width: 1280, height: 800 } });
  try {
    const page = nb.page;
    await page.goto(`${server.url}/ueben/u1-weisse-tasten`);
    await page.locator('[data-testid="score-view"][data-rendered="true"]').first().waitFor();
    const wrap = page.locator('[data-testid="keyboard-wrap"]').first();
    await wrap.waitFor();
    if (midi) await page.waitForFunction(() => document.querySelector('[data-testid="keyboard-wrap"]')?.getAttribute('data-midi') === 'true', null, { timeout: 15_000 });
    return { hints: await page.locator('.kbd-hint').count(), midiAttr: await wrap.getAttribute('data-midi') };
  } finally {
    await nb.close();
  }
}

describe('computer-key letters on the on-screen keyboard', () => {
  it('are hidden with a MIDI keyboard connected', async () => {
    const r = await hintCount(true);
    expect(r.midiAttr).toBe('true');
    expect(r.hints).toBe(0);
  });

  it('are shown without an instrument', async () => {
    const r = await hintCount(false);
    expect(r.midiAttr).toBe('false');
    expect(r.hints).toBeGreaterThan(5);
  });
});
