import { Box } from '@mui/material'
import { useId } from 'react'

/**
 * NEXUS AI robot — a small animated SVG (no image files, no extra packages).
 * Gently floats, blinks, and its antenna light pulses. Motion turns off for reduced-motion users
 * (handled globally in the theme).
 */
export function RobotAvatar({ size = 40, animated = true }: { size?: number; animated?: boolean }) {
  const id = useId().replace(/:/g, '')
  const body = `nexus-body-${id}`
  const visor = `nexus-visor-${id}`
  const eye = `nexus-eye-${id}`
  return (
    <Box
      aria-hidden
      sx={{
        width: size,
        height: size,
        flexShrink: 0,
        display: 'grid',
        placeItems: 'center',
        animation: animated ? 'robotFloat 3.2s ease-in-out infinite' : 'none',
        filter: 'drop-shadow(0 6px 14px rgba(42,23,48,0.3))',
        '& .nexus-eye': {
          transformBox: 'fill-box',
          transformOrigin: 'center',
          animation: animated ? 'robotBlink 4.5s infinite' : 'none',
        },
      }}
    >
      <svg width={size} height={size} viewBox="0 0 64 64" fill="none">
        <defs>
          <linearGradient id={body} x1="10" y1="12" x2="54" y2="58" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#FFFDFD" />
            <stop offset="0.55" stopColor="#EADFEE" />
            <stop offset="1" stopColor="#B89BC1" />
          </linearGradient>
          <linearGradient id={visor} x1="16" y1="24" x2="48" y2="44" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#3A2142" />
            <stop offset="1" stopColor="#241129" />
          </linearGradient>
          <radialGradient id={eye} cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" stopColor="#FFE9CF" />
            <stop offset="0.6" stopColor="#F0A35C" />
            <stop offset="1" stopColor="#D9843C" />
          </radialGradient>
        </defs>
        {/* antenna */}
        <line x1="32" y1="6" x2="32" y2="14" stroke="#B89BC1" strokeWidth="2.5" strokeLinecap="round" />
        <circle className="nexus-light" cx="32" cy="6" r="3.5" fill="#F0A35C" />
        {/* ears */}
        <rect x="5" y="27" width="6" height="14" rx="3" fill="#8A5796" />
        <rect x="53" y="27" width="6" height="14" rx="3" fill="#8A5796" />
        {/* head */}
        <rect x="9" y="13" width="46" height="40" rx="16" fill={`url(#${body})`} />
        {/* visor */}
        <rect x="15" y="22" width="34" height="22" rx="11" fill={`url(#${visor})`} />
        {/* eyes */}
        <ellipse className="nexus-eye" cx="25" cy="33" rx="4" ry="4.5" fill={`url(#${eye})`} />
        <ellipse className="nexus-eye" cx="39" cy="33" rx="4" ry="4.5" fill={`url(#${eye})`} />
        {/* smile */}
        <path d="M27 39.5c2.8 2 7.2 2 10 0" stroke="#F0A35C" strokeWidth="1.8" strokeLinecap="round" opacity="0.85" />
        {/* shine */}
        <path d="M17 19c3-3 7-4 11-4" stroke="#fff" strokeWidth="2" strokeLinecap="round" opacity="0.7" />
      </svg>
    </Box>
  )
}
