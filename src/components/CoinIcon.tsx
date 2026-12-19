import React from 'react';

interface Props {
  size?: number;
  className?: string;
}

export const CoinIcon: React.FC<Props> = ({ size = 22, className = '' }) => {
  const uid = React.useId().replace(/:/g, '');
  const goldId = `coinGold_${uid}`;
  const innerId = `coinInner_${uid}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 drop-shadow-[0_1px_1px_rgba(180,83,9,0.28)] ${className}`}
    >
      {/* Outer metallic edge */}
      <circle cx="16" cy="16.7" r="13.5" fill="#B45309" />
      {/* Main gold face */}
      <circle cx="16" cy="15.1" r="13.2" fill={`url(#${goldId})`} />
      {/* Inner recessed ring */}
      <circle cx="16" cy="15.1" r="9.6" fill={`url(#${innerId})`} stroke="#FEF3C7" strokeWidth="1.2" strokeOpacity="0.9" />
      {/* Embossed star center */}
      <path
        d="M16 9.3L17.9 13.1L22 13.7L19 16.6L19.7 20.7L16 18.7L12.3 20.7L13 16.6L10 13.7L14.1 13.1L16 9.3Z"
        fill="#FFFBEB"
        fillOpacity="0.96"
        stroke="#B45309"
        strokeWidth="0.65"
        strokeLinejoin="round"
      />
      {/* Glossy top-left sheen */}
      <path
        d="M7.5 11.1C8.8 7.4 12.2 5.1 16 5.1C18.5 5.1 20.7 6.0 22.4 7.5"
        stroke="#FFFFFF"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeOpacity="0.75"
      />
      <defs>
        <linearGradient id={goldId} x1="6" y1="3" x2="26" y2="27" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FEF08A" />
          <stop offset="45%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#D97706" />
        </linearGradient>
        <linearGradient id={innerId} x1="8" y1="7" x2="24" y2="23" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#FBBF24" />
        </linearGradient>
      </defs>
    </svg>
  );
};
