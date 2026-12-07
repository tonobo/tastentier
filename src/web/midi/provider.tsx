import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { MidiStreamParser, velocityVerdict } from '../../shared/midi';
import { out, resumeAudio, setOutputTarget } from '../audio/output';
import { bus } from './bus';
import { pickPorts } from './ports';

export interface MidiPort {
  id: string;
  name: string;
  manufacturer: string;
  state: string;
}

export type MidiStatus = 'unsupported' | 'idle' | 'pending' | 'granted' | 'denied';

interface MidiContextValue {
  status: MidiStatus;
  inputs: MidiPort[];
  outputs: MidiPort[];
  /** chosen input device by name; 'auto' listens to every real input */
  inputName: string;
  /** chosen output device by name; 'auto' takes the first real output */
  outputName: string;
  /** the remembered input device is not plugged in right now (automatic selection applies meanwhile) */
  inputMissing: boolean;
  /** inputs that are currently being listened to */
  activeInputs: MidiPort[];
  setInputName: (name: string) => void;
  setOutputName: (name: string) => void;
  connect: () => void;
  isFirefox: boolean;
}

const Ctx = createContext<MidiContextValue | null>(null);

const LS_IN = 'tastentier.midiIn';
const LS_OUT = 'tastentier.midiOut';

function lsGet(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}
function lsSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode */
  }
}

function ports(map: MIDIInputMap | MIDIOutputMap): MidiPort[] {
  const list: MidiPort[] = [];
  map.forEach((p: MIDIPort) => list.push({ id: p.id, name: p.name ?? 'Unbenannt', manufacturer: p.manufacturer ?? '', state: p.state }));
  return list.filter((p) => p.state !== 'disconnected');
}

interface ProviderProps {
  children: ReactNode;
  output: 'audio' | 'midi';
  channel: number;
  metronomeVolume: number;
  /** what the instrument profile currently says about touch response */
  velocityDetected?: 'sensitive' | 'fixed' | null;
  /** called when the played data says something else */
  onVelocityDetected?: (v: 'sensitive' | 'fixed') => void;
}

export function MidiProvider({ children, output, channel, metronomeVolume, velocityDetected = null, onVelocityDetected }: ProviderProps) {
  const supported = typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator;
  const [status, setStatus] = useState<MidiStatus>(supported ? 'idle' : 'unsupported');
  const [inputs, setInputs] = useState<MidiPort[]>([]);
  const [outputs, setOutputs] = useState<MidiPort[]>([]);
  const [inputName, setInputNameState] = useState(() => lsGet(LS_IN, 'auto'));
  const [outputName, setOutputNameState] = useState(() => lsGet(LS_OUT, 'auto'));
  const accessRef = useRef<MIDIAccess | null>(null);
  const [version, setVersion] = useState(0);

  const refresh = useCallback(() => {
    const a = accessRef.current;
    if (!a) return;
    setInputs(ports(a.inputs));
    setOutputs(ports(a.outputs));
    setVersion((v) => v + 1);
  }, []);

  const connect = useCallback(() => {
    if (!supported || accessRef.current) return;
    setStatus('pending');
    navigator.requestMIDIAccess({ sysex: false }).then(
      (access) => {
        accessRef.current = access;
        access.onstatechange = () => refresh(); // hot-plug
        setStatus('granted');
        refresh();
      },
      () => setStatus('denied'),
    );
  }, [supported, refresh]);

  useEffect(() => {
    connect();
  }, [connect]);

  // which inputs do we listen to?
  const picked = useMemo(() => pickPorts(inputs, inputName), [inputs, inputName]);
  const activeInputs = picked.ports;

  // a choice stored as port id by an older version becomes a name as soon as the device is seen
  useEffect(() => {
    if (inputName === 'auto' || inputs.some((p) => p.name === inputName)) return;
    const legacy = inputs.find((p) => p.id === inputName);
    if (legacy) {
      lsSet(LS_IN, legacy.name);
      setInputNameState(legacy.name);
    }
  }, [inputs, inputName]);

  useEffect(() => {
    const access = accessRef.current;
    if (!access) return;
    const ids = new Set(activeInputs.map((p) => p.id));
    const attached: MIDIInput[] = [];
    access.inputs.forEach((input) => {
      if (!ids.has(input.id)) {
        input.onmidimessage = null;
        return;
      }
      // one parser per port: running status and messages split over packets belong to one stream
      const parser = new MidiStreamParser();
      input.onmidimessage = (ev: MIDIMessageEvent) => {
        if (!ev.data) return;
        const before = parser.dropped;
        const events = parser.push(ev.data);
        bus.stats.dropped += parser.dropped - before; // active sensing, clock …
        if (!events.length) return;
        const t = ev.timeStamp > 0 ? ev.timeStamp : performance.now();
        for (const m of events) {
          if (m.type === 'on') bus.emit({ type: 'on', pitch: m.pitch, vel: m.vel, t, source: 'midi' });
          else if (m.type === 'off') bus.emit({ type: 'off', pitch: m.pitch, t, source: 'midi' });
          else bus.emit({ type: 'cc', cc: m.cc, value: m.value, t, source: 'midi' });
        }
      };
      attached.push(input);
    });
    return () => {
      for (const input of attached) input.onmidimessage = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeInputs, version]);

  // Does the instrument send touch? Watch the velocities that arrive from the active device(s).
  const activeNames = activeInputs.map((p) => p.name).join('|');
  const detectRef = useRef({ velocityDetected, onVelocityDetected });
  detectRef.current = { velocityDetected, onVelocityDetected };
  useEffect(() => {
    if (!activeNames) return;
    const seen = new Set<number>();
    let count = 0;
    return bus.subscribe((e) => {
      if (e.type !== 'on' || e.source !== 'midi') return;
      count++;
      seen.add(e.vel);
      const verdict = velocityVerdict(seen.size, count);
      if (verdict !== 'unknown' && verdict !== detectRef.current.velocityDetected) {
        detectRef.current = { ...detectRef.current, velocityDetected: verdict };
        detectRef.current.onVelocityDetected?.(verdict);
      }
    });
  }, [activeNames]);

  // output routing
  useEffect(() => {
    const access = accessRef.current;
    let midiOut: MIDIOutput | null = null;
    if (output === 'midi' && access) {
      const candidates: MIDIOutput[] = [];
      access.outputs.forEach((o) => candidates.push(o));
      midiOut = pickPorts(candidates.map((o) => ({ id: o.id, name: o.name ?? 'Unbenannt', port: o })), outputName).ports[0]?.port ?? null;
    }
    setOutputTarget({ midi: midiOut, channel: Math.max(0, Math.min(15, channel - 1)), metronomeVolume });
  }, [output, outputName, channel, metronomeVolume, version]);

  // the virtual keyboard has no sound of its own: monitor it through the output
  useEffect(
    () =>
      bus.subscribe((e) => {
        if (e.source !== 'virtual') return;
        if (e.type === 'on') {
          resumeAudio();
          out.noteOn(e.pitch, e.vel);
        } else if (e.type === 'off') out.noteOff(e.pitch);
      }),
    [],
  );

  const value: MidiContextValue = {
    status,
    inputs,
    outputs,
    inputName,
    outputName,
    inputMissing: picked.missing,
    activeInputs,
    setInputName: (name) => {
      lsSet(LS_IN, name);
      setInputNameState(name);
    },
    setOutputName: (name) => {
      lsSet(LS_OUT, name);
      setOutputNameState(name);
    },
    connect,
    isFirefox: typeof navigator !== 'undefined' && /firefox/i.test(navigator.userAgent),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useMidi(): MidiContextValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('MidiProvider missing');
  return v;
}
