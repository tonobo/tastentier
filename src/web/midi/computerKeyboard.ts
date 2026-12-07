// Computer keyboard as a piano: A W S E D F T G Z H U J K = c¹ … c² (physical key positions,
// so it works on German and US layouts alike); the two keys left of C (Y/X on German, Z/X on US
// keyboards) shift the octave. P is the sustain pedal (held = down): it sends CC 64 like a real pedal, so
// pedal pieces can be played without an instrument.

import { bus } from './bus';

const KEY_OFFSETS: Record<string, number> = {
  KeyA: 0, KeyW: 1, KeyS: 2, KeyE: 3, KeyD: 4, KeyF: 5, KeyT: 6, KeyG: 7, KeyY: 8, KeyH: 9, KeyU: 10, KeyJ: 11, KeyK: 12, KeyO: 13, KeyL: 14,
};

/** Label per pitch offset for the on-screen keyboard (German layout). */
export const KEY_LABELS: Record<number, string> = { 0: 'A', 1: 'W', 2: 'S', 3: 'E', 4: 'D', 5: 'F', 6: 'T', 7: 'G', 8: 'Z', 9: 'H', 10: 'U', 11: 'J', 12: 'K' };

/** physical key that acts as the sustain pedal */
export const PEDAL_KEY = 'KeyP';

let base = 60;
let pedalDown = false;
const listeners = new Set<(base: number) => void>();
const down = new Map<string, number>();

export function keyboardBase(): number {
  return base;
}

export function setKeyboardBase(next: number): void {
  base = Math.max(24, Math.min(96, next));
  for (const l of listeners) l(base);
}

export function onKeyboardBase(fn: (base: number) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || !el.tagName) return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable;
}

export function installComputerKeyboard(): () => void {
  const onDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
    if (e.code === PEDAL_KEY) {
      e.preventDefault();
      if (e.repeat || pedalDown) return;
      pedalDown = true;
      bus.emit({ type: 'cc', cc: 64, value: 127, t: e.timeStamp || performance.now(), source: 'virtual' });
      return;
    }
    if (e.code === 'KeyZ' || e.code === 'KeyX') {
      if (!e.repeat) setKeyboardBase(base + (e.code === 'KeyZ' ? -12 : 12));
      e.preventDefault();
      return;
    }
    const off = KEY_OFFSETS[e.code];
    if (off === undefined) return;
    e.preventDefault();
    if (e.repeat || down.has(e.code)) return;
    const pitch = base + off;
    down.set(e.code, pitch);
    bus.emit({ type: 'on', pitch, vel: e.shiftKey ? 104 : 76, t: e.timeStamp || performance.now(), source: 'virtual' });
  };
  const onUp = (e: KeyboardEvent) => {
    if (e.code === PEDAL_KEY && pedalDown) {
      pedalDown = false;
      bus.emit({ type: 'cc', cc: 64, value: 0, t: e.timeStamp || performance.now(), source: 'virtual' });
      return;
    }
    const pitch = down.get(e.code);
    if (pitch === undefined) return;
    down.delete(e.code);
    bus.emit({ type: 'off', pitch, t: e.timeStamp || performance.now(), source: 'virtual' });
  };
  const releaseAll = () => {
    if (pedalDown) {
      pedalDown = false;
      bus.emit({ type: 'cc', cc: 64, value: 0, t: performance.now(), source: 'virtual' });
    }
    for (const [code, pitch] of down) {
      down.delete(code);
      bus.emit({ type: 'off', pitch, t: performance.now(), source: 'virtual' });
    }
  };
  window.addEventListener('keydown', onDown);
  window.addEventListener('keyup', onUp);
  window.addEventListener('blur', releaseAll);
  return () => {
    window.removeEventListener('keydown', onDown);
    window.removeEventListener('keyup', onUp);
    window.removeEventListener('blur', releaseAll);
    releaseAll();
  };
}
