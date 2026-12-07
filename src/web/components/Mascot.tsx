// The Tastentier: a small, friendly creature with piano keys for teeth. It grows with
// milestones (never with minutes) and gains an accessory at every stage.

import { useT } from '../i18n';
import { mascotMsg } from './components.i18n';

interface Props {
  stage: number;
  size?: number;
  mood?: 'neutral' | 'happy' | 'sleepy';
  title?: string;
}

export function Mascot({ stage, size = 140, mood = 'neutral', title }: Props) {
  const s = Math.max(0, Math.min(5, stage));
  // the body grows a little with every stage
  const scale = 0.82 + s * 0.036;
  const eyeY = 58;
  const t = useT(mascotMsg);
  return (
    <svg className="mascot" width={size} height={size} viewBox="0 0 160 160" role="img" aria-label={title ?? t('label', { n: s + 1 })} data-stage={s}>
      <ellipse cx="80" cy="146" rx={44 * scale} ry="6" className="m-shadow" />
      <g transform={`translate(80 142) scale(${scale}) translate(-80 -142)`}>
        {/* tail with key stripes */}
        <path d="M118 118c22 2 30-14 22-28" className="m-outline" fill="none" strokeWidth="9" strokeLinecap="round" />
        <path d="M118 118c22 2 30-14 22-28" className="m-tail" fill="none" strokeWidth="6" strokeLinecap="round" strokeDasharray="5 5" />
        {/* scarf (stage 3+) sits behind the head */}
        {s >= 3 && <path d="M47 96c-8 10-10 22-6 34l11-3c-2-9-1-17 4-24z" className="m-scarf" />}
        {/* ears */}
        <path d="M42 46 36 14l27 16z" className="m-body" />
        <path d="M118 46l6-32-27 16z" className="m-body" />
        <path d="M45 38 42 22l13 8z" className="m-ear" />
        <path d="M115 38l3-16-13 8z" className="m-ear" />
        {/* body */}
        <path d="M80 24c33 0 50 24 50 58 0 36-18 60-50 60s-50-24-50-60c0-34 17-58 50-58z" className="m-body" />
        <ellipse cx="80" cy="104" rx="31" ry="30" className="m-belly" />
        {/* feet */}
        <ellipse cx="60" cy="140" rx="13" ry="6" className="m-foot" />
        <ellipse cx="100" cy="140" rx="13" ry="6" className="m-foot" />
        {/* face */}
        {mood === 'sleepy' ? (
          <>
            <path d={`M56 ${eyeY}q6 5 12 0M92 ${eyeY}q6 5 12 0`} className="m-line" />
          </>
        ) : (
          <>
            <circle cx="62" cy={eyeY} r="6.5" className="m-eye" />
            <circle cx="98" cy={eyeY} r="6.5" className="m-eye" />
            <circle cx="64" cy={eyeY - 2} r="2" className="m-glint" />
            <circle cx="100" cy={eyeY - 2} r="2" className="m-glint" />
          </>
        )}
        <ellipse cx="50" cy="70" rx="6" ry="3.5" className="m-cheek" />
        <ellipse cx="110" cy="70" rx="6" ry="3.5" className="m-cheek" />
        <path d="M76 66h8l-4 4z" className="m-eye" />
        {/* the smile: an octave of keys */}
        <g>
          <rect x="56" y="76" width="48" height={mood === 'happy' ? 17 : 14} rx="5" className="m-keys" />
          {[62.9, 69.7, 76.6, 83.4, 90.3, 97.1].map((x) => (
            <path key={x} d={`M${x} 76v${mood === 'happy' ? 17 : 14}`} className="m-keyline" />
          ))}
          {[61, 67.8, 81.5, 88.4, 95.2].map((x) => (
            <rect key={x} x={x} y="76" width="4" height={mood === 'happy' ? 10 : 8} rx="1" className="m-black" />
          ))}
        </g>
        {/* arms */}
        <path d="M34 98c-9 4-11 14-6 20" className="m-arm" />
        <path d="M126 98c9 4 11 14 6 20" className="m-arm" />

        {/* stage 1: bow tie */}
        {s >= 1 && s < 3 && (
          <g className="m-accent">
            <path d="M80 98 66 91v14zM80 98l14-7v14z" />
            <circle cx="80" cy="98" r="3.5" />
          </g>
        )}
        {/* stage 2: music sheet in the hand */}
        {s >= 2 && (
          <g transform="rotate(-10 132 112)">
            <rect x="120" y="98" width="24" height="30" rx="2" className="m-sheet" />
            <path d="M124 106h16M124 111h16M124 116h16" className="m-sheetline" />
            <circle cx="129" cy="119" r="2.4" className="m-eye" />
            <path d="M131.2 119v-9l6-1.5v8" className="m-line" strokeWidth="1.4" />
            <circle cx="135" cy="116.5" r="2.4" className="m-eye" />
          </g>
        )}
        {/* stage 3: scarf */}
        {s >= 3 && (
          <g>
            <path d="M44 88c22 12 50 12 72 0l3 9c-24 13-54 13-78 0z" className="m-scarf" />
            <path d="M58 94l-1 9M72 98v9M88 98v9M102 94l1 9" className="m-scarfline" />
          </g>
        )}
        {/* stage 4: top hat */}
        {s >= 4 && (
          <g>
            <rect x="60" y="2" width="40" height="24" rx="3" className="m-hat" />
            <rect x="60" y="17" width="40" height="5" className="m-accent" />
            <rect x="50" y="24" width="60" height="6" rx="3" className="m-hat" />
          </g>
        )}
        {/* stage 5: star */}
        {s >= 5 && <path d="M126 20l3.2 7 7.6.8-5.7 5.1 1.7 7.5-6.8-3.9-6.8 3.9 1.7-7.5-5.7-5.1 7.6-.8z" className="m-star" />}
      </g>
    </svg>
  );
}
