// Choosing MIDI ports (pure, no browser APIs): used by the provider and by tests.

/** Loopback ports of the operating system, not instruments: never picked automatically. */
export const isThrough = (name: string) => /midi through/i.test(name);

/**
 * Which ports to use for a remembered choice. Devices are remembered by name: port ids differ between
 * browsers and can change when a device is plugged into another USB socket. `chosen` is 'auto', a name,
 * or (from older versions) a port id.
 */
export function pickPorts<P extends { id: string; name: string }>(all: P[], chosen: string): { ports: P[]; missing: boolean } {
  if (chosen !== 'auto') {
    const byName = all.filter((p) => p.name === chosen);
    if (byName.length) return { ports: byName, missing: false };
    const byId = all.filter((p) => p.id === chosen);
    if (byId.length) return { ports: byId, missing: false };
  }
  // automatic – also while the remembered device is unplugged: every real instrument port
  return { ports: all.filter((p) => !isThrough(p.name)), missing: chosen !== 'auto' };
}
