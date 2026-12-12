/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';

export interface LuggageIconProps {
  className?: string;
  size?: number;
  variant?: 'companion' | 'angry';
}

/**
 * Custom vector icon for The Luggage:
 * Brass-bound Sapient Pearwood chest scurrying on many tiny bare feet.
 */
export const LuggageIcon: React.FC<LuggageIconProps> = ({
  className = '',
  size = 20,
  variant = 'companion',
}) => {
  const isAngry = variant === 'angry';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`inline-block shrink-0 ${className}`}
      aria-label={isAngry ? 'Angry Luggage Icon' : 'The Luggage Icon'}
    >
      {/* Subtle shadow under scurrying feet */}
      <ellipse cx="16" cy="28.2" rx="11" ry="1.8" fill="#0f172a" fillOpacity="0.65" />

      {/* 8 tiny pale scurrying legs */}
      <path d="M7.2 21.5L5.5 27.2" stroke="#fde68a" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M9.6 22L8.7 27.8" stroke="#fef3c7" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M12.2 22L11.6 27.4" stroke="#fde68a" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M14.7 22L14.3 28" stroke="#fef3c7" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M17.3 22L17.7 28" stroke="#fde68a" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M19.8 22L20.4 27.4" stroke="#fef3c7" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M22.4 22L23.3 27.8" stroke="#fde68a" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M24.8 21.5L26.5 27.2" stroke="#fef3c7" strokeWidth="1.6" strokeLinecap="round" />

      {/* Lower mahogany trunk */}
      <rect x="4.5" y="13" width="23" height="9.2" rx="1.8" fill="#78350f" stroke="#fbbf24" strokeWidth="1.2" />

      {/* Open snapping mouth & teeth when angry minor boss */}
      {isAngry && (
        <>
          <rect x="5.5" y="10.2" width="21" height="4.2" fill="#1c1917" />
          <polygon points="7,10.2 8.6,13.6 10.2,10.2" fill="#fef9c3" />
          <polygon points="11.5,10.2 13.1,13.6 14.7,10.2" fill="#fef9c3" />
          <polygon points="17.3,10.2 18.9,13.6 20.5,10.2" fill="#fef9c3" />
          <polygon points="21.8,10.2 23.4,13.6 25,10.2" fill="#fef9c3" />
        </>
      )}

      {/* Mahogany chest lid */}
      <path
        d={
          isAngry
            ? 'M4 9.5C4 6.5 6.4 4.5 9.2 4.5H22.8C25.6 4.5 28 6.5 28 9.5V10.8H4V9.5Z'
            : 'M4 11.2C4 8.2 6.4 6.2 9.2 6.2H22.8C25.6 6.2 28 8.2 28 11.2V13.4H4V11.2Z'
        }
        fill="#92400e"
        stroke="#fbbf24"
        strokeWidth="1.2"
      />

      {/* Brass vertical binding straps */}
      <rect
        x="7.6"
        y={isAngry ? 4.8 : 6.5}
        width="2.2"
        height={isAngry ? 17.1 : 15.4}
        fill="#f59e0b"
      />
      <rect
        x="22.2"
        y={isAngry ? 4.8 : 6.5}
        width="2.2"
        height={isAngry ? 17.1 : 15.4}
        fill="#f59e0b"
      />

      {/* Glowing red eyes when angry */}
      {isAngry && (
        <>
          <circle cx="12.2" cy="8.1" r="1.4" fill="#ef4444" />
          <circle cx="19.8" cy="8.1" r="1.4" fill="#ef4444" />
        </>
      )}

      {/* Central brass keyhole clasp */}
      <rect
        x="13.8"
        y={isAngry ? 12.6 : 11.8}
        width="4.4"
        height="4.4"
        rx="0.9"
        fill={isAngry ? '#ef4444' : '#fde047'}
        stroke="#78350f"
        strokeWidth="0.8"
      />
      <circle cx="16" cy={isAngry ? 14.8 : 14} r="0.95" fill="#1c1917" />
    </svg>
  );
};

export default LuggageIcon;
