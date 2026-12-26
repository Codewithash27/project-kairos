import { createTheme } from '@mui/material/styles'

import { TOKENS, cssVars, mix, type ThemeMode } from './tokens'

/**
 * Kairos look: soft lilac page, white cards stacked like paper, aubergine for the one main action,
 * a serif for page titles and for what the customer wants. Colours live in tokens.ts.
 */
/** Lead numbers and phones: the text face with even digits, easier to read than a code face. */
export const mono = '"Segoe UI Variable Text", "Segoe UI", "Inter", system-ui, sans-serif'
export const serif = '"Sitka Heading", "Sitka Text", Georgia, "Noto Sans Devanagari", serif'
const sans = '"Segoe UI Variable Text", "Segoe UI", "Inter", "Noto Sans Devanagari", system-ui, sans-serif'

const focusRing = { '&:focus-visible': { outline: '2px solid var(--c-main)', outlineOffset: '2px' } }
const popShadow = '0 24px 48px -20px rgba(20,8,26,0.5)'
export const cardShadow = '0 16px 34px -26px rgba(42,23,48,0.55)'
export const deepShadow = '0 20px 44px -24px rgba(42,23,48,0.6)'

/** Motion: one easing curve and a few keyframes shared by every screen. */
export const ease = 'cubic-bezier(0.22, 1, 0.36, 1)'

const staggerDelays = Object.fromEntries(
  Array.from({ length: 16 }, (_, i) => [`&:nth-of-type(${i + 1})`, { animationDelay: `${i * 40}ms` }]),
)

const motion = {
  '@keyframes inkRise': {
    from: { opacity: 0, transform: 'translateY(8px)' },
    to: { opacity: 1, transform: 'none' },
  },
  '@keyframes sheetIn': {
    from: { opacity: 0.4, transform: 'translateY(-16px) scale(0.965)' },
    to: { opacity: 1, transform: 'none' },
  },
  '@keyframes sheetOut': {
    from: { opacity: 1, transform: 'none' },
    to: { opacity: 0, transform: 'translate(var(--fly, -120%), -20px) rotate(var(--turn, -7deg))' },
  },
  '@keyframes inkFade': { from: { opacity: 0 }, to: { opacity: 1 } },
  '@keyframes inkPop': {
    from: { opacity: 0, transform: 'scale(0.97) translateY(6px)' },
    to: { opacity: 1, transform: 'none' },
  },
  '@keyframes inkSlideIn': {
    from: { opacity: 0, transform: 'translateX(-8px)' },
    to: { opacity: 1, transform: 'none' },
  },
  '@keyframes inkShimmer': {
    '0%': { backgroundPosition: '-400px 0' },
    '100%': { backgroundPosition: '400px 0' },
  },
  '@keyframes robotFloat': {
    '0%, 100%': { transform: 'translateY(0)' },
    '50%': { transform: 'translateY(-4px)' },
  },
  '@keyframes robotBlink': {
    '0%, 92%, 100%': { transform: 'scaleY(1)' },
    '95%': { transform: 'scaleY(0.1)' },
  },
  '.ink-stagger > *': { animation: `inkRise .45s ${ease} both`, ...staggerDelays },
  '@media (prefers-reduced-motion: reduce)': {
    '*, *::before, *::after': {
      animationDuration: '0.01ms !important',
      animationIterationCount: '1 !important',
      transitionDuration: '0.01ms !important',
    },
  },
}

const line = 'var(--c-line)'

function buildTheme(mode: ThemeMode) {
  const c = TOKENS[mode]
  return createTheme({
  palette: {
    mode,
    primary: { main: c.main, dark: c.main2, light: c.tint, contrastText: c.onmain },
    secondary: { main: c.violet, contrastText: c.onmain },
    background: { default: c.bg, paper: c.paper },
    text: { primary: c.ink, secondary: c.soft, disabled: c.faint },
    divider: c.line,
    action: { hover: c.hover, selected: c.tint, focus: c.tint, disabled: c.faint, disabledBackground: c.raise },
    error: { main: c.late, contrastText: mode === 'light' ? c.onmain : '#2a1230' },
    success: { main: c.good, contrastText: mode === 'light' ? c.onmain : '#12281d' },
    warning: { main: c.warm, contrastText: mode === 'light' ? c.onmain : '#2b1a05' },
    info: { main: c.info, contrastText: mode === 'light' ? c.onmain : '#0d2230' },
  },
  typography: {
    fontFamily: sans,
    h1: { fontFamily: serif, fontSize: '1.625rem', fontWeight: 600, letterSpacing: '-0.01em', lineHeight: 1.2 },
    h2: { fontFamily: serif, fontSize: '1.375rem', fontWeight: 600, letterSpacing: '-0.01em' },
    h3: { fontSize: '1.125rem', fontWeight: 620 },
    h4: { fontWeight: 620 },
    h5: { fontWeight: 620 },
    h6: { fontWeight: 620 },
    subtitle1: { fontWeight: 600 },
    subtitle2: { fontWeight: 600 },
    body1: { fontSize: '0.9375rem', lineHeight: 1.5 },
    body2: { fontSize: '0.875rem', lineHeight: 1.5 },
    caption: { fontSize: '0.8125rem', color: c.soft },
    overline: { fontSize: '0.8125rem', fontWeight: 600, letterSpacing: 0, textTransform: 'none', lineHeight: 1.6 },
    button: { fontWeight: 600, fontSize: '0.875rem', letterSpacing: 0 },
  },
  shape: { borderRadius: 10 },
  shadows: ['none', ...Array(24).fill(popShadow)] as unknown as ReturnType<typeof createTheme>['shadows'],
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        ...motion,
        ':root': cssVars(mode),
        html: { WebkitFontSmoothing: 'antialiased', MozOsxFontSmoothing: 'grayscale', colorScheme: mode },
        body: {
          margin: 0,
          backgroundColor: 'var(--c-bg)',
          color: 'var(--c-ink)',
          fontFamily: sans,
        },
        '::selection': { backgroundColor: 'color-mix(in srgb, var(--c-main) 45%, transparent)', color: 'var(--c-onmain)' },
        'input[type="date"], input[type="datetime-local"]': { colorScheme: mode },
        '*::-webkit-scrollbar': { width: 10, height: 10 },
        '*::-webkit-scrollbar-thumb': {
          backgroundColor: 'var(--c-track)',
          borderRadius: 999,
          border: '2px solid transparent',
          backgroundClip: 'content-box',
        },
        '*::-webkit-scrollbar-thumb:hover': { backgroundColor: 'var(--c-track)' },
        '*::-webkit-scrollbar-track': { background: 'transparent' },
      },
    },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: {
          textTransform: 'none',
          minHeight: 40,
          borderRadius: 12,
          paddingInline: 14,
          transition: 'background-color .15s, border-color .15s, color .15s, box-shadow .2s, transform .12s',
          '&:active': { transform: 'scale(0.97)' },
          ...focusRing,
        },
        sizeSmall: { minHeight: 32, paddingInline: 12, fontSize: '0.8125rem' },
        sizeLarge: { minHeight: 44, paddingInline: 18, fontSize: '0.875rem' },
        contained: { boxShadow: 'none', '&:hover': { boxShadow: 'none' } },
        containedPrimary: {
          color: 'var(--c-onmain)',
          boxShadow: 'none',
          '&:hover': { backgroundColor: 'var(--c-main2)' },
          '&.Mui-disabled': { backgroundColor: 'var(--c-main)', color: 'var(--c-onmain)', opacity: 0.45 },
        },
        outlined: {
          borderColor: line,
          color: 'var(--c-ink)',
          backgroundColor: 'var(--c-field)',
          '&:hover': { borderColor: 'var(--c-edge)', backgroundColor: 'color-mix(in srgb, var(--c-main) 8%, transparent)' },
        },
        text: { color: 'var(--c-soft)', '&:hover': { backgroundColor: 'var(--c-hover)' } },
        textError: { color: 'var(--c-late)', '&:hover': { backgroundColor: 'color-mix(in srgb, var(--c-late) 10%, transparent)' } },
        outlinedError: { color: 'var(--c-late)', borderColor: 'color-mix(in srgb, var(--c-late) 35%, transparent)', '&:hover': { borderColor: 'var(--c-late)', backgroundColor: 'color-mix(in srgb, var(--c-late) 10%, transparent)' } },
      },
    },
    MuiIconButton: {
      styleOverrides: {
        root: {
          borderRadius: 8,
          color: 'var(--c-soft)',
          transition: 'background-color .15s, color .15s, transform .12s',
          '&:hover': { backgroundColor: 'var(--c-track)', color: 'var(--c-ink)' },
          '&:active': { transform: 'scale(0.92)' },
          ...focusRing,
        },
      },
    },
    MuiFab: { styleOverrides: { root: { boxShadow: popShadow, ...focusRing } } },
    MuiLink: {
      defaultProps: { underline: 'hover' },
      styleOverrides: { root: { fontWeight: 550, color: 'var(--c-main)', ...focusRing } },
    },
    MuiListItemButton: { styleOverrides: { root: focusRing } },
    MuiPaper: {
      defaultProps: { elevation: 0 },
      styleOverrides: {
        root: { backgroundImage: 'none', backgroundColor: 'var(--c-paper)' },
        rounded: { borderRadius: 18 },
        outlined: { borderColor: line },
      },
    },
    MuiCard: {
      defaultProps: { variant: 'outlined' },
      styleOverrides: { root: { borderRadius: 18, borderColor: line, backgroundColor: 'var(--c-paper)' } },
    },
    MuiCardHeader: {
      styleOverrides: { title: { fontWeight: 600, fontSize: '0.9375rem', letterSpacing: '-0.01em' } },
    },
    MuiDialog: {
      styleOverrides: {
        paper: {
          borderRadius: 20,
          backgroundColor: 'var(--c-paper)',
          border: `1px solid ${line}`,
          boxShadow: '0 40px 80px -20px color-mix(in srgb, #2a1730 16%, transparent), 0 0 0 1px var(--c-line)',
          animation: `inkPop .25s ${ease} both`,
        },
      },
    },
    MuiBackdrop: {
      styleOverrides: { root: { '&:not(.MuiBackdrop-invisible)': { backgroundColor: 'rgba(26,14,32,0.5)', backdropFilter: 'blur(2px)' } } },
    },
    MuiDialogTitle: {
      styleOverrides: { root: { fontFamily: serif, fontWeight: 600, fontSize: '1.375rem', letterSpacing: '-0.01em' } },
    },
    MuiDrawer: {
      styleOverrides: { paper: { borderColor: line, backgroundColor: 'var(--c-paper)' } },
    },
    MuiChip: {
      styleOverrides: {
        root: { borderRadius: 7, fontWeight: 500, fontSize: 12, height: 24 },
        sizeSmall: { height: 22, fontSize: 11.5 },
        filled: { backgroundColor: 'var(--c-track)', color: 'var(--c-ink)' },
        outlined: { borderColor: line, color: 'var(--c-soft)' },
        colorPrimary: { '&.MuiChip-filled': { backgroundColor: 'var(--c-tint)', color: 'var(--c-main)' } },
        colorSuccess: { '&.MuiChip-filled': { backgroundColor: 'color-mix(in srgb, var(--c-good) 14%, transparent)', color: 'var(--c-good)' } },
        colorError: { '&.MuiChip-filled': { backgroundColor: 'color-mix(in srgb, var(--c-late) 14%, transparent)', color: 'var(--c-late)' } },
        colorWarning: { '&.MuiChip-filled': { backgroundColor: 'color-mix(in srgb, var(--c-warm) 14%, transparent)', color: 'var(--c-warm)' } },
        colorInfo: { '&.MuiChip-filled': { backgroundColor: 'var(--c-tint)', color: 'var(--c-main)' } },
      },
    },
    MuiTextField: { defaultProps: { size: 'small', variant: 'outlined' } },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          borderRadius: 12,
          backgroundColor: 'var(--c-field)',
          minHeight: 42,
          alignItems: 'center',
          transition: 'box-shadow .15s, background-color .15s',
          '& .MuiOutlinedInput-notchedOutline': { borderColor: line },
          '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: 'var(--c-edge)' },
          '&.Mui-focused': { backgroundColor: 'var(--c-field)', boxShadow: `0 0 0 3px ${mix('main', 18)}` },
          '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: 'var(--c-main)', borderWidth: 1 },
          '&.Mui-error .MuiOutlinedInput-notchedOutline': { borderColor: 'var(--c-late)' },
          '&.Mui-disabled': { backgroundColor: 'var(--c-hover)' },
          '&.Mui-disabled .MuiOutlinedInput-notchedOutline': { borderColor: line },
        },
        input: {
          padding: '9px 12px',
          lineHeight: 1.5,
          boxSizing: 'border-box',
          '&::placeholder': { color: 'var(--c-faint)', opacity: 1 },
          // The browser and MUI's dark mode both paint saved logins blue; keep the field's own colour.
          '&:-webkit-autofill, &:-webkit-autofill:hover, &:-webkit-autofill:focus': {
            WebkitBoxShadow: '0 0 0 100px var(--c-field) inset',
            WebkitTextFillColor: 'var(--c-ink)',
            caretColor: 'var(--c-ink)',
          },
        },
        inputSizeSmall: { padding: '9px 13px', fontSize: '0.875rem' },
        multiline: { padding: '10px 13px', '& textarea': { padding: 0 } },
      },
    },
    MuiInputBase: {
      styleOverrides: { input: { '&::placeholder': { color: 'var(--c-faint)', opacity: 1 } } },
    },
    MuiSelect: {
      styleOverrides: { select: { display: 'flex', alignItems: 'center', minHeight: '1.4375em' } },
    },
    MuiInputLabel: {
      styleOverrides: {
        root: { lineHeight: 1.4, color: 'var(--c-soft)', '&.Mui-focused': { color: 'var(--c-main)' } },
        outlined: { '&.MuiInputLabel-shrink': { transform: 'translate(14px, -9px) scale(0.78)' } },
        asterisk: { color: 'var(--c-late)' },
      },
    },
    MuiFormLabel: { styleOverrides: { asterisk: { color: 'var(--c-late)' } } },
    MuiFormHelperText: { styleOverrides: { root: { marginLeft: 2, fontSize: '0.75rem', color: 'var(--c-faint)' } } },
    MuiFormControlLabel: {
      styleOverrides: {
        root: { marginLeft: -2, marginRight: 0, alignItems: 'center' },
        label: { fontSize: '0.875rem', color: 'var(--c-soft)' },
      },
    },
    MuiCheckbox: {
      defaultProps: { color: 'primary' },
      styleOverrides: { root: { padding: 6, color: 'var(--c-faint)' } },
    },
    MuiRadio: { defaultProps: { color: 'primary' }, styleOverrides: { root: { color: 'var(--c-faint)' } } },
    MuiSwitch: {
      defaultProps: { color: 'primary' },
      styleOverrides: {
        switchBase: { '&.Mui-checked + .MuiSwitch-track': { backgroundColor: 'var(--c-main)', opacity: 1 } },
        track: { backgroundColor: 'var(--c-track)', opacity: 1 },
      },
    },
    MuiAlert: {
      styleOverrides: {
        root: { borderRadius: 10, border: '1px solid', alignItems: 'center', fontSize: '0.8125rem' },
        standardSuccess: { backgroundColor: 'color-mix(in srgb, var(--c-good) 10%, transparent)', color: 'var(--c-good)', borderColor: 'color-mix(in srgb, var(--c-good) 25%, transparent)', '& .MuiAlert-icon': { color: 'var(--c-good)' } },
        standardError: { backgroundColor: 'color-mix(in srgb, var(--c-late) 10%, transparent)', color: 'var(--c-late)', borderColor: 'color-mix(in srgb, var(--c-late) 25%, transparent)', '& .MuiAlert-icon': { color: 'var(--c-late)' } },
        standardWarning: { backgroundColor: 'color-mix(in srgb, var(--c-warm) 10%, transparent)', color: 'var(--c-warm)', borderColor: 'color-mix(in srgb, var(--c-warm) 25%, transparent)', '& .MuiAlert-icon': { color: 'var(--c-warm)' } },
        standardInfo: { backgroundColor: 'var(--c-tint)', color: 'var(--c-main)', borderColor: 'color-mix(in srgb, var(--c-main) 30%, transparent)', '& .MuiAlert-icon': { color: 'var(--c-main)' } },
      },
    },
    MuiTableContainer: { styleOverrides: { root: { borderRadius: 14 } } },
    MuiTableCell: {
      styleOverrides: {
        root: { borderColor: line, fontSize: '0.8125rem', paddingTop: 10, paddingBottom: 10 },
        head: {
          fontWeight: 500,
          fontSize: 12,
          color: 'var(--c-soft)',
          letterSpacing: 0,
          textTransform: 'none',
          backgroundColor: 'var(--c-raise)',
          borderColor: line,
          whiteSpace: 'nowrap',
        },
      },
    },
    MuiTableRow: {
      styleOverrides: {
        root: {
          transition: 'background-color .12s',
          '&.MuiTableRow-hover:hover': { backgroundColor: 'color-mix(in srgb, var(--c-main) 6%, transparent)' },
          '&:last-child td': { borderBottom: 0 },
        },
      },
    },
    MuiTablePagination: { styleOverrides: { root: { borderTop: `1px solid ${line}`, color: 'var(--c-soft)' } } },
    MuiTabs: {
      styleOverrides: {
        root: { minHeight: 40 },
        indicator: { backgroundColor: 'var(--c-main)', height: 2, borderRadius: 2 },
      },
    },
    MuiTab: {
      styleOverrides: {
        root: {
          textTransform: 'none',
          minHeight: 40,
          fontWeight: 550,
          fontSize: '0.8125rem',
          color: 'var(--c-soft)',
          '&.Mui-selected': { color: 'var(--c-ink)' },
        },
      },
    },
    MuiToggleButton: {
      styleOverrides: {
        root: {
          textTransform: 'none',
          borderColor: line,
          color: 'var(--c-soft)',
          fontWeight: 550,
          '&.Mui-selected': { backgroundColor: 'var(--c-tint)', color: 'var(--c-main)', '&:hover': { backgroundColor: 'var(--c-track)' } },
        },
      },
    },
    MuiTooltip: {
      defaultProps: { arrow: false },
      styleOverrides: {
        tooltip: {
          backgroundColor: 'var(--c-pop)',
          border: `1px solid ${line}`,
          color: 'var(--c-ink)',
          fontSize: 12,
          fontWeight: 500,
          borderRadius: 7,
          padding: '6px 9px',
          boxShadow: popShadow,
        },
      },
    },
    MuiMenu: {
      styleOverrides: {
        paper: {
          borderRadius: 12,
          backgroundColor: 'var(--c-pop)',
          border: `1px solid ${line}`,
          boxShadow: popShadow,
          marginTop: 4,
          animation: `inkPop .16s ${ease} both`,
        },
        list: { padding: 4 },
      },
    },
    MuiMenuItem: {
      styleOverrides: {
        root: {
          borderRadius: 7,
          fontSize: '0.8125rem',
          minHeight: 34,
          '&:hover': { backgroundColor: 'color-mix(in srgb, var(--c-main) 10%, transparent)' },
          '&.Mui-selected': { backgroundColor: 'var(--c-tint)', color: 'var(--c-main)', '&:hover': { backgroundColor: 'var(--c-track)' } },
        },
      },
    },
    MuiPopover: { styleOverrides: { paper: { backgroundColor: 'var(--c-pop)', boxShadow: popShadow, border: `1px solid ${line}` } } },
    MuiAutocomplete: {
      styleOverrides: {
        paper: { borderRadius: 12, backgroundColor: 'var(--c-pop)', border: `1px solid ${line}`, boxShadow: popShadow },
        option: { fontSize: '0.8125rem', borderRadius: 7, margin: '0 4px' },
      },
    },
    MuiLinearProgress: {
      styleOverrides: { root: { borderRadius: 999, backgroundColor: 'var(--c-track)' }, bar: { borderRadius: 999, backgroundColor: 'var(--c-main)' } },
    },
    MuiCircularProgress: { defaultProps: { color: 'inherit' } },
    MuiSkeleton: { styleOverrides: { root: { backgroundColor: 'var(--c-raise)' } } },
    MuiAvatar: {
      styleOverrides: { colorDefault: { backgroundColor: 'color-mix(in srgb, var(--c-main) 16%, transparent)', color: 'var(--c-ink)', fontWeight: 600 } },
    },
    MuiBadge: { styleOverrides: { colorPrimary: { backgroundColor: 'var(--c-main)', color: 'var(--c-onmain)' } } },
    MuiDivider: { styleOverrides: { root: { borderColor: line } } },
    MuiAccordion: {
      styleOverrides: {
        root: { border: `1px solid ${line}`, backgroundColor: 'var(--c-paper)', boxShadow: 'none', '&:before': { display: 'none' } },
      },
    },
    MuiSnackbarContent: {
      styleOverrides: { root: { backgroundColor: 'var(--c-pop)', color: 'var(--c-ink)', border: `1px solid ${line}`, borderRadius: 10 } },
    },
  },
})
}

export const themes = { light: buildTheme('light'), dark: buildTheme('dark') } as const
export const theme = themes.light
