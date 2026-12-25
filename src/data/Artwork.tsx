import { useEffect, useId, useState } from 'react';
import type { ArtStyle, Palette } from '../data/types';

interface ArtworkProps {
  artStyle: ArtStyle;
  palette: Palette;
  className?: string;
  title?: string;
  rounded?: boolean;
  /** Real cover image URL (streaming provider). Falls back to generated art on error. */
  src?: string;
}

/**
 * Original, procedurally-composed cover art. Everything is drawn as SVG so
 * demo artwork stays razor sharp at any size. When a real song supplies cover
 * art (`src`), the photograph is shown instead, with the generated cover as an
 * automatic fallback if the image cannot be loaded.
 */
export function Artwork({ artStyle, palette, className = '', title, rounded = false, src }: ArtworkProps) {
  const uid = useId().replace(/[:]/g, '');
  const id = (name: string) => `${name}-${uid}`;
  const url = (name: string) => `url(#${id(name)})`;
  const p = palette;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (src && !failed) {
    return (
      <span
        className={`artwork artwork--photo ${className}`}
        style={{ borderRadius: rounded ? 'inherit' : undefined }}
        role="img"
        aria-label={title ? `${title} cover artwork` : 'Cover artwork'}
      >
        <img
          src={src}
          alt=""
          data-cover="true"
          crossOrigin="anonymous"
          referrerPolicy="no-referrer"
          decoding="async"
          draggable={false}
          onError={() => setFailed(true)}
        />
      </span>
    );
  }

  return (
    <svg
      className={`artwork ${className}`}
      viewBox="0 0 600 600"
      role="img"
      aria-label={title ? `${title} cover artwork` : 'Cover artwork'}
      style={{ borderRadius: rounded ? 'inherit' : undefined, display: 'block' }}
      preserveAspectRatio="xMidYMid slice"
    >
      <defs>
        <linearGradient id={id('bg')} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={p.base} />
          <stop offset="0.55" stopColor={p.deep} />
          <stop offset="1" stopColor={p.base} />
        </linearGradient>
        <linearGradient id={id('acc')} x1="0" y1="0" x2="0.9" y2="1">
          <stop offset="0" stopColor={p.glow} />
          <stop offset="0.45" stopColor={p.accent} />
          <stop offset="1" stopColor={p.ink} />
        </linearGradient>
        <linearGradient id={id('paper')} x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0" stopColor={p.paper} />
          <stop offset="1" stopColor={p.base} />
        </linearGradient>
        <radialGradient id={id('glow')} cx="0.35" cy="0.3" r="0.75">
          <stop offset="0" stopColor={p.glow} stopOpacity="0.95" />
          <stop offset="0.55" stopColor={p.accent} stopOpacity="0.5" />
          <stop offset="1" stopColor={p.accent} stopOpacity="0" />
        </radialGradient>
        <pattern id={id('dots')} width="9" height="9" patternUnits="userSpaceOnUse">
          <circle cx="1.2" cy="1.2" r="0.9" fill={p.ink} opacity="0.5" />
        </pattern>
        <filter id={id('blur')} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="16" />
        </filter>
        <filter id={id('grain')} x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7" result="n" />
          <feColorMatrix in="n" type="saturate" values="0" />
          <feComponentTransfer>
            <feFuncA type="linear" slope="0.11" />
          </feComponentTransfer>
        </filter>
        <clipPath id={id('clip')}>
          <rect width="600" height="600" />
        </clipPath>
      </defs>

      <g clipPath={url('clip')}>
        {artStyle === 'orbit' && (
          <>
            <rect width="600" height="600" fill={url('bg')} />
            <circle cx="470" cy="110" r="210" fill={url('glow')} />
            <circle cx="300" cy="318" r="212" fill="none" stroke={p.ink} strokeWidth="2" opacity="0.28" />
            <circle cx="300" cy="318" r="166" fill="none" stroke={p.paper} strokeWidth="30" opacity="0.92" />
            <circle cx="332" cy="294" r="116" fill={p.accent} />
            <circle cx="332" cy="294" r="116" fill={url('glow')} opacity="0.42" />
            <circle cx="366" cy="262" r="38" fill={p.paper} />
            <path d="M 20 500 C 150 430, 430 560, 600 438" fill="none" stroke={p.ink} strokeWidth="3" opacity="0.55" />
            <path d="M 0 528 C 170 458, 420 585, 600 472" fill="none" stroke={p.ink} strokeWidth="1.5" opacity="0.35" />
            <circle cx="84" cy="112" r="11" fill={p.ink} />
            <path d="M 476 482 h 36 M 494 464 v 36" stroke={p.ink} strokeWidth="2.4" opacity="0.7" />
            <text x="52" y="552" fontFamily="'Instrument Serif', Georgia, serif" fontSize="42" fill={p.ink} opacity="0.86">Soft forms</text>
            <text x="548" y="552" textAnchor="end" fontFamily="Inter, sans-serif" fontSize="13" letterSpacing="3" fill={p.ink} opacity="0.65">AR—01</text>
          </>
        )}

        {artStyle === 'veil' && (
          <>
            <rect width="600" height="600" fill={p.ink} />
            <rect x="0" y="0" width="600" height="600" fill={p.accent} opacity="0.55" />
            <circle cx="420" cy="185" r="128" fill={p.glow} />
            <circle cx="420" cy="185" r="128" fill={p.paper} opacity="0.3" />
            <g filter={url('blur')} opacity="0.75">
              <rect x="40" y="60" width="86" height="540" fill={p.base} />
              <rect x="152" y="20" width="58" height="600" fill={p.glow} opacity="0.8" />
              <rect x="248" y="100" width="112" height="540" fill={p.accent} />
              <rect x="458" y="40" width="70" height="600" fill={p.base} opacity="0.65" />
            </g>
            <path d="M 0 470 C 180 380, 380 520, 600 360 L 600 600 L 0 600 Z" fill={p.ink} opacity="0.9" />
            <path d="M 0 470 C 180 380, 380 520, 600 360" fill="none" stroke={p.base} strokeWidth="1.5" opacity="0.7" />
            <path d="M 100 0 V 470 M 300 0 V 455 M 500 0 V 390" stroke={p.paper} strokeWidth="0.8" opacity="0.3" />
            <text x="52" y="548" fontFamily="Inter, sans-serif" fontSize="14" letterSpacing="6" fill={p.paper}>ROOMS IN MOTION</text>
            <circle cx="536" cy="536" r="22" fill="none" stroke={p.paper} strokeWidth="1.5" opacity="0.7" />
          </>
        )}

        {artStyle === 'paper' && (
          <>
            <rect width="600" height="600" fill={p.deep} />
            <path d="M 0 0 L 600 0 L 600 250 C 480 210, 430 320, 310 270 C 200 225, 110 310, 0 250 Z" fill={p.paper} />
            <path d="M 0 600 L 600 600 L 600 430 C 500 470, 410 360, 290 420 C 190 470, 90 400, 0 450 Z" fill={p.accent} opacity="0.92" />
            <g transform="rotate(-9 310 310)">
              <rect x="168" y="188" width="250" height="250" fill={p.accent} opacity="0.14" />
            </g>
            <circle cx="408" cy="232" r="92" fill={p.base} />
            <circle cx="408" cy="232" r="92" fill="none" stroke={p.ink} strokeWidth="1.5" strokeDasharray="3 7" opacity="0.6" />
            <path d="M 300 120 L 452 150 L 405 340 L 262 310 Z" fill={p.paper} opacity="0.95" transform="rotate(8 350 230)" />
            <path d="M 310 152 L 424 174 M 304 186 L 416 208 M 298 220 L 398 240 M 292 254 L 378 270" stroke={p.ink} strokeWidth="2" opacity="0.45" transform="rotate(8 350 230)" />
            <path d="M 90 484 C 190 420, 300 520, 420 456 C 480 425, 540 430, 600 446" fill="none" stroke={p.paper} strokeWidth="2.5" opacity="0.9" />
            <path d="M 90 508 C 190 444, 300 544, 420 480" fill="none" stroke={p.paper} strokeWidth="1.2" opacity="0.5" />
            <text x="54" y="556" fontFamily="Georgia, serif" fontStyle="italic" fontSize="36" fill={p.paper}>Field Notes</text>
            <text x="546" y="552" textAnchor="end" fontFamily="Inter, sans-serif" fontSize="12" letterSpacing="3" fill={p.paper} opacity="0.85">VOL. 02</text>
          </>
        )}

        {artStyle === 'tide' && (
          <>
            <rect width="600" height="600" fill={p.paper} />
            <circle cx="428" cy="170" r="122" fill={p.glow} />
            <circle cx="428" cy="170" r="122" fill={p.base} opacity="0.2" />
            <path d="M 0 268 C 140 200, 260 336, 400 268 C 500 220, 550 250, 600 232 L 600 600 L 0 600 Z" fill={p.base} />
            <path d="M 0 342 C 120 280, 280 410, 420 338 C 500 296, 560 322, 600 308 L 600 600 L 0 600 Z" fill={p.deep} opacity="0.82" />
            <path d="M 0 414 C 150 350, 270 472, 400 410 C 500 362, 550 388, 600 374 L 600 600 L 0 600 Z" fill={p.accent} />
            <path d="M 0 494 C 140 438, 290 540, 420 478 C 510 436, 560 458, 600 448 L 600 600 L 0 600 Z" fill={p.ink} />
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <path key={i} d={`M 0 ${290 + i * 42} C 140 ${232 + i * 42}, 260 ${350 + i * 42}, 400 ${286 + i * 42} C 500 ${244 + i * 42}, 550 ${270 + i * 42}, 600 ${256 + i * 42}`} fill="none" stroke={p.paper} strokeWidth={i === 0 ? 1.5 : 0.8} opacity={0.55 - i * 0.06} />
            ))}
            <circle cx="112" cy="124" r="6" fill={p.accent} />
            <circle cx="136" cy="124" r="6" fill="none" stroke={p.ink} strokeWidth="1.4" />
            <text x="54" y="540" fontFamily="'Instrument Serif', Georgia, serif" fontSize="44" fill={p.paper}>Tidal Memory</text>
            <text x="546" y="560" textAnchor="end" fontFamily="Inter, sans-serif" fontSize="11" letterSpacing="3.5" fill={p.base} opacity="0.8">PACIFIC RECORDINGS</text>
          </>
        )}

        {artStyle === 'ripple' && (
          <>
            <rect width="600" height="600" fill={p.deep} />
            <rect width="600" height="600" fill={url('glow')} opacity="0.55" />
            {[250, 214, 178, 142, 106, 70, 36].map((r, i) => (
              <ellipse key={r} cx={300 + i * 2} cy={292 - i * 1.5} rx={r} ry={r * 0.92} fill="none" stroke={i % 2 === 0 ? p.paper : p.ink} strokeWidth={i === 0 ? 2.5 : 1.2} opacity={0.75 - i * 0.07} />
            ))}
            <circle cx="318" cy="280" r="21" fill={p.paper} />
            <circle cx="318" cy="280" r="9" fill={p.accent} />
            <path d="M 0 460 C 180 410, 360 500, 600 432 L 600 600 L 0 600 Z" fill={p.ink} opacity="0.86" />
            <path d="M 0 486 C 180 436, 360 526, 600 458" fill="none" stroke={p.paper} strokeWidth="1.2" opacity="0.5" />
            <text x="54" y="552" fontFamily="'Instrument Serif', Georgia, serif" fontStyle="italic" fontSize="44" fill={p.paper}>Étude for Rain</text>
            <text x="546" y="552" textAnchor="end" fontFamily="Inter, sans-serif" fontSize="12" letterSpacing="3" fill={p.base} opacity="0.8">M. ARDENT</text>
          </>
        )}

        {artStyle === 'horizon' && (
          <>
            <rect width="600" height="600" fill={p.ink} />
            <rect x="0" y="0" width="600" height="360" fill={url('bg')} />
            <circle cx="310" cy="310" r="148" fill={p.glow} />
            <circle cx="310" cy="310" r="104" fill={p.accent} opacity="0.85" />
            <rect x="0" y="300" width="600" height="14" fill={p.ink} opacity="0.85" />
            <path d="M 0 336 C 120 286, 240 372, 360 328 C 460 292, 530 320, 600 310 L 600 600 L 0 600 Z" fill={p.ink} />
            <path d="M 0 372 C 140 326, 250 398, 380 360 C 470 334, 540 350, 600 342" fill="none" stroke={p.accent} strokeWidth="32" opacity="0.8" />
            <path d="M 0 422 C 160 376, 280 448, 420 410 C 500 388, 560 398, 600 392" fill="none" stroke={p.glow} strokeWidth="10" opacity="0.55" />
            <g opacity="0.5" stroke={p.paper} strokeWidth="1">
              <path d="M 78 0 V 300 M 148 0 V 300 M 218 0 V 300 M 478 0 V 300 M 548 0 V 300" />
              <path d="M 0 112 H 600 M 0 172 H 600 M 0 232 H 600" />
            </g>
            <text x="54" y="540" fontFamily="'Instrument Serif', Georgia, serif" fontSize="50" fill={p.paper}>Brass &amp; Air</text>
            <text x="546" y="566" textAnchor="end" fontFamily="Inter, sans-serif" fontSize="12" letterSpacing="4" fill={p.glow} opacity="0.8">KITE THEORY</text>
          </>
        )}

        {artStyle === 'solar' && (
          <>
            <rect width="600" height="600" fill={p.base} />
            <circle cx="300" cy="294" r="238" fill={p.glow} />
            <circle cx="300" cy="294" r="238" fill="none" stroke={p.accent} strokeWidth="2" opacity="0.5" />
            {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
              <path key={a} d="M 300 294 L 300 -40" stroke={p.accent} strokeWidth="26" opacity="0.7" transform={`rotate(${a} 300 294)`} clipPath={url('clip')} />
            ))}
            <circle cx="300" cy="294" r="196" fill={p.base} />
            <circle cx="300" cy="294" r="196" fill={url('glow')} />
            <circle cx="300" cy="294" r="152" fill={p.accent} />
            <path d="M 300 142 A 152 152 0 0 1 452 294 L 300 294 Z" fill={p.glow} opacity="0.8" />
            <circle cx="300" cy="294" r="70" fill={p.paper} />
            <path d="M 0 488 C 130 446, 250 510, 400 468 C 490 442, 550 456, 600 444 L 600 600 L 0 600 Z" fill={p.ink} />
            <text x="56" y="550" fontFamily="'Instrument Serif', Georgia, serif" fontSize="50" fill={p.paper}>Solar Everyday</text>
            <text x="544" y="576" textAnchor="end" fontFamily="Inter, sans-serif" fontSize="12" letterSpacing="4" fill={p.base}>HANA SOL</text>
          </>
        )}

        {artStyle === 'fold' && (
          <>
            <rect width="600" height="600" fill={p.base} />
            <polygon points="0,0 338,0 212,300 0,380" fill={p.paper} />
            <polygon points="338,0 600,0 600,287 430,212 212,300" fill={p.deep} />
            <polygon points="0,380 212,300 360,600 0,600" fill={p.accent} opacity="0.88" />
            <polygon points="430,212 600,287 600,600 360,600 212,300" fill={p.ink} opacity="0.9" />
            <polygon points="212,300 430,212 360,600" fill={p.base} opacity="0.92" />
            <polygon points="338,0 430,212 212,300" fill={p.paper} opacity="0.82" />
            <circle cx="394" cy="116" r="42" fill={p.glow} opacity="0.92" />
            <path d="M 122 110 L 250 88 M 118 132 L 214 116 M 34 486 L 166 446 M 52 520 L 154 488" stroke={p.ink} strokeWidth="1.5" strokeDasharray="4 6" opacity="0.5" />
            <text x="34" y="566" fontFamily="Inter, sans-serif" fontSize="13" letterSpacing="5" fill={p.paper}>QUIET DEPARTURES</text>
            <text x="566" y="566" textAnchor="end" fontFamily="Inter, sans-serif" fontSize="13" letterSpacing="3" fill={p.base} opacity="0.8">O.N.</text>
          </>
        )}

        {artStyle === 'monolith' && (
          <>
            <rect width="600" height="600" fill={p.paper} />
            <rect x="0" y="0" width="600" height="600" fill={url('dots')} opacity="0.16" />
            <circle cx="424" cy="196" r="132" fill={p.accent} />
            <circle cx="424" cy="196" r="132" fill={url('glow')} opacity="0.15" />
            <rect x="142" y="72" width="188" height="456" rx="94" fill={p.ink} />
            <rect x="142" y="72" width="188" height="456" rx="94" fill="none" stroke={p.paper} strokeWidth="1.2" opacity="0.3" />
            <rect x="190" y="136" width="16" height="264" rx="8" fill={p.paper} opacity="0.22" />
            <path d="M 372 420 H 528 M 372 436 H 488" stroke={p.ink} strokeWidth="2" />
            <rect x="372" y="466" width="156" height="46" fill={p.ink} />
            <text x="450" y="496" textAnchor="middle" fontFamily="Inter, sans-serif" fontWeight="700" fontSize="15" letterSpacing="6" fill={p.paper}>RED SHIFT</text>
            <text x="54" y="560" fontFamily="Inter, sans-serif" fontSize="12" letterSpacing="4" fill={p.ink} opacity="0.7">VELA MONO — 2026</text>
          </>
        )}

        {artStyle === 'bloom' && (
          <>
            <rect width="600" height="600" fill={p.ink} />
            <rect width="600" height="600" fill={p.accent} opacity="0.5" />
            <circle cx="300" cy="290" r="228" fill={p.deep} opacity="0.5" />
            <g transform="translate(300 286)">
              {[0, 45, 90, 135, 180, 225, 270, 315].map((a, i) => (
                <ellipse key={a} cx="0" cy="-108" rx="66" ry="132" fill={i % 2 === 0 ? p.base : p.glow} opacity={0.82 - i * 0.03} transform={`rotate(${a})`} />
              ))}
              {[22, 67, 112, 157, 202, 247, 292, 337].map((a, i) => (
                <ellipse key={a} cx="0" cy="-72" rx="40" ry="88" fill={p.paper} opacity="0.6" transform={`rotate(${a})`} />
              ))}
              <circle r="56" fill={p.ink} />
              <circle r="56" fill="none" stroke={p.glow} strokeWidth="1.5" opacity="0.7" />
              <circle cx="-14" cy="-14" r="18" fill={p.glow} opacity="0.9" />
            </g>
            <path d="M 300 350 C 306 438, 276 512, 214 600 L 392 600 C 336 512, 314 438, 308 350 Z" fill={p.ink} opacity="0.86" />
            <path d="M 300 470 C 244 440, 190 450, 140 490 C 204 486, 250 506, 280 548 Z" fill={p.deep} opacity="0.9" />
            <path d="M 308 452 C 362 420, 424 428, 478 472 C 414 464, 362 486, 330 530 Z" fill={p.base} opacity="0.75" />
            <text x="54" y="552" fontFamily="'Instrument Serif', Georgia, serif" fontStyle="italic" fontSize="46" fill={p.paper}>Plum Nocturnes</text>
            <text x="546" y="576" textAnchor="end" fontFamily="Inter, sans-serif" fontSize="12" letterSpacing="4" fill={p.glow}>IRIS HALCYON</text>
          </>
        )}

        {artStyle === 'totem' && (
          <>
            <rect width="600" height="600" fill={p.base} />
            <circle cx="454" cy="132" r="96" fill={p.glow} />
            <path d="M 90 520 V 300 A 130 130 0 0 1 350 300 V 520 Z" fill={p.deep} opacity="0.55" />
            <ellipse cx="252" cy="480" rx="150" ry="56" fill={p.accent} />
            <ellipse cx="252" cy="402" rx="112" ry="82" fill={p.paper} />
            <ellipse cx="252" cy="290" rx="86" ry="112" fill={p.deep} />
            <ellipse cx="252" cy="170" rx="58" ry="72" fill={p.accent} />
            <ellipse cx="232" cy="148" rx="18" ry="24" fill={p.glow} opacity="0.8" />
            <path d="M 354 396 C 424 388, 478 418, 520 462" fill="none" stroke={p.ink} strokeWidth="2" opacity="0.45" />
            <circle cx="520" cy="462" r="9" fill={p.ink} opacity="0.8" />
            <path d="M 70 92 H 150 M 70 108 H 118" stroke={p.ink} strokeWidth="2" opacity="0.55" />
            <text x="54" y="562" fontFamily="Inter, sans-serif" fontWeight="700" fontSize="16" letterSpacing="5" fill={p.ink}>GLASSHOUSE</text>
            <text x="546" y="562" textAnchor="end" fontFamily="Inter, sans-serif" fontSize="12" letterSpacing="3" fill={p.ink} opacity="0.65">NORTH GARDEN</text>
          </>
        )}

        {(artStyle === 'echo' || !['orbit', 'veil', 'paper', 'tide', 'ripple', 'horizon', 'solar', 'fold', 'monolith', 'bloom', 'totem'].includes(artStyle)) && (
          <>
            <rect width="600" height="600" fill={url('bg')} />
            {[270, 222, 174, 126, 78].map((s, i) => (
              <rect key={s} x={300 - s / 2} y={300 - s / 2} width={s} height={s} rx={s * 0.28} fill="none" stroke={i % 2 ? p.paper : p.ink} strokeWidth={i === 0 ? 3 : 1.5} opacity={0.75 - i * 0.1} transform={`rotate(${i * 12} 300 300)`} />
            ))}
            <circle cx="300" cy="300" r="42" fill={p.accent} />
            <circle cx="314" cy="286" r="14" fill={p.paper} />
          </>
        )}

        <rect width="600" height="600" filter={url('grain')} opacity="0.55" style={{ mixBlendMode: 'overlay' }} />
      </g>
    </svg>
  );
}
