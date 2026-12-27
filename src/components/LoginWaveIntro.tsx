import React, { useEffect, useRef } from 'react';
import { MusicPartyIcon } from './MusicPartyIcon.tsx';

interface LoginWaveIntroProps {
  roomCode: string;
  onComplete: () => void;
}

const WAVE_BARS = [
  { delay: '0ms', baseScale: 0.45 },
  { delay: '35ms', baseScale: 0.72 },
  { delay: '70ms', baseScale: 1.0 },
  { delay: '105ms', baseScale: 0.58 },
  { delay: '140ms', baseScale: 0.92 },
  { delay: '175ms', baseScale: 1.15 },
  { delay: '140ms', baseScale: 0.92 },
  { delay: '105ms', baseScale: 0.58 },
  { delay: '70ms', baseScale: 1.0 },
  { delay: '35ms', baseScale: 0.72 },
  { delay: '0ms', baseScale: 0.45 },
];

export const LoginWaveIntro: React.FC<LoginWaveIntroProps> = ({ roomCode, onComplete }) => {
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      onCompleteRef.current();
    }, 500);

    return () => {
      window.clearTimeout(timer);
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 bg-[#050709] flex flex-col items-center justify-center overflow-hidden select-none px-4"
      role="status"
      aria-label="Entering party room"
    >
      {/* Brief neon-green electric flash layer */}
      <div
        className="absolute inset-0 pointer-events-none intro-neon-flash"
        aria-hidden="true"
      />

      {/* Expanding radial neon pulse ring */}
      <div
        className="absolute w-44 h-44 sm:w-64 sm:h-64 rounded-full border-2 border-[#00ff66]/70 pointer-events-none intro-ring-pulse"
        aria-hidden="true"
      />

      {/* Core animated wave & emblem container (auto-fades smoothly near 500ms) */}
      <div className="relative z-10 flex flex-col items-center gap-5 intro-container-sequence">
        <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-[#00ff66]/10 border border-[#00ff66]/80 flex items-center justify-center shadow-[0_0_28px_rgba(0,255,102,0.45)] intro-icon-pulse">
          <MusicPartyIcon size={38} className="w-9 h-9 sm:w-10 sm:h-10" />
        </div>

        {/* Fast pulsing neon-green sound wave (SVG sine wave + responsive equalizer bars) */}
        <div className="relative flex flex-col items-center justify-center w-64 sm:w-80 md:w-96 h-20 sm:h-24">
          <svg
            viewBox="0 0 320 80"
            fill="none"
            className="absolute inset-0 w-full h-full pointer-events-none intro-svg-wave"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path
              d="M0 40 Q 26 8, 53 40 T 106 40 T 160 40 T 213 40 T 266 40 T 320 40"
              stroke="#00ff66"
              strokeWidth="2.5"
              strokeLinecap="round"
              opacity="0.85"
            />
            <path
              d="M0 40 Q 26 68, 53 40 T 106 40 T 160 40 T 213 40 T 266 40 T 320 40"
              stroke="#33ff85"
              strokeWidth="1.5"
              strokeLinecap="round"
              opacity="0.55"
            />
          </svg>

          <div className="relative z-10 flex items-center justify-center gap-1.5 sm:gap-2.5 h-16 sm:h-20">
            {WAVE_BARS.map((bar, idx) => (
              <span
                key={idx}
                className="w-1.5 sm:w-2 h-14 sm:h-16 rounded-full bg-gradient-to-t from-[#00cc52] via-[#00ff66] to-[#99ffbb] shadow-[0_0_12px_rgba(0,255,102,0.75)] origin-center intro-wave-bar"
                style={{
                  animationDelay: bar.delay,
                  ['--bar-scale' as string]: bar.baseScale,
                }}
              />
            ))}
          </div>
        </div>

        <p className="font-mono text-[11px] sm:text-xs font-bold tracking-[0.22em] text-[#00ff66] neon-text-glow uppercase">
          SYNCING {roomCode}
        </p>
      </div>
    </div>
  );
};
