/**
 * Every colour of the app, once for light and once for dark.
 * Components use them as `var(--c-main)`, so a colour is changed here and nowhere else.
 */
export type ThemeMode = 'light' | 'dark'

type Tokens = Record<
  | 'bg' | 'paper' | 'raise' | 'pop' | 'field' | 'ink' | 'soft' | 'faint' | 'line' | 'edge' | 'hover'
  | 'main' | 'main2' | 'onmain' | 'tint' | 'track' | 'navon' | 'navink' | 'brass'
  | 'late' | 'warm' | 'good' | 'info' | 'teal' | 'violet' | 'pink',
  string
>

export const TOKENS: Record<ThemeMode, Tokens> = {
  light: {
    bg: '#ece7ee', paper: '#fffdfd', raise: '#f5eff6', pop: '#fffdfd', field: '#ffffff',
    ink: '#2a1730', soft: '#665369', faint: '#6f5d74', line: '#dfd5e2', edge: '#b9a8be', hover: '#faf5fa',
    main: '#5d2a66', main2: '#4a1f52', onmain: '#ffffff', tint: '#f1e8f3', track: '#d8ccdc',
    navon: '#2a1730', navink: '#ffffff', brass: '#c9762c',
    late: '#a32a24', warm: '#7d4a0c', good: '#256b4b', info: '#2f6187', teal: '#1f6a6c', violet: '#6b46a0', pink: '#9c3568',
  },
  dark: {
    bg: '#1a121e', paper: '#281d2d', raise: '#33263a', pop: '#33263a', field: '#221827',
    ink: '#f4edf5', soft: '#c0b1c5', faint: '#a998ae', line: '#423349', edge: '#75627d', hover: '#2f2335',
    main: '#d3a3dd', main2: '#dfb8e7', onmain: '#2a1230', tint: '#3b2b43', track: '#47384e',
    navon: '#f4edf5', navink: '#2a1730', brass: '#f0a35c',
    late: '#f59a8e', warm: '#f0b777', good: '#8bd0ab', info: '#9cc7e6', teal: '#8bcfcf', violet: '#c4a6f0', pink: '#f0a6c8',
  },
}

/** The tokens as CSS variables for one mode. */
export function cssVars(mode: ThemeMode): Record<string, string> {
  return Object.fromEntries(Object.entries(TOKENS[mode]).map(([name, value]) => [`--c-${name}`, value]))
}

/** A colour at some strength over whatever is behind it, for soft fills and borders. */
export const mix = (name: string, percent: number) => `color-mix(in srgb, var(--c-${name}) ${percent}%, transparent)`
