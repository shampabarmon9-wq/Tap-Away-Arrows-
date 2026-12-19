import React from 'react';

interface Props {
  size?: number;
  className?: string;
}

// Zero-<defs>, zero-useId glossy gold coin for instant 0ms rendering in Shop & Daily Login grids
export const CoinIcon: React.FC<Props> = React.memo(({ size = 22, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 32 32"
    fill="none"
    aria-hidden="true"
    className={`shrink-0 ${className}`}
  >
    {/* Outer metallic edge */}
    <circle cx="16" cy="16.8" r="13.4" fill="#B45309" />
    {/* Main gold face */}
    <circle cx="16" cy="15.1" r="13.2" fill="#F59E0B" />
    {/* Upper warm highlight rim */}
    <circle cx="16" cy="14.5" r="11.6" fill="#FBBF24" />
    {/* Inner recessed ring */}
    <circle cx="16" cy="15.1" r="9.4" fill="#F59E0B" stroke="#FEF3C7" strokeWidth="1.25" />
    {/* Embossed star center */}
    <path
      d="M16 9.3L17.9 13.1L22 13.7L19 16.6L19.7 20.7L16 18.7L12.3 20.7L13 16.6L10 13.7L14.1 13.1L16 9.3Z"
      fill="#FFFBEB"
      stroke="#B45309"
      strokeWidth="0.65"
      strokeLinejoin="round"
    />
    {/* Glossy top-left sheen */}
    <path
      d="M7.6 11.1C8.9 7.5 12.2 5.2 16 5.2C18.4 5.2 20.6 6.1 22.3 7.5"
      stroke="#FFFFFF"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeOpacity="0.82"
    />
  </svg>
));
