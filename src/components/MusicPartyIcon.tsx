import React, { useId } from 'react';

interface MusicPartyIconProps {
  className?: string;
  size?: number;
  glow?: boolean;
}

export const MusicPartyIcon: React.FC<MusicPartyIconProps> = ({
  className = 'w-5 h-5 text-[#00ff66]',
  size = 24,
  glow = true,
}) => {
  const uid = useId().replace(/:/g, '');
  const bgGradId = `mp-bg-${uid}`;
  const neonGradId = `mp-neon-${uid}`;
  const accentGradId = `mp-accent-${uid}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      fill="none"
      width={size}
      height={size}
      className={className}
      role="img"
      aria-label="Dopamine Tunes Party Icon"
    >
      <defs>
        <linearGradient id={bgGradId} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0b1116" />
          <stop offset="100%" stopColor="#050709" />
        </linearGradient>
        <linearGradient id={neonGradId} x1="8" y1="8" x2="56" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#33ff85" />
          <stop offset="55%" stopColor="#00ff66" />
          <stop offset="100%" stopColor="#00e5ff" />
        </linearGradient>
        <linearGradient id={accentGradId} x1="20" y1="22" x2="46" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="35%" stopColor="#00ff66" />
          <stop offset="100%" stopColor="#00e5ff" />
        </linearGradient>
      </defs>

      {/* Outer Dark Chassis */}
      <rect
        x="2"
        y="2"
        width="60"
        height="60"
        rx="15"
        fill={`url(#${bgGradId})`}
        stroke={`url(#${neonGradId})`}
        strokeWidth="3"
      />

      {/* Ambient Neon Pulse Ring */}
      {glow && (
        <circle
          cx="32"
          cy="34"
          r="21"
          fill="#00ff66"
          fillOpacity="0.08"
        />
      )}

      {/* Stereo Party Headphone Arch */}
      <path
        d="M14 34C14 20.5 22 12.5 32 12.5C42 12.5 50 20.5 50 34"
        stroke={`url(#${neonGradId})`}
        strokeWidth="4"
        strokeLinecap="round"
      />

      {/* Headphone Ear Cushions */}
      <rect x="9" y="29" width="7.5" height="14" rx="3.75" fill="#00ff66" stroke="#050709" strokeWidth="1.5" />
      <rect x="47.5" y="29" width="7.5" height="14" rx="3.75" fill="#00e5ff" stroke="#050709" strokeWidth="1.5" />

      {/* Center Beamed Music Party Note */}
      <path
        d="M27.5 39.5V24.5L40 21.5V36.5"
        stroke={`url(#${accentGradId})`}
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="24.5" cy="40" r="3.8" fill="#00ff66" />
      <circle cx="37" cy="37" r="3.8" fill="#00e5ff" />

      {/* Live Party Sound Wave Bars */}
      <rect x="19" y="47" width="3.5" height="6" rx="1.75" fill="#00ff66" fillOpacity="0.8" />
      <rect x="24.5" y="44.5" width="3.5" height="9" rx="1.75" fill="#00ff66" />
      <rect x="30.25" y="42.5" width="3.5" height="11" rx="1.75" fill="#33ff85" />
      <rect x="36" y="44.5" width="3.5" height="9" rx="1.75" fill="#00e5ff" />
      <rect x="41.5" y="47" width="3.5" height="6" rx="1.75" fill="#00e5ff" fillOpacity="0.8" />

      {/* Party Energy Sparks */}
      <path d="M16.5 11.5L18 15L21.5 16.5L18 18L16.5 21.5L15 18L11.5 16.5L15 15L16.5 11.5Z" fill="#00ff66" />
      <circle cx="48.5" cy="14" r="2.2" fill="#00e5ff" />
    </svg>
  );
};
