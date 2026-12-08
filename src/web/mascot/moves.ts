// The Tastentier's repertoire: every move it knows, which reactions use which moves, and the pure logic that picks
// a move for an event (variants, no immediate repeats, cooldowns, stage-gated moves, quiet mode while playing).
// No React and no DOM here, so the whole decision logic is unit-tested (tests/unit/mascot.test.ts).
// The drawing lives in components/Mascot.tsx, the keyframes in mascot.css.

export type MascotMotion = 'full' | 'reduced' | 'off';

export type EyePose = 'open' | 'closed' | 'happy' | 'big' | 'wink' | 'sad' | 'squint';
export type MouthPose = 'smile' | 'grin' | 'open' | 'small' | 'wobbly';
/** Small props and effects that only exist while a move needs them. */
export type MascotExtra =
  | 'notes' | 'zzz' | 'question' | 'baton' | 'glasses' | 'mug' | 'nightcap' | 'cloud' | 'bigNote' | 'watch' | 'sparkles'
  | 'fireworks' | 'count' | 'blush' | 'sweat' | 'juggle' | 'stream' | 'thumb' | 'bang' | 'drum';

export type MoveKind =
  /** loops until something else happens */
  | 'ambient'
  /** loops in time with the beat (`--beat`) */
  | 'beat'
  /** a short gesture */
  | 'small'
  /** a whole-body move; rate-limited so the mascot does not jump around all the time */
  | 'big'
  /** tiny idle behaviour between reactions */
  | 'idle';

export type MoveCategory = 'basic' | 'joy' | 'dance' | 'hello' | 'think' | 'comfort' | 'sleep' | 'milestone' | 'outfit' | 'idle';

export interface MoveDef {
  kind: MoveKind;
  category: MoveCategory;
  /** length of one performance; 0 for loops */
  ms: number;
  eyes: EyePose;
  mouth: MouthPose;
  extras?: MascotExtra[];
  /** needs the accessory of that stage (sheet 2, scarf 3, top hat 4, star 5) */
  minStage?: number;
  /** calm enough to run while the learner is playing */
  subtle?: boolean;
}

export const MOVES = {
  idle: { kind: 'ambient', category: 'basic', ms: 0, eyes: 'open', mouth: 'smile' },
  // joy
  hop: { kind: 'small', category: 'joy', ms: 800, eyes: 'happy', mouth: 'grin' },
  celebrate: { kind: 'big', category: 'joy', ms: 2000, eyes: 'happy', mouth: 'grin', extras: ['notes'] },
  backflip: { kind: 'big', category: 'joy', ms: 1500, eyes: 'happy', mouth: 'grin' },
  spin: { kind: 'big', category: 'joy', ms: 1300, eyes: 'happy', mouth: 'grin' },
  juggle: { kind: 'big', category: 'joy', ms: 2400, eyes: 'open', mouth: 'grin', extras: ['juggle'] },
  cheer: { kind: 'big', category: 'joy', ms: 1600, eyes: 'happy', mouth: 'grin' },
  clap: { kind: 'small', category: 'joy', ms: 1400, eyes: 'happy', mouth: 'grin' },
  thumbsUp: { kind: 'small', category: 'joy', ms: 1500, eyes: 'wink', mouth: 'smile', extras: ['thumb'] },
  highFive: { kind: 'small', category: 'joy', ms: 1300, eyes: 'happy', mouth: 'grin' },
  flex: { kind: 'big', category: 'joy', ms: 1800, eyes: 'squint', mouth: 'grin' },
  blush: { kind: 'small', category: 'joy', ms: 1600, eyes: 'happy', mouth: 'smile', extras: ['blush'] },
  sneeze: { kind: 'small', category: 'joy', ms: 1700, eyes: 'closed', mouth: 'open', extras: ['notes'] },
  // dance (in time with the beat)
  dance: { kind: 'beat', category: 'dance', ms: 0, eyes: 'happy', mouth: 'grin' },
  slowSway: { kind: 'beat', category: 'dance', ms: 0, eyes: 'squint', mouth: 'smile' },
  headbang: { kind: 'beat', category: 'dance', ms: 0, eyes: 'closed', mouth: 'grin' },
  shuffle: { kind: 'beat', category: 'dance', ms: 0, eyes: 'open', mouth: 'grin' },
  tailMetronome: { kind: 'beat', category: 'dance', ms: 0, eyes: 'open', mouth: 'smile', subtle: true },
  earFlop: { kind: 'beat', category: 'dance', ms: 0, eyes: 'happy', mouth: 'smile' },
  conductor: { kind: 'beat', category: 'dance', ms: 0, eyes: 'squint', mouth: 'smile', extras: ['baton'] },
  airPiano: { kind: 'beat', category: 'dance', ms: 0, eyes: 'open', mouth: 'grin' },
  countAlong: { kind: 'beat', category: 'dance', ms: 0, eyes: 'open', mouth: 'open', extras: ['count'] },
  // hello
  wave: { kind: 'small', category: 'hello', ms: 1800, eyes: 'open', mouth: 'grin' },
  wink: { kind: 'small', category: 'hello', ms: 900, eyes: 'wink', mouth: 'smile' },
  peekaboo: { kind: 'small', category: 'hello', ms: 2200, eyes: 'big', mouth: 'grin', extras: ['bigNote'] },
  morningCoffee: { kind: 'small', category: 'hello', ms: 2600, eyes: 'squint', mouth: 'smile', extras: ['mug'] },
  eveningPajama: { kind: 'small', category: 'hello', ms: 2600, eyes: 'squint', mouth: 'small', extras: ['nightcap'] },
  fireworks: { kind: 'big', category: 'hello', ms: 2600, eyes: 'big', mouth: 'grin', extras: ['fireworks'] },
  // thinking
  think: { kind: 'small', category: 'think', ms: 2000, eyes: 'open', mouth: 'small', extras: ['question'] },
  readSheet: { kind: 'small', category: 'think', ms: 2600, eyes: 'open', mouth: 'small', extras: ['glasses'], minStage: 2 },
  shrug: { kind: 'small', category: 'think', ms: 1400, eyes: 'open', mouth: 'wobbly' },
  // comfort after a mistake – gentle, never shaming
  encourage: { kind: 'small', category: 'comfort', ms: 1600, eyes: 'happy', mouth: 'smile' },
  sad: { kind: 'small', category: 'comfort', ms: 1700, eyes: 'sad', mouth: 'wobbly' },
  tripRecover: { kind: 'small', category: 'comfort', ms: 2000, eyes: 'big', mouth: 'grin', extras: ['sweat'] },
  facepalm: { kind: 'small', category: 'comfort', ms: 1800, eyes: 'closed', mouth: 'wobbly' },
  hideEyes: { kind: 'small', category: 'comfort', ms: 2000, eyes: 'closed', mouth: 'small' },
  rainCloud: { kind: 'small', category: 'comfort', ms: 2600, eyes: 'sad', mouth: 'wobbly', extras: ['cloud'] },
  // sleep
  sleepy: { kind: 'ambient', category: 'sleep', ms: 0, eyes: 'closed', mouth: 'small', extras: ['zzz'] },
  yawn: { kind: 'small', category: 'sleep', ms: 1800, eyes: 'closed', mouth: 'open' },
  stretch: { kind: 'small', category: 'sleep', ms: 1800, eyes: 'closed', mouth: 'grin' },
  wakeStartled: { kind: 'small', category: 'sleep', ms: 1100, eyes: 'big', mouth: 'open', extras: ['bang'] },
  // milestones
  surprised: { kind: 'small', category: 'milestone', ms: 1000, eyes: 'big', mouth: 'open', extras: ['bang'] },
  fanfare: { kind: 'big', category: 'milestone', ms: 2200, eyes: 'squint', mouth: 'open', extras: ['stream'] },
  levelUp: { kind: 'big', category: 'milestone', ms: 2400, eyes: 'happy', mouth: 'grin', extras: ['sparkles'] },
  drumroll: { kind: 'ambient', category: 'milestone', ms: 0, eyes: 'squint', mouth: 'small', extras: ['drum'] },
  // the accessories join in
  sparkle: { kind: 'small', category: 'outfit', ms: 1800, eyes: 'happy', mouth: 'smile', extras: ['sparkles'], minStage: 5 },
  hatTip: { kind: 'small', category: 'outfit', ms: 1600, eyes: 'wink', mouth: 'smile', minStage: 4 },
  scarfFlutter: { kind: 'small', category: 'outfit', ms: 2200, eyes: 'squint', mouth: 'smile', minStage: 3 },
  // idle micro-behaviour
  lookAround: { kind: 'idle', category: 'idle', ms: 1800, eyes: 'open', mouth: 'smile' },
  scratchEar: { kind: 'idle', category: 'idle', ms: 1600, eyes: 'squint', mouth: 'smile' },
  checkWatch: { kind: 'idle', category: 'idle', ms: 2200, eyes: 'open', mouth: 'small', extras: ['watch'] },
  tailPlay: { kind: 'idle', category: 'idle', ms: 2200, eyes: 'happy', mouth: 'grin' },
  earTwitch: { kind: 'idle', category: 'idle', ms: 600, eyes: 'open', mouth: 'smile' },
  tailWag: { kind: 'idle', category: 'idle', ms: 1000, eyes: 'open', mouth: 'smile' },
} as const satisfies Record<string, MoveDef>;

export type MascotMove = keyof typeof MOVES;
export const MOVE_NAMES = Object.keys(MOVES) as MascotMove[];

export function moveDef(m: MascotMove): MoveDef {
  return MOVES[m];
}

/** Idle behaviour shown now and then while nothing else happens. */
export const IDLE_MOVES: MascotMove[] = MOVE_NAMES.filter((m) => MOVES[m].kind === 'idle' && m !== 'checkWatch');

// ------------------------------------------------------------------------------------------------ reactions

export type MascotEvent =
  | 'greet' | 'welcomeBack' | 'cleanRun' | 'goodRun' | 'nearMiss' | 'mistakes' | 'rough' | 'star' | 'milestone' | 'stageUp'
  | 'planDone' | 'goalReached' | 'praise' | 'idleLong' | 'tip' | 'waiting' | 'listening' | 'playing';

/** One step of a reaction; `ms` overrides the move's length (loops need it inside a sequence). */
export interface Step {
  move: MascotMove;
  ms?: number;
}
type StepSpec = MascotMove | [MascotMove, number];

interface ReactionDef {
  /** sequences to choose from; the first one is the signature version, shown the first time */
  variants: StepSpec[][];
  /** a running reaction is only interrupted by one with at least the same priority */
  priority: number;
  /** the same event is ignored for this long */
  cooldownMs: number;
  /** number of speech-bubble lines (`<event>0` … in mascot.i18n.ts) */
  lines: number;
  /** allowed while an attempt runs (only calm moves) */
  subtle?: boolean;
  /** used when every variant is blocked by the big-move cooldown */
  fallback?: MascotEvent;
}

export const REACTIONS: Record<MascotEvent, ReactionDef> = {
  greet: { variants: [['wave'], ['wink', 'wave'], ['peekaboo'], ['hop', 'wave'], ['hatTip'], ['scarfFlutter']], priority: 2, cooldownMs: 0, lines: 5 },
  welcomeBack: {
    variants: [
      [['sleepy', 2400], 'wakeStartled', 'wave'],
      [['sleepy', 2400], 'yawn', 'stretch', 'wave'],
      ['rainCloud', 'shrug', 'hop'],
    ],
    priority: 3, cooldownMs: 0, lines: 4,
  },
  cleanRun: { variants: [['celebrate'], ['backflip'], ['spin'], ['juggle'], ['cheer'], ['celebrate', 'wink']], priority: 5, cooldownMs: 0, lines: 6, fallback: 'goodRun' },
  goodRun: { variants: [['hop'], ['thumbsUp'], ['clap'], ['highFive'], ['wink'], ['blush']], priority: 4, cooldownMs: 0, lines: 5 },
  nearMiss: { variants: [['encourage'], ['thumbsUp'], ['shrug', 'encourage'], ['think', 'encourage']], priority: 3, cooldownMs: 0, lines: 5 },
  mistakes: { variants: [['encourage'], ['tripRecover'], ['facepalm', 'encourage'], ['shrug', 'encourage']], priority: 3, cooldownMs: 0, lines: 5 },
  rough: { variants: [['sad', 'encourage'], ['hideEyes', 'encourage'], ['tripRecover', 'encourage'], ['facepalm', 'thumbsUp']], priority: 3, cooldownMs: 0, lines: 5 },
  star: { variants: [['surprised', 'celebrate'], ['surprised', 'fanfare'], ['surprised', 'flex'], ['blush', 'juggle']], priority: 7, cooldownMs: 0, lines: 4 },
  milestone: { variants: [['surprised', 'fanfare'], ['surprised', 'celebrate'], ['surprised', 'backflip']], priority: 8, cooldownMs: 0, lines: 4 },
  stageUp: { variants: [['surprised', 'levelUp']], priority: 9, cooldownMs: 0, lines: 3 },
  planDone: { variants: [['celebrate'], [['dance', 3200]], ['flex'], ['juggle'], ['cheer']], priority: 6, cooldownMs: 0, lines: 4, fallback: 'goodRun' },
  goalReached: { variants: [['flex'], ['fanfare'], ['cheer'], ['backflip']], priority: 6, cooldownMs: 0, lines: 3, fallback: 'goodRun' },
  praise: {
    variants: [['blush'], ['wink'], ['hop'], ['tailPlay'], ['sneeze'], ['spin'], ['hatTip'], ['sparkle'], ['scarfFlutter'], ['highFive']],
    priority: 1, cooldownMs: 700, lines: 5,
  },
  idleLong: { variants: [['checkWatch'], ['yawn'], ['readSheet'], ['tailPlay'], ['lookAround']], priority: 0, cooldownMs: 120_000, lines: 0 },
  tip: { variants: [['readSheet'], ['think']], priority: 2, cooldownMs: 30_000, lines: 0 },
  waiting: { variants: [['drumroll']], priority: 2, cooldownMs: 0, lines: 0 },
  listening: { variants: [['dance'], ['conductor'], ['earFlop'], ['countAlong'], ['airPiano'], ['shuffle'], ['tailMetronome']], priority: 2, cooldownMs: 0, lines: 0 },
  playing: { variants: [['tailMetronome']], priority: 2, cooldownMs: 0, lines: 0, subtle: true },
};

export const EVENT_NAMES = Object.keys(REACTIONS) as MascotEvent[];

/** No two whole-body moves within this time (a milestone or more important may still interrupt). */
export const BIG_MOVE_COOLDOWN_MS = 6000;

export interface ReactContext {
  now: number;
  stage: number;
  motion: MascotMotion;
  /** an attempt is running: only calm moves */
  subtle?: boolean;
  /** local date and time, for morning, evening and the turn of the year */
  date?: Date;
  /** tempo of the music the mascot listens to */
  bpm?: number;
}

export interface Plan {
  event: MascotEvent;
  steps: Step[];
  priority: number;
  /** i18n key of the speech line, or null */
  speech: string | null;
}

const toStep = (s: StepSpec): Step => (Array.isArray(s) ? { move: s[0], ms: s[1] } : { move: s });

/** Which variants an event offers in this context (stage, time of day, tempo). */
export function variantsFor(event: MascotEvent, ctx: Pick<ReactContext, 'stage' | 'date' | 'bpm'>): Step[][] {
  let specs = REACTIONS[event].variants;
  if (event === 'greet' && ctx.date) {
    const h = ctx.date.getHours();
    const md = `${ctx.date.getMonth() + 1}-${ctx.date.getDate()}`;
    // the turn of the year gets fireworks first; mornings bring a coffee mug, late evenings a nightcap
    if (md === '12-31' || md === '1-1') specs = [['fireworks'], ...specs];
    else if (h >= 5 && h < 10) specs = [...specs, ['morningCoffee']];
    else if (h >= 20 || h < 4) specs = [...specs, ['eveningPajama']];
  }
  if (event === 'listening' && ctx.bpm !== undefined) {
    if (ctx.bpm < 72) specs = [['slowSway'], ['conductor'], ['tailMetronome'], ['earFlop']];
    else if (ctx.bpm > 132) specs = [['headbang'], ['airPiano'], ['shuffle'], ['dance']];
  }
  return specs.map((v) => v.map(toStep)).filter((v) => v.every((s) => (MOVES[s.move] as MoveDef).minStage === undefined || ctx.stage >= (MOVES[s.move] as MoveDef).minStage!));
}

const isBig = (v: Step[]) => v.some((s) => MOVES[s.move].kind === 'big');
const key = (v: Step[]) => v.map((s) => s.move).join('+');

/**
 * Picks the moves for an event. One director serves the whole app so variety survives page changes:
 * the first reaction to an event is its signature variant, later ones are random without immediate repeats.
 */
export class MascotDirector {
  private lastVariant = new Map<MascotEvent, string>();
  private lastSpeech = new Map<MascotEvent, number>();
  private lastEventAt = new Map<MascotEvent, number>();
  private lastBigAt = -Infinity;
  private lastFirstMove: MascotMove | null = null;

  constructor(private rng: () => number = Math.random) {}

  plan(event: MascotEvent, ctx: ReactContext, depth = 0): Plan | null {
    if (ctx.motion === 'off') return null;
    const def = REACTIONS[event];
    if (ctx.subtle && !def.subtle) return null;
    const lastAt = this.lastEventAt.get(event);
    if (lastAt !== undefined && def.cooldownMs > 0 && ctx.now - lastAt < def.cooldownMs) return null;
    let variants = variantsFor(event, ctx);
    if (!variants.length) return null;
    // whole-body moves are rate-limited; milestones and more important events (priority ≥ 7) are not
    if (def.priority < 7 && ctx.now - this.lastBigAt < BIG_MOVE_COOLDOWN_MS) {
      const calm = variants.filter((v) => !isBig(v));
      if (!calm.length) return def.fallback && depth < 2 ? this.plan(def.fallback, ctx, depth + 1) : null;
      variants = calm;
    }
    let chosen: Step[];
    const seen = this.lastVariant.has(event);
    if (!seen) chosen = variants[0]!;
    else {
      const last = this.lastVariant.get(event);
      let pool = variants.filter((v) => key(v) !== last);
      // also avoid starting with the move that was just shown (e.g. two waves in a row from different events)
      const fresh = pool.filter((v) => v[0]!.move !== this.lastFirstMove);
      if (fresh.length) pool = fresh;
      if (!pool.length) pool = variants;
      chosen = pool[Math.floor(this.rng() * pool.length) % pool.length]!;
    }
    this.lastVariant.set(event, key(chosen));
    this.lastEventAt.set(event, ctx.now);
    this.lastFirstMove = chosen[0]!.move;
    if (isBig(chosen)) this.lastBigAt = ctx.now;
    return { event, steps: chosen, priority: def.priority, speech: this.speech(event) };
  }

  private speech(event: MascotEvent): string | null {
    const n = REACTIONS[event].lines;
    if (!n) return null;
    const last = this.lastSpeech.get(event);
    let i = Math.floor(this.rng() * n) % n;
    if (n > 1 && i === last) i = (i + 1) % n;
    this.lastSpeech.set(event, i);
    return `${event}${i}`;
  }

  /** An idle behaviour, never the same one twice in a row. */
  idle(): MascotMove {
    const pool = IDLE_MOVES.filter((m) => m !== this.lastFirstMove);
    const m = pool[Math.floor(this.rng() * pool.length) % pool.length]!;
    this.lastFirstMove = m;
    return m;
  }
}

/** The one director of the app. */
export const director = new MascotDirector();

// ------------------------------------------------------------------------------------------------ player

export interface PlayerState {
  move: MascotMove;
  /** the reaction being shown, null while idle or in an ambient loop */
  event: MascotEvent | null;
  speech: string | null;
  /** increases with every new move, so the same move can restart its animation */
  seq: number;
}

/**
 * Plays plans step by step. Pure: the caller supplies the time and calls `advance()` at `nextDeadline()`.
 * An ambient loop (dancing to a demo, the tail ticking while the learner plays, sleeping) is what the mascot
 * returns to after a reaction.
 */
export class MascotPlayer {
  state: PlayerState = { move: 'idle', event: null, speech: null, seq: 0 };
  private queue: Step[] = [];
  private until = Infinity;
  private priority = -1;
  private ambient: { move: MascotMove; event: MascotEvent } | null = null;

  constructor(private readonly director: MascotDirector) {}

  /** React to an event; false when nothing changes (off, cooldown, lower priority than what is running). */
  trigger(event: MascotEvent, ctx: ReactContext): boolean {
    if (this.busy(ctx.now) && REACTIONS[event].priority < this.priority) return false;
    const plan = this.director.plan(event, ctx);
    if (!plan) return false;
    const def = REACTIONS[event];
    // loops started through an event (waiting, listening, playing) become the ambient state
    if (plan.steps.length === 1 && plan.steps[0]!.ms === undefined && MOVES[plan.steps[0]!.move].ms === 0) {
      this.ambient = { move: plan.steps[0]!.move, event };
      this.queue = [];
      this.priority = -1;
      this.until = Infinity;
      this.set(plan.steps[0]!.move, event, plan.speech);
      return true;
    }
    this.priority = def.priority;
    this.queue = plan.steps.slice(1);
    this.start(plan.steps[0]!, ctx.now, event, plan.speech);
    return true;
  }

  /** Play moves directly (gallery). */
  play(steps: Step[], now: number): void {
    this.priority = 10;
    this.queue = steps.slice(1);
    this.start(steps[0]!, now, null, null);
  }

  /** Small idle behaviour; only when nothing else is going on. */
  idle(move: MascotMove, now: number): boolean {
    if (this.busy(now) || this.ambient || this.state.move !== 'idle') return false;
    this.priority = -1;
    this.queue = [];
    this.start({ move }, now, null, null);
    return true;
  }

  /** Stop an ambient loop (e.g. the demo ended); a running reaction finishes first. */
  stopAmbient(event?: MascotEvent): void {
    if (!this.ambient || (event && this.ambient.event !== event)) return;
    this.ambient = null;
    if (this.until === Infinity) this.set('idle', null, null);
  }

  /** Everything back to rest. */
  reset(): void {
    this.ambient = null;
    this.queue = [];
    this.until = Infinity;
    this.priority = -1;
    this.set('idle', null, null);
  }

  busy(now: number): boolean {
    return this.until !== Infinity && now < this.until;
  }

  nextDeadline(): number | null {
    return this.until === Infinity ? null : this.until;
  }

  /** Move on when the current step is over; true when the state changed. */
  advance(now: number): boolean {
    if (this.until === Infinity || now < this.until) return false;
    const next = this.queue.shift();
    if (next) {
      this.start(next, now, this.state.event, this.state.speech);
      return true;
    }
    this.until = Infinity;
    this.priority = -1;
    if (this.ambient) this.set(this.ambient.move, this.ambient.event, null);
    else this.set('idle', null, null);
    return true;
  }

  private start(step: Step, now: number, event: MascotEvent | null, speech: string | null) {
    const ms = step.ms ?? MOVES[step.move].ms;
    this.until = ms > 0 ? now + ms : Infinity;
    this.set(step.move, event, speech);
  }

  private set(move: MascotMove, event: MascotEvent | null, speech: string | null) {
    this.state = { move, event, speech, seq: this.state.seq + 1 };
  }
}

// ------------------------------------------------------------------------------------------------ mapping

/** What the setting and the operating system allow together. */
export function effectiveMotion(setting: MascotMotion | undefined, prefersReducedMotion: boolean): MascotMotion {
  if (setting === 'off') return 'off';
  if (setting === 'reduced' || prefersReducedMotion) return 'reduced';
  return 'full';
}

export interface PracticeSummary {
  mode: 'play' | 'learn';
  clean: boolean;
  /** the whole piece with both hands, not an excerpt */
  full: boolean;
  /** share of notes hit (0–1) */
  accuracy: number;
  /** learn mode: reached the end */
  finished?: boolean;
  /** events of the attempt outcome (star1, ladderUp, …) */
  events?: string[];
}

/** The reaction to a practice result (play or learn mode); null when the run was cancelled. */
export function practiceEvent(s: PracticeSummary): MascotEvent | null {
  const ev = s.events ?? [];
  if (ev.some((e) => /^star[123]$/.test(e))) return 'star';
  if (s.mode === 'learn') {
    if (!s.finished) return null;
    return s.clean ? 'goodRun' : s.accuracy >= 0.7 ? 'nearMiss' : 'mistakes';
  }
  if (s.clean) return s.full || ev.includes('ladderUp') || ev.includes('passageReady') ? 'cleanRun' : 'goodRun';
  return scoreEvent(s.accuracy);
}

/** The reaction to a share of right answers, notes or beats (trainers, unclean runs). */
export function scoreEvent(ratio: number, opts: { clean?: boolean } = {}): MascotEvent {
  if (opts.clean || ratio >= 0.95) return 'cleanRun';
  if (ratio >= 0.85) return 'goodRun';
  if (ratio >= 0.7) return 'nearMiss';
  if (ratio >= 0.45) return 'mistakes';
  return 'rough';
}

export interface TodayContext {
  /** today and the latest practised day before today (YYYY-MM-DD) */
  today: string;
  lastPracticeBefore: string | null;
  practisedToday: boolean;
  /** the day the greeting was last shown (localStorage) */
  greetedOn: string | null;
}

/** Days after which the mascot has fallen asleep and needs waking. */
export const SLEEPY_AFTER_DAYS = 3;

/** How the mascot greets on Today: once a day, sleepy after a long break. */
export function todayGreeting(ctx: TodayContext): MascotEvent | null {
  if (ctx.greetedOn === ctx.today) return null;
  if (!ctx.practisedToday && ctx.lastPracticeBefore) {
    const days = Math.round((Date.parse(ctx.today) - Date.parse(ctx.lastPracticeBefore)) / 86_400_000);
    if (days >= SLEEPY_AFTER_DAYS) return 'welcomeBack';
  }
  return 'greet';
}

/** Index 0–11 of the mouth key for a MIDI pitch (C = 0). */
export function mouthKey(pitch: number): number {
  return ((pitch % 12) + 12) % 12;
}
