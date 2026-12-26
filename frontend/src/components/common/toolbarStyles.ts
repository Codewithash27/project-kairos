/** Every toolbar control (icon buttons, search, filter chips) shares this height so rows line up. */
export const CONTROL_HEIGHT = 40
export const CONTROL_RADIUS = '12px'

/** Search box used in page toolbars. */
export const searchBoxSx = {
  alignItems: 'center',
  px: 1.25,
  height: CONTROL_HEIGHT,
  width: { xs: '100%', sm: 300 },
  order: { xs: -1, sm: 0 },
  borderRadius: CONTROL_RADIUS,
  border: '1px solid var(--c-line)',
  bgcolor: 'var(--c-field)',
  transition: 'border-color .15s, box-shadow .15s',
  '&:focus-within': { borderColor: 'var(--c-main)', boxShadow: 'inset 0 0 0 1px var(--c-main)' },
} as const

/** Quiet outlined toolbar icon (columns, import, settings…). */
export const toolbarIconSx = {
  width: CONTROL_HEIGHT,
  height: CONTROL_HEIGHT,
  borderRadius: CONTROL_RADIUS,
  border: '1px solid var(--c-line)',
  bgcolor: 'var(--c-paper)',
  color: 'var(--c-soft)',
  transition: 'background-color .12s, border-color .12s, color .12s',
  '&:hover': { bgcolor: 'var(--c-hover)', borderColor: 'var(--c-line)', color: 'var(--c-ink)' },
  '&.Mui-disabled': { bgcolor: 'var(--c-hover)', color: 'var(--c-soft)' },
} as const

/** Same shape as toolbarIconSx; kept for older imports. */
export const toolbarIconOutlinedSx = toolbarIconSx

/** The one main action on a page (create). */
export const toolbarPrimarySx = {
  width: CONTROL_HEIGHT,
  height: CONTROL_HEIGHT,
  borderRadius: CONTROL_RADIUS,
  bgcolor: 'var(--c-main)',
  color: 'var(--c-onmain)',
  transition: 'filter .15s, box-shadow .2s, transform .12s',
  '&:hover': { bgcolor: 'var(--c-main2)', color: 'var(--c-onmain)' },
  '&:active': { transform: 'scale(0.94)' },
  '&.Mui-disabled': { bgcolor: 'var(--c-raise)', color: 'var(--c-faint)' },
} as const
