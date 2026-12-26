import { Box, useTheme } from '@mui/material'
import { useId } from 'react'

/** One sail of the hourglass, as its left and right fold on a 100 x 100 grid. The lower sail is the same one turned round. */
const LEFT = 'M15.09 21.61A45 45 0 0 1 50 5V50A29 29 0 0 0 15.09 21.61Z'
const RIGHT = 'M84.91 21.61A45 45 0 0 0 50 5V50A29 29 0 0 1 84.91 21.61Z'
const COLOURS = {
  light: ['#f0a578', '#d9695f', '#a8405f', '#8a4a9c', '#5d2a66', '#36153f'],
  dark: ['#fff6ee', '#f6c3a6', '#e59a86', '#c9a0ea', '#8f5bb5', '#6d3f95'],
}
const settle = 'cubic-bezier(0.22, 1, 0.36, 1)'

/**
 * The Kairos mark: an hourglass caught as it turns, its halves meeting at one point, the right moment.
 * The halves come together once when the mark appears; it turns over when the link around it is pointed at.
 */
export function BrandMark({ size = 30 }: { size?: number }) {
  const id = useId()
  const [sun, coral, rose, lilac, plum, night] = COLOURS[useTheme().palette.mode]
  const fill = (name: string) => `url(#${id}${name})`
  const fold = (name: string, from: string, to: string) => (
    <linearGradient id={id + name} x1="0" y1="0" x2="0.7" y2="1">
      <stop stopColor={from} />
      <stop offset="1" stopColor={to} />
    </linearGradient>
  )

  return (
    <Box
      component="svg"
      viewBox="0 0 100 100"
      aria-hidden
      sx={{
        width: size,
        height: size,
        flexShrink: 0,
        overflow: 'visible',
        transform: 'rotate(24deg)',
        transition: `transform .9s ${settle}`,
        'a:hover > &': { transform: 'rotate(204deg)' },
        '@media (prefers-reduced-motion: no-preference)': {
          animation: `kairos-turn 1.5s ${settle} both`,
          '& > g': { animation: `kairos-meet .9s ${settle} both` },
          '& > g + g': { '--from': '22px' },
        },
        '@keyframes kairos-turn': { from: { transform: 'rotate(-66deg)' } },
        '@keyframes kairos-meet': { from: { transform: 'translateY(var(--from, -22px))', opacity: 0 } },
      }}
    >
      <defs>
        {fold('a', sun, coral)}
        {fold('b', coral, rose)}
        {fold('c', night, plum)}
        {fold('d', plum, lilac)}
      </defs>
      <g>
        <path d={LEFT} fill={fill('a')} />
        <path d={RIGHT} fill={fill('b')} />
      </g>
      <g>
        <path d={LEFT} fill={fill('c')} transform="rotate(180 50 50)" />
        <path d={RIGHT} fill={fill('d')} transform="rotate(180 50 50)" />
      </g>
    </Box>
  )
}
