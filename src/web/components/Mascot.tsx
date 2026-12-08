// The Tastentier: a small, friendly creature with piano keys for teeth. It grows with milestones (never with
// minutes) and gains an accessory at every stage.
//
// The drawing is split into groups that the keyframes in mascot/mascot.css move (rig, ears, arms, tail, feet,
// face, eyes, mouth keys, accessories, effects). This component only draws a pose: which move is playing, which
// keys light up and when to blink is decided by mascot/AnimatedMascot.tsx. Without `move` it is the plain static
// figure (Progress shows all stages like that).

import { useId, type CSSProperties, type Ref } from 'react';
import { useT } from '../i18n';
import { MOVES, type EyePose, type MascotExtra, type MascotMotion, type MascotMove, type MouthPose } from '../mascot/moves';
import { mascotMsg } from './components.i18n';

interface Props {
  stage: number;
  size?: number;
  mood?: 'neutral' | 'happy' | 'sleepy';
  title?: string;
  /** the move being played (data-move); omitted = static figure */
  move?: MascotMove;
  /** changes with every new move so its animation starts from the beginning */
  seq?: number;
  motion?: MascotMotion;
  blink?: boolean;
  /** lit mouth keys as pitch classes (C = 0) */
  lit?: ReadonlySet<number>;
  /** beat length and phase for dance moves */
  beatMs?: number;
  beatDelayMs?: number;
  /** a seasonal outfit: a winter cap in December */
  season?: 'winter' | null;
  className?: string;
  testId?: string;
  svgRef?: Ref<SVGSVGElement>;
}

const WHITE_PCS = [0, 2, 4, 5, 7, 9, 11];
const BLACK_KEYS: [number, number][] = [[61, 1], [67.8, 3], [81.5, 6], [88.4, 8], [95.2, 10]];
const KEY_W = 48 / 7;

/** A small eighth note centred on 0,0. */
function Note({ x = 0, y = 0, s = 1 }: { x?: number; y?: number; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <ellipse rx="3.4" ry="2.5" transform="rotate(-20)" className="m-note" />
      <path d="M2.9-1V-12l4.5 2.4" className="m-notestem" />
    </g>
  );
}

const fly = (dx: number, dy: number, delay = 0): CSSProperties => ({ ['--dx' as string]: `${dx}px`, ['--dy' as string]: `${dy}px`, animationDelay: `${delay}ms` });

function Eyes({ pose }: { pose: EyePose }) {
  const y = 58;
  switch (pose) {
    case 'closed':
      return <path d={`M56 ${y}q6 5 12 0M92 ${y}q6 5 12 0`} className="m-line" />;
    case 'happy':
      return <path d={`M56 ${y + 2}q6-8 12 0M92 ${y + 2}q6-8 12 0`} className="m-line" />;
    case 'squint':
      return <path d={`M56 ${y}h12M92 ${y}h12`} className="m-line m-thick" />;
    case 'wink':
      return (
        <>
          <g className="m-pupils"><circle cx="62" cy={y} r="6.5" className="m-eye" /><circle cx="64" cy={y - 2} r="2" className="m-glint" /></g>
          <path d={`M92 ${y + 2}q6-8 12 0`} className="m-line" />
        </>
      );
    case 'big':
      return (
        <g className="m-pupils">
          <circle cx="62" cy={y} r="8.6" className="m-eye" />
          <circle cx="98" cy={y} r="8.6" className="m-eye" />
          <circle cx="65" cy={y - 3} r="3" className="m-glint" />
          <circle cx="101" cy={y - 3} r="3" className="m-glint" />
        </g>
      );
    case 'sad':
      return (
        <>
          <g className="m-pupils">
            <circle cx="62" cy={y + 2} r="5.8" className="m-eye" />
            <circle cx="98" cy={y + 2} r="5.8" className="m-eye" />
            <circle cx="63.6" cy={y} r="1.8" className="m-glint" />
            <circle cx="99.6" cy={y} r="1.8" className="m-glint" />
          </g>
          <path d="M53 49l12-4M107 49l-12-4" className="m-line m-thin" />
        </>
      );
    default:
      return (
        <g className="m-pupils">
          <circle cx="62" cy={y} r="6.5" className="m-eye" />
          <circle cx="98" cy={y} r="6.5" className="m-eye" />
          <circle cx="64" cy={y - 2} r="2" className="m-glint" />
          <circle cx="100" cy={y - 2} r="2" className="m-glint" />
        </g>
      );
  }
}

function Mouth({ pose, lit, clip }: { pose: MouthPose; lit?: ReadonlySet<number>; clip: string }) {
  const h = pose === 'grin' ? 17 : pose === 'open' ? 21 : 14;
  const bh = pose === 'grin' ? 10 : pose === 'open' ? 12 : 8;
  const transform = pose === 'small' ? 'translate(80 76) scale(0.72 0.85) translate(-80 -76)' : pose === 'wobbly' ? 'rotate(-6 80 83)' : undefined;
  return (
    <g className="m-mouth" transform={transform}>
      <clipPath id={clip}><rect x="56" y="76" width="48" height={h} rx="5" /></clipPath>
      <g clipPath={`url(#${clip})`}>
        {WHITE_PCS.map((pc, i) => <rect key={pc} x={56 + i * KEY_W} y="76" width={KEY_W} height={h} className="m-wk" />)}
        {/* key light: an overlay whose opacity changes (lit by played notes, or in a run by the keyframes) */}
        {WHITE_PCS.map((pc, i) => (
          <rect key={`g${pc}`} x={56 + i * KEY_W} y="76" width={KEY_W} height={h} className={`m-glow${lit?.has(pc) ? ' lit' : ''}`} style={{ ['--i' as string]: i }} />
        ))}
        {pose === 'open' && <rect x="56" y={76 + h - 4} width="48" height="4" className="m-throat" />}
      </g>
      {WHITE_PCS.slice(1).map((_, i) => <path key={i} d={`M${56 + (i + 1) * KEY_W} 76v${h}`} className="m-keyline" />)}
      {BLACK_KEYS.map(([x, pc]) => (
        <g key={pc}>
          <rect x={x} y="76" width="4" height={bh} rx="1" className="m-black" />
          <rect x={x} y="76" width="4" height={bh} rx="1" className={`m-glow m-bglow${lit?.has(pc) ? ' lit' : ''}`} />
        </g>
      ))}
      <rect x="56" y="76" width="48" height={h} rx="5" className="m-keys" />
    </g>
  );
}

function Extras({ extras }: { extras: readonly MascotExtra[] }) {
  const has = (e: MascotExtra) => extras.includes(e);
  return (
    <g className="m-fx" aria-hidden="true">
      {has('notes') && (
        <g transform="translate(80 84)">
          {[[-52, -50], [-30, -72], [0, -82], [30, -72], [52, -50], [64, -18]].map(([dx, dy], i) => (
            <g key={i} className="m-fly" style={fly(dx!, dy!, i * 70)}><Note /></g>
          ))}
        </g>
      )}
      {has('stream') && (
        <g transform="translate(104 84)">
          {[0, 1, 2, 3, 4].map((i) => <g key={i} className="m-stream" style={fly(44, -20 + (i % 2) * 14, i * 260)}><Note s={0.9} /></g>)}
        </g>
      )}
      {has('juggle') && (
        <g transform="translate(80 6)">
          {[0, 1, 2].map((i) => <g key={i} className="m-orbit" style={{ animationDelay: `${-i * 333}ms` }}><g transform="translate(0 -14)"><Note s={1.1} /></g></g>)}
        </g>
      )}
      {has('zzz') && (
        <g className="m-zzz">
          {[[112, 34, 9], [122, 22, 11], [134, 8, 13]].map(([x, y, s], i) => <text key={i} x={x} y={y} fontSize={s} style={{ animationDelay: `${i * 600}ms` }}>z</text>)}
        </g>
      )}
      {has('question') && <text x="20" y="34" className="m-glyph m-pop">?</text>}
      {has('bang') && <text x="22" y="34" className="m-glyph m-pop">!</text>}
      {has('sweat') && <path d="M118 36c3 4 4 7 1 9s-6-1-4-4z" className="m-sweat" />}
      {has('cloud') && (
        <g className="m-cloud">
          <path d="M58 -6a9 9 0 0 1 14-8a11 11 0 0 1 20 2a8 8 0 0 1 4 15H60a8 8 0 0 1-2-9z" className="m-cloudbody" />
          {[66, 76, 86].map((x, i) => <path key={x} d={`M${x} 8l-2 6`} className="m-rain" style={{ animationDelay: `${i * 180}ms` }} />)}
        </g>
      )}
      {has('sparkles') && (
        <g>
          {[[18, 40, 1], [144, 52, 0.8], [26, 118, 0.7], [140, 112, 1]].map(([x, y, s], i) => (
            <g key={i} transform={`translate(${x} ${y}) scale(${s})`}>
              <path d="M0-8 2 -2 8 0 2 2 0 8-2 2-8 0-2-2z" className="m-spark" style={{ animationDelay: `${i * 160}ms` }} />
            </g>
          ))}
        </g>
      )}
      {has('fireworks') && (
        <g>
          {[[22, 18, '#d9534a'], [138, 24, '#e0a23a'], [80, -12, '#6fbfb7']].map(([x, y, c], i) => (
            <g key={i} transform={`translate(${x} ${y})`}>
              <g className="m-burst" style={{ animationDelay: `${i * 350}ms`, stroke: c as string }}>
                {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => <path key={a} d="M0-5v-7" transform={`rotate(${a})`} />)}
              </g>
            </g>
          ))}
        </g>
      )}
      {has('count') && (
        <g transform="translate(80 -16)">
          <circle r="10" className="m-badge" />
          {[1, 2, 3, 4].map((n) => <text key={n} y="4.5" className="m-count" style={{ ['--n' as string]: n - 1 }}>{n}</text>)}
        </g>
      )}
      {has('blush') && (
        <g className="m-blushfx">
          <ellipse cx="50" cy="70" rx="8" ry="4.6" className="m-cheek" />
          <ellipse cx="110" cy="70" rx="8" ry="4.6" className="m-cheek" />
          <path d="M45 68l2 3M50 68l2 3M55 68l2 3M105 68l2 3M110 68l2 3M115 68l2 3" className="m-blushline" />
        </g>
      )}
      {has('bigNote') && (
        <g className="m-bignote">
          <ellipse cx="72" cy="104" rx="20" ry="14" transform="rotate(-20 72 104)" className="m-note" />
          <path d="M88 98V30l26 12v14l-20-9v51" className="m-note" />
        </g>
      )}
      {has('drum') && <path d="M58 96l-6-3M102 96l6-3M56 108h-7M104 108h7" className="m-tap" />}
    </g>
  );
}

export function Mascot({ stage, size = 140, mood = 'neutral', title, move, seq = 0, motion, blink, lit, beatMs, beatDelayMs, season, className, testId, svgRef }: Props) {
  const s = Math.max(0, Math.min(5, stage));
  // the body grows a little with every stage
  const scale = 0.82 + s * 0.036;
  const t = useT(mascotMsg);
  const clip = `mk${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const def = move ? MOVES[move] : undefined;
  const resting = !move || move === 'idle';
  const eyes: EyePose = !resting ? def!.eyes : mood === 'sleepy' ? 'closed' : 'open';
  const mouth: MouthPose = !resting ? def!.mouth : mood === 'happy' ? 'grin' : 'smile';
  const extras: readonly MascotExtra[] = (def && 'extras' in def ? def.extras : undefined) ?? [];
  const has = (e: MascotExtra) => extras.includes(e);
  const style = beatMs ? ({ ['--beat' as string]: `${Math.round(beatMs)}ms`, ['--beat-delay' as string]: `${Math.round(beatDelayMs ?? 0)}ms` } as CSSProperties) : undefined;
  const newest = (n: number) => (n === s ? ' m-acc-new' : '');
  return (
    <svg
      ref={svgRef}
      className={`mascot${className ? ` ${className}` : ''}`} width={size} height={size} viewBox="0 0 160 160" role="img"
      aria-label={title ?? t('label', { n: s + 1 })} data-stage={s} data-move={move} data-motion={motion} data-blink={blink ? '1' : undefined} data-testid={testId}
      style={style}
    >
      <ellipse cx="80" cy="146" rx={44 * scale} ry="6" className="m-shadow" />
      <g className="m-rig" key={seq}>
        <g className="m-breath">
          <g transform={`translate(80 142) scale(${scale}) translate(-80 -142)`}>
            {/* tail with key stripes */}
            <g className="m-tailg">
              <path d="M118 118c22 2 30-14 22-28" className="m-outline" fill="none" strokeWidth="9" strokeLinecap="round" />
              <path d="M118 118c22 2 30-14 22-28" className="m-tail" fill="none" strokeWidth="6" strokeLinecap="round" strokeDasharray="5 5" />
            </g>
            {/* scarf (stage 3+) sits behind the head */}
            {s >= 3 && <path d="M47 96c-8 10-10 22-6 34l11-3c-2-9-1-17 4-24z" className="m-scarf m-scarftail" />}
            {/* ears */}
            <g className="m-earl">
              <path d="M42 46 36 14l27 16z" className="m-body" />
              <path d="M45 38 42 22l13 8z" className="m-ear" />
            </g>
            <g className="m-earr">
              <path d="M118 46l6-32-27 16z" className="m-body" />
              <path d="M115 38l3-16-13 8z" className="m-ear" />
            </g>
            {/* body */}
            <path d="M80 24c33 0 50 24 50 58 0 36-18 60-50 60s-50-24-50-60c0-34 17-58 50-58z" className="m-body" />
            <ellipse cx="80" cy="104" rx="31" ry="30" className="m-belly" />
            {/* feet */}
            <ellipse cx="60" cy="140" rx="13" ry="6" className="m-foot m-footl" />
            <ellipse cx="100" cy="140" rx="13" ry="6" className="m-foot m-footr" />
            {/* face */}
            <g className="m-face">
              <g className="m-eyes"><Eyes pose={eyes} /></g>
              <ellipse cx="50" cy="70" rx="6" ry="3.5" className="m-cheek" />
              <ellipse cx="110" cy="70" rx="6" ry="3.5" className="m-cheek" />
              <path d="M76 66h8l-4 4z" className="m-eye" />
              {/* the smile: an octave of keys */}
              <Mouth pose={mouth} lit={lit} clip={clip} />
              {has('glasses') && <path d="M52 58a10 10 0 1 0 20 0a10 10 0 1 0-20 0M88 58a10 10 0 1 0 20 0a10 10 0 1 0-20 0M72 57q8-4 16 0" className="m-glasses" />}
            </g>
            {/* stage 3: scarf */}
            {s >= 3 && (
              <g className={`m-acc m-scarfg${newest(3)}`}>
                <path d="M44 88c22 12 50 12 72 0l3 9c-24 13-54 13-78 0z" className="m-scarf" />
                <path d="M58 94l-1 9M72 98v9M88 98v9M102 94l1 9" className="m-scarfline" />
              </g>
            )}
            {/* stage 1: bow tie */}
            {s >= 1 && s < 3 && (
              <g className={`m-acc m-accent m-bow${newest(1)}${newest(2)}`}>
                <path d="M80 98 66 91v14zM80 98l14-7v14z" />
                <circle cx="80" cy="98" r="3.5" />
              </g>
            )}
            {/* arms; the right one holds the sheet (stage 2), a baton or shows a thumb */}
            <g className="m-arml">
              <path d="M34 98c-9 4-11 14-6 20" className="m-arm" />
              <circle cx="28.4" cy="118.6" r="4.4" className="m-hand" />
              {has('watch') && <g><rect x="25" y="109" width="9" height="6" rx="1.5" className="m-strap" /><circle cx="29.5" cy="112" r="4.2" className="m-watch" /><path d="M29.5 109.6v2.4h1.8" className="m-watchhand" /></g>}
              {has('mug') && (
                <g className="m-mugg">
                  <rect x="16" y="110" width="13" height="13" rx="2.5" className="m-mug" />
                  <path d="M16 113h-3a3 3 0 0 0 0 6h3" className="m-mughandle" />
                  <path d="M20 106c-2-3 2-4 0-7M25 106c-2-3 2-4 0-7" className="m-steam" />
                </g>
              )}
            </g>
            <g className="m-armr">
              <path d="M126 98c9 4 11 14 6 20" className="m-arm" />
              <circle cx="131.6" cy="118.6" r="4.4" className="m-hand" />
              {s >= 2 && (
                <g transform="rotate(-10 132 112)" className={`m-acc m-sheetg${newest(2)}`}>
                  <rect x="120" y="98" width="24" height="30" rx="2" className="m-sheet" />
                  <path d="M124 106h16M124 111h16M124 116h16" className="m-sheetline" />
                  <circle cx="129" cy="119" r="2.4" className="m-eye" />
                  <path d="M131.2 119v-9l6-1.5v8" className="m-line" strokeWidth="1.4" />
                  <circle cx="135" cy="116.5" r="2.4" className="m-eye" />
                </g>
              )}
              {has('baton') && <path d="M132 118l18-20" className="m-baton" />}
              {has('thumb') && <ellipse cx="133.6" cy="112.4" rx="2.6" ry="4.6" className="m-hand" />}
            </g>
            {/* stage 4: top hat */}
            {s >= 4 && (
              <g className={`m-acc m-hatg${newest(4)}`}>
                <rect x="60" y="2" width="40" height="24" rx="3" className="m-hat" />
                <rect x="60" y="17" width="40" height="5" className="m-accent" />
                <rect x="50" y="24" width="60" height="6" rx="3" className="m-hat" />
                {season === 'winter' && <path d="M58 24c4-4 10-4 14 0M90 24c4-4 10-4 14 0" className="m-snowcap" />}
              </g>
            )}
            {season === 'winter' && s < 4 && !has('nightcap') && (
              <g className="m-wintercap">
                <path d="M54 30c4-18 22-28 40-22 10 4 16 12 18 26-18-6-38-8-58-4z" className="m-capred" />
                <path d="M54 30c18-5 40-4 58 4" className="m-captrim" />
                <circle cx="96" cy="4" r="5" className="m-pompom" />
              </g>
            )}
            {has('nightcap') && (
              <g className="m-nightcap">
                <path d="M52 32c2-16 18-26 38-24 16 2 26 14 42 28-6 2-12-1-16-4 2 4 0 6-4 6C94 30 72 28 52 32z" className="m-capblue" />
                <circle cx="134" cy="38" r="5" className="m-pompom" />
              </g>
            )}
            {/* stage 5: star */}
            {s >= 5 && <path d="M126 20l3.2 7 7.6.8-5.7 5.1 1.7 7.5-6.8-3.9-6.8 3.9 1.7-7.5-5.7-5.1 7.6-.8z" className={`m-star m-acc m-starg${newest(5)}`} />}
            <Extras extras={extras} />
          </g>
        </g>
      </g>
    </svg>
  );
}
