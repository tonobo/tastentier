import { useEffect, useRef, useState } from 'react';
import './settings.css';
import { LANG_NAMES, LANGS, defaultNaming, formatDate, type Lang } from '../../shared/i18n/core';
import { noteName, pitchClassName } from '../../shared/music';
import { KEYBOARD_SIZES, hasVelocity, instrumentRange } from '../../shared/settings';
import { out, resumeAudio } from '../audio/output';
import { Segmented } from '../components/bits';
import { Keyboard } from '../components/Keyboard';
import { startTimedRun, type TimedRun } from '../lib/timedRun';
import { bus } from '../midi/bus';
import { useMidi } from '../midi/provider';
import { useLang, useSetLang, useT } from '../i18n';
import { rich } from '../lib/rich';
import { useApp } from '../state';
import { AccountSection } from './Account';
import { MascotMotionSetting } from '../mascot/MascotSetting';
import { HandToneSetting } from '../components/HandToneSetting';
import { settingsMsg } from './Settings.i18n';
import { leaderKeys } from '../pianoNav/machine';
import { usePianoActions, usePianoNavLock } from '../pianoNav/registry';

const CAL_CLICKS = 16;
const CAL_LEAD = 4;
const CAL_INTERVAL = 600; // 100 bpm
const KIND_KEY = { session: 'kindSession', week: 'kindWeek', checkpoint: 'kindCheckpoint' } as const;
const DATE_TIME = { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' } as const;

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function Calibration() {
  const { state, saveSettings } = useApp();
  const t = useT(settingsMsg);
  const lang = useLang();
  const [phase, setPhase] = useState<'idle' | 'countin' | 'running' | 'done'>('idle');
  const [count, setCount] = useState<string | null>(null);
  const [taps, setTaps] = useState(0);
  const [result, setResult] = useState<{ median: number; spread: number; used: number } | null>(null);
  const [startEpoch, setStartEpoch] = useState<number | null>(null);
  const runRef = useRef<TimedRun | null>(null);
  useEffect(() => () => runRef.current?.stop(), []);

  const start = () => {
    setResult(null);
    setTaps(0);
    setPhase('countin');
    const offTap = bus.subscribe((e) => e.type === 'on' && setTaps((t) => t + 1));
    const run = startTimedRun({
      intervalMs: CAL_INTERVAL, leadClicks: CAL_LEAD, clicks: CAL_CLICKS, accentEvery: 4, latencyMs: 0, tailMs: CAL_INTERVAL * 0.6,
      onCount: setCount,
      onStart: () => setPhase('running'),
      onFinish: (raw, complete) => {
        offTap();
        runRef.current = null;
        setStartEpoch(null);
        if (!complete) return setPhase('idle');
        // offset of every tap to its nearest click
        const offsets: number[] = [];
        for (const [t, kind] of raw) {
          if (kind !== 1) continue;
          const k = Math.round(t / CAL_INTERVAL);
          if (k < 0 || k >= CAL_CLICKS) continue;
          const d = t - k * CAL_INTERVAL;
          if (Math.abs(d) < CAL_INTERVAL * 0.4) offsets.push(d);
        }
        if (offsets.length < 8) {
          setResult({ median: NaN, spread: 0, used: offsets.length });
          return setPhase('done');
        }
        const med = median(offsets);
        const spread = median(offsets.map((o) => Math.abs(o - med)));
        setResult({ median: med, spread, used: offsets.length });
        setPhase('done');
        void saveSettings({ latencyMs: Math.round(med), calibratedAt: new Date().toISOString() });
      },
    });
    runRef.current = run;
    setStartEpoch(run.startEpoch);
  };

  return (
    <div
      className="calibration" data-testid="calibration" data-phase={phase} data-start-epoch={startEpoch ?? ''} data-interval-ms={CAL_INTERVAL} data-clicks={CAL_CLICKS}
      data-result={result && !Number.isNaN(result.median) ? Math.round(result.median) : ''} data-latency={state.settings.latencyMs}
    >
      <p className="small">
        {t('calIntro', { clicks: CAL_CLICKS })}
      </p>
      <p className="small muted" data-testid="calibration-help">
        {t('calHelp')}
      </p>
      <div className="row">
        {phase === 'idle' || phase === 'done' ? (
          <button type="button" className="btn primary" onClick={start} data-testid="calibrate">{t(state.settings.calibratedAt ? 'calRestart' : 'calStart')}</button>
        ) : (
          <button type="button" className="btn" onClick={() => runRef.current?.stop()}>{t('cancel')}</button>
        )}
        {phase === 'countin' && <span className="count-inline">{count ?? '…'}</span>}
        {phase === 'running' && <span className="small">{t('calProgress', { taps, clicks: CAL_CLICKS })}</span>}
        <span className="muted small">
          {rich(t('calCurrent', { ms: Math.round(state.settings.latencyMs) }), { v: (c) => <strong data-testid="latency-value">{c}</strong> })}
          {state.settings.calibratedAt ? t('calAt', { date: formatDate(lang, new Date(state.settings.calibratedAt), {}) }) : t('calNever')}
        </span>
        {state.settings.latencyMs !== 0 && <button type="button" className="btn tiny" onClick={() => void saveSettings({ latencyMs: 0, calibratedAt: null })}>{t('reset')}</button>}
      </div>
      {result && phase === 'done' && (
        <p className={Number.isNaN(result.median) ? 'error-box' : 'next-step'} data-testid="calibration-result">
          {Number.isNaN(result.median)
            ? t('calTooFew', { n: result.used })
            : `${t('calResult', { median: `${result.median >= 0 ? '+' : ''}${Math.round(result.median)}`, spread: Math.round(result.spread), n: result.used })}${result.spread > 45 ? t('calSpreadLarge') : ''}`}
        </p>
      )}
    </div>
  );
}

function InputMonitor() {
  const naming = useApp().state.settings.naming;
  const t = useT(settingsMsg);
  const [last, setLast] = useState<{ pitch: number; vel: number; source: string } | null>(null);
  const [count, setCount] = useState(0);
  const [pedal, setPedal] = useState(false);
  const [held, setHeld] = useState(0);
  const [dropped, setDropped] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setDropped(bus.stats.dropped), 250);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(
    () =>
      bus.subscribe((e) => {
        if (e.type !== 'cc') setHeld(bus.held.size);
        if (e.type === 'on') {
          setLast({ pitch: e.pitch, vel: e.vel, source: e.source });
          setCount((c) => c + 1);
        } else if (e.type === 'cc' && e.cc === 64) setPedal(e.value >= 64);
      }),
    [],
  );
  return (
    <p className="monitor" data-testid="input-monitor" data-count={count} data-last-pitch={last?.pitch ?? ''} data-last-velocity={last?.vel ?? ''} data-last-source={last?.source ?? ''} data-held={held} data-dropped={dropped} data-pedal={String(pedal)}>
      {last ? (
        <>{rich(t('monLast', { note: noteName(last.pitch, naming), vel: last.vel, source: t(last.source === 'midi' ? 'monSourceMidi' : 'monSourceVirtual') }))}{pedal ? t('monPedal') : ''}</>
      ) : (
        t('monEmpty')
      )}
    </p>
  );
}

/** Instrument profile: key range (preset sizes or learned from the lowest and highest key) and touch response. */
function InstrumentProfile() {
  const { state, saveSettings } = useApp();
  const t = useT(settingsMsg);
  const s = state.settings;
  const range = instrumentRange(s);
  const preset = KEYBOARD_SIZES.find((k) => k.low === range.low && k.high === range.high);
  const [learn, setLearn] = useState<null | { low: number | null }>(null);
  // the range is learned from the lowest key: piano navigation must not take it
  usePianoNavLock(!!learn);

  // learn the range: first key = lowest, second key = highest (in either order)
  useEffect(() => {
    if (!learn) return;
    return bus.subscribe((e) => {
      if (e.type !== 'on') return;
      if (learn.low === null) return setLearn({ low: e.pitch });
      if (e.pitch === learn.low) return;
      setLearn(null);
      void saveSettings({ instrumentLow: Math.min(learn.low, e.pitch), instrumentHigh: Math.max(learn.low, e.pitch) });
    });
  }, [learn, saveSettings]);

  const name = (p: number) => noteName(p, s.naming);
  const touch = hasVelocity(s);
  const detectedText = t(s.velocityDetected === 'sensitive' ? 'velSensitive' : s.velocityDetected === 'fixed' ? 'velFixed' : 'velUnknown');
  return (
    <div className="instrument-profile" data-testid="instrument" data-low={range.low} data-high={range.high} data-keys={range.keys} data-velocity-mode={s.velocityMode} data-velocity-detected={s.velocityDetected ?? ''} data-touch={String(touch)} data-learn={learn ? (learn.low === null ? 'low' : 'high') : ''}>
      <p className="muted small">{t('instIntro')}</p>
      <div className="grid two">
        <div className="field">
          <label className="label" htmlFor="inst-keys">{t('keys')}</label>
          <select
            id="inst-keys" data-testid="instrument-keys" value={preset ? String(preset.keys) : 'custom'}
            onChange={(e) => { const k = KEYBOARD_SIZES.find((x) => String(x.keys) === e.target.value); if (k) void saveSettings({ instrumentLow: k.low, instrumentHigh: k.high }); }}
          >
            {KEYBOARD_SIZES.map((k) => <option key={k.keys} value={k.keys}>{t('keysOption', { keys: k.keys, low: name(k.low), high: name(k.high) })}{k.keys === 88 ? t('fullKeyboard') : ''}</option>)}
            {!preset && <option value="custom">{t('customRange', { keys: range.keys, low: name(range.low), high: name(range.high) })}</option>}
          </select>
          <p className="muted small" data-testid="instrument-range">{t('range', { low: name(range.low), high: name(range.high) })}</p>
        </div>
        <div className="field">
          <span className="label">{t('measure')}</span>
          {learn ? (
            <p className="next-step small" data-testid="range-learn-prompt">
              {learn.low === null ? t('learnLow') : t('learnHigh', { low: name(learn.low) })}{' '}
              <button type="button" className="btn tiny" onClick={() => setLearn(null)}>{t('cancel')}</button>
            </p>
          ) : (
            <button type="button" className="btn" onClick={() => setLearn({ low: null })} data-testid="range-learn">{t('learnStart')}</button>
          )}
          <p className="muted small">{t('learnHint')}</p>
        </div>
      </div>
      <div className="field">
        <span className="label">{t('velLabel')}</span>
        <Segmented label={t('velAria')} testId="velocity-mode" value={s.velocityMode} onChange={(v) => void saveSettings({ velocityMode: v })} options={[{ value: 'auto', label: t('velAuto') }, { value: 'on', label: t('yes') }, { value: 'off', label: t('no') }]} />
        <p className="muted small" data-testid="velocity-status">
          {s.velocityMode === 'auto' ? detectedText : t(s.velocityMode === 'on' ? 'velSetOn' : 'velSetOff')}
          {!touch && t('velNoTouch')}
        </p>
      </div>
      <div className="field">
        <span className="label">{t('pedalLabel')}</span>
        <Segmented label={t('pedalAria')} testId="pedal-mode" value={s.pedalMode} onChange={(v) => void saveSettings({ pedalMode: v })} options={[{ value: 'auto', label: t('pedalAuto') }, { value: 'on', label: t('yes') }, { value: 'off', label: t('no') }]} />
        <p className="muted small" data-testid="pedal-status">{rich(t(s.pedalMode === 'auto' ? 'pedalAutoText' : s.pedalMode === 'on' ? 'pedalOnText' : 'pedalOffText'))}</p>
      </div>
    </div>
  );
}

/** The three steps of connecting a MIDI instrument, each ticked off as soon as it is done. */
function MidiSetup() {
  const midi = useMidi();
  const t = useT(settingsMsg);
  const [heard, setHeard] = useState(false);
  useEffect(() => bus.subscribe((e) => e.type === 'on' && e.source === 'midi' && setHeard(true)), []);
  const found = midi.status === 'granted' && midi.inputs.length > 0;
  const granted = midi.status === 'granted';
  const steps: { key: string; done: boolean; title: string; help?: React.ReactNode }[] = [
    { key: 'plug', done: found, title: t('stepPlug'), help: granted && !found ? t('noDevice') : undefined },
    {
      key: 'allow', done: granted, title: t('stepAllow'),
      help: midi.status === 'denied' ? t('stepAllowDenied') : midi.status === 'pending' ? t('midiPending') : midi.status === 'unsupported' ? t('midiUnsupported') : undefined,
    },
    { key: 'play', done: heard, title: t('stepPlay') },
  ];
  const ready = found && heard;
  return (
    <div className="midi-setup" data-testid="midi-setup" data-ready={String(ready)}>
      <ol className="setup-steps">
        {steps.map((s, i) => (
          <li key={s.key} className={s.done ? 'done' : ''} data-step={s.key} data-done={String(s.done)}>
            <span className="step-mark" aria-hidden="true">{s.done ? '✓' : i + 1}</span>
            <div>
              <span className="step-title">{s.title}</span>
              {s.key === 'allow' && (midi.status === 'idle' || midi.status === 'denied') && (
                <> <button type="button" className="btn tiny primary" onClick={midi.connect}>{t('midiConnect')}</button></>
              )}
              {s.help && <p className="muted small">{s.help}</p>}
            </div>
          </li>
        ))}
      </ol>
      {granted && (
        <p className="small midi-summary" data-testid="midi-status-text">
          {t('midiGranted')} {midi.inputs.length > 0 && t('devicesFound', { n: midi.inputs.length })}
          {ready && <strong className="ready-text"> {t('midiReady')}</strong>}
        </p>
      )}
    </div>
  );
}

/** One collapsible settings card: a title, a one-line state that is readable while closed, and the details. */
function Group({ testId, title, state, children }: { testId: string; title: string; state: React.ReactNode; children: React.ReactNode }) {
  return (
    <details className="card settings-group" data-testid={testId}>
      <summary>
        <span className="group-title">{title}</span>
        <span className="group-state muted small">{state}</span>
      </summary>
      <div className="group-body">{children}</div>
    </details>
  );
}

export function SettingsPage() {
  const { state, saveSettings, teacher } = useApp();
  // piano navigation: no main action in the settings (F labels every switch and button)
  usePianoActions({ main: null });
  const midi = useMidi();
  const t = useT(settingsMsg);
  const lang = useLang();
  const s = state.settings;
  const [goals, setGoals] = useState(s.goals);
  const inst = instrumentRange(s);
  // the test keyboard shows the learner's instrument (at most five octaves; it is drawn in whole octaves up to a C)
  const kbFrom = Math.max(36, inst.low);
  const kbTo = Math.min(96, Math.max(inst.high, kbFrom + 12));
  const modeText = (m: 'auto' | 'on' | 'off', auto: Parameters<typeof t>[0]) => t(m === 'auto' ? auto : m === 'on' ? 'yes' : 'no');

  const testTone = () => {
    resumeAudio();
    const now = performance.now() + 30;
    [60, 64, 67].forEach((p, i) => {
      out.noteOn(p, 76, now + i * 220);
      out.noteOff(p, now + i * 220 + 400);
    });
    out.click(true, now + 800);
  };

  return (
    <div className="page narrow settings" data-testid="settings">
      <h1>{t('title')}</h1>
      <p className="lead">{t('lead')}</p>

      <section className="card" data-testid="midi-section" data-status={midi.status} data-inputs={midi.inputs.map((i) => i.name).join('|')} data-active={midi.activeInputs.map((i) => i.name).join('|')}>
        <h2>{t('midiTitle')}</h2>
        <MidiSetup />
        {(midi.status === 'unsupported' || midi.isFirefox) && (
          <p className="notice-box small">
            {rich(t('firefoxNote'))}
          </p>
        )}
        {midi.status === 'granted' && (
          <div className="field device-field">
            <label className="label" htmlFor="midi-in">{t('device')}</label>
            <select id="midi-in" value={midi.inputName} onChange={(e) => midi.setInputName(e.target.value)} data-testid="midi-input-select">
              <option value="auto">{t('deviceAuto')}</option>
              {[...new Map(midi.inputs.map((p) => [p.name, p])).values()].map((p) => <option key={p.name} value={p.name}>{p.name}{p.manufacturer ? ` – ${p.manufacturer}` : ''}</option>)}
              {midi.inputMissing && <option value={midi.inputName}>{t('notConnected', { name: midi.inputName })}</option>}
            </select>
            <p className="muted small" data-testid="midi-active">
              {midi.activeInputs.length ? t('activeDevices', { names: midi.activeInputs.map((p) => p.name).join(', ') }) : t('noActiveDevice')}
              {midi.inputMissing && t('deviceMissing')}
              {' '}{t('deviceRemembered')}
            </p>
          </div>
        )}
        <InputMonitor />
        <label className="small check-row" data-testid="piano-nav-setting">
          <input type="checkbox" checked={s.pianoNav ?? true} onChange={(e) => void saveSettings({ pianoNav: e.target.checked })} data-testid="piano-nav-toggle" />{' '}
          {t('pianoNav', { leader: leaderKeys(inst.low, inst.high, null).keys.map((p) => pitchClassName(p, s.naming)).join(' + ') + t('pianoNavFarLeft') })}
        </label>
        <Keyboard from={kbFrom} to={kbTo} naming={s.naming} autoHide={false} />
        <details className="inline-help">
          <summary>{t('screenKeyboardTitle')}</summary>
          <p className="muted small">{rich(t('screenKeyboardHelp'))}</p>
        </details>
      </section>

      <Group
        testId="settings-instrument" title={t('instTitle')}
        state={t('instState', { keys: inst.keys, touch: modeText(s.velocityMode, 'velAuto'), pedal: modeText(s.pedalMode, 'pedalAuto') })}
      >
        <InstrumentProfile />
      </Group>

      <Group
        testId="settings-timing" title={t('calTitle')}
        state={s.calibratedAt ? t('calState', { ms: Math.round(s.latencyMs), date: formatDate(lang, new Date(s.calibratedAt), {}) }) : t('calStateNever')}
      >
        <Calibration />
      </Group>

      <section className="card" data-testid="settings-you">
        <h2>{t('youTitle')}</h2>
        <div className="field">
          <label className="label" htmlFor="name">{t('yourName')}</label>
          <input id="name" type="text" maxLength={60} defaultValue={s.name} placeholder={t('namePlaceholder')} autoComplete="given-name" data-testid="name"
            onBlur={(e) => { const v = e.target.value.trim(); if (v !== s.name) void saveSettings({ name: v }); }} />
          <p className="muted small">{t('nameHelp')}</p>
        </div>
        <div className="grid two">
          <div className="field">
            <label className="label" htmlFor="daily">{rich(t('dailyGoal', { n: s.dailyMinutes }))}</label>
            <input id="daily" type="range" min={15} max={30} step={5} value={Math.min(30, Math.max(15, s.dailyMinutes))} onChange={(e) => void saveSettings({ dailyMinutes: Number(e.target.value) })} data-testid="daily-minutes" />
            <p className="muted small">{t('dailyGoalHelp')}</p>
          </div>
          <div className="field">
            <label className="label" htmlFor="weekly">{rich(t('weeklyGoal', { n: s.weeklyGoal }))}</label>
            <input id="weekly" type="range" min={2} max={7} step={1} value={s.weeklyGoal} onChange={(e) => void saveSettings({ weeklyGoal: Number(e.target.value) })} />
            <p className="muted small">{t('weeklyGoalHelp')}</p>
          </div>
        </div>
        <div className="field">
          <label className="label" htmlFor="goals">{t('goals')}</label>
          <textarea id="goals" rows={3} maxLength={2000} value={goals} onChange={(e) => setGoals(e.target.value)} onBlur={() => goals !== s.goals && void saveSettings({ goals })} placeholder={t('goalsPlaceholder')} />
          <p className="muted small">{t('goalsHelp')}</p>
        </div>
      </section>

      <section className="card" data-testid="settings-sound">
        <h2>{t('soundTitle')}</h2>
        <div className="field">
          <span className="label">{t('output')}</span>
          <div className="row">
            <Segmented label={t('output')} value={s.output} onChange={(v) => void saveSettings({ output: v })} options={[{ value: 'audio', label: t('outputAudio') }, { value: 'midi', label: t('outputMidi') }]} />
            <button type="button" className="btn" onClick={testTone} data-testid="test-sound">{t('testSound')}</button>
          </div>
          <p className="muted small">{t(s.output === 'midi' ? 'outputMidiHelp' : 'outputAudioHelp')}</p>
        </div>
        {s.output === 'midi' && (
          <div className="grid two">
            <div className="field">
              <label className="label" htmlFor="midi-out">{t('midiOut')}</label>
              <select id="midi-out" value={midi.outputName} onChange={(e) => midi.setOutputName(e.target.value)} data-testid="midi-output-select">
                <option value="auto">{t('auto')}</option>
                {[...new Set(midi.outputs.map((p) => p.name))].map((n) => <option key={n} value={n}>{n}</option>)}
                {midi.outputName !== 'auto' && !midi.outputs.some((p) => p.name === midi.outputName || p.id === midi.outputName) && <option value={midi.outputName}>{t('notConnected', { name: midi.outputName })}</option>}
              </select>
            </div>
            <div className="field">
              <label className="label" htmlFor="midi-ch">{t('channel')}</label>
              <select id="midi-ch" value={s.midiOutChannel} onChange={(e) => void saveSettings({ midiOutChannel: Number(e.target.value) })}>
                {Array.from({ length: 16 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
              </select>
            </div>
            <p className="muted small">{t('midiOutHelp')}</p>
          </div>
        )}
        <div className="field">
          <label className="label" htmlFor="metro-vol">{t('metronomeVolume')}</label>
          <input id="metro-vol" type="range" min={0} max={1} step={0.1} value={s.metronomeVolume} onChange={(e) => void saveSettings({ metronomeVolume: Number(e.target.value) })} />
        </div>
      </section>

      <section className="card" data-testid="settings-display">
        <h2>{t('displayTitle')}</h2>
        <div className="field">
          <span className="label">{t('language')}</span>
          <LanguageSelect />
        </div>
        <div className="field">
          <span className="label">{t('noteNames')}</span>
          <Segmented label={t('noteNames')} testId="naming" value={s.naming} onChange={(v) => void saveSettings({ naming: v })} options={[{ value: 'de', label: t('namingDe') }, { value: 'en', label: t('namingEn') }]} />
          <p className="muted small">{rich(t('namingNote'))}</p>
        </div>
        <label className="small check-row"><input type="checkbox" checked={s.showHands ?? true} onChange={(e) => void saveSettings({ showHands: e.target.checked })} data-testid="show-hands" /> {t('showHands')}</label>
        {(s.showHands ?? true) && (
          <label className="small check-row"><input type="checkbox" checked={s.hands3d ?? true} onChange={(e) => void saveSettings({ hands3d: e.target.checked })} data-testid="hands-3d" /> {t('hands3d')}</label>
        )}
        {(s.showHands ?? true) && <HandToneSetting />}
        <MascotMotionSetting />
      </section>

      <section className="card" data-testid="teacher-section">
        <h2>{t('teacherTitle')}</h2>
        {teacher && !teacher.enabled && (
          <p className="notice-box small">
            {t('teacherOff')}
          </p>
        )}
        <p className="muted small">{t('autoIntro')}</p>
        <label className="small check-row"><input type="checkbox" checked={s.autoReview} onChange={(e) => void saveSettings({ autoReview: e.target.checked })} data-testid="auto-review" /> {t('autoReview')}</label>
        <label className="small check-row"><input type="checkbox" checked={s.autoWeekly} onChange={(e) => void saveSettings({ autoWeekly: e.target.checked })} data-testid="auto-weekly" /> {t('autoWeekly')}</label>
        {teacher?.auto && (
          <p className="muted small" data-testid="auto-status">
            {t('autoToday', { n: teacher.auto.reviewsToday, max: teacher.auto.reviewsPerDay })}
            {teacher.auto.last && <>{t('autoLast', { kind: t(KIND_KEY[teacher.auto.last.kind]), date: formatDate(lang, new Date(teacher.auto.last.at), DATE_TIME) })}
              {t(teacher.auto.last.status === 'running' || teacher.auto.last.status === 'queued' ? 'autoRunning' : teacher.auto.last.status === 'retry' ? 'autoWaiting' : teacher.auto.last.source === 'teacher' ? 'autoByTeacher' : 'autoFromData')}</>}
          </p>
        )}
        {teacher?.auto?.retry && (
          <p className="muted small" data-testid="auto-retry">
            {t('autoRetryAt', { kind: t(KIND_KEY[teacher.auto.retry.kind]), date: formatDate(lang, new Date(teacher.auto.retry.nextRunAt), DATE_TIME), n: teacher.auto.retry.attempts + 1, max: teacher.auto.retry.maxAttempts })}
            {teacher.auto.retry.interim && t('autoInterim')}
          </p>
        )}
        {teacher?.auto?.last?.message && <p className="notice-box small" data-testid="auto-error">{teacher.auto.last.message}</p>}
        <p className="muted small teacher-tech" data-testid="teacher-status">
          {rich(t('teacherRunsOn', { mode: teacher ? t(({ 'api-key': 'modeApiKey', abo: 'modeSubscription', lokal: 'modeLocal', aus: 'modeOff' } as const)[teacher.mode]) : '…' }))}
          {teacher?.enabled && t('model', { model: teacher.model })}
        </p>
      </section>

      <AccountSection />

      <p className="muted small center">{t('footer', { name: state.user.name })}</p>
    </div>
  );
}

/** Language selector; labels in their own language so everyone finds theirs. The note naming follows the language
 * unless the learner had chosen the other one. */
function LanguageSelect() {
  const { state, saveSettings } = useApp();
  const lang = useLang();
  const setLang = useSetLang();
  const choose = (l: Lang) => {
    const patch: { language: Lang; naming?: 'de' | 'en' } = { language: l };
    if (state.settings.naming === defaultNaming(lang)) patch.naming = defaultNaming(l);
    setLang(l);
    void saveSettings(patch);
  };
  return <Segmented label="Sprache / Language" testId="language" value={lang} onChange={(v) => choose(v as Lang)} options={LANGS.map((l) => ({ value: l, label: LANG_NAMES[l] }))} />;
}
