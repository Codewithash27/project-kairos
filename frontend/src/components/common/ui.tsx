import CloseRoundedIcon from '@mui/icons-material/CloseRounded'
import KeyboardArrowDownRoundedIcon from '@mui/icons-material/KeyboardArrowDownRounded'
import ArrowForwardRoundedIcon from '@mui/icons-material/ArrowForwardRounded'
import type { SvgIconComponent } from '@mui/icons-material'
import { Box, ButtonBase, Menu, MenuItem, Stack, Typography, type SxProps, type Theme } from '@mui/material'
import { useEffect, useRef, useState, type ReactNode } from 'react'

import { cardShadow, mono, serif } from '../../theme/theme'
import { mix } from '../../theme/tokens'

/**
 * Shared building blocks: page title, stat card, section card,
 * pill, view tabs and filter chips. Pages use these so every screen has the same look and spacing.
 */

/** Counts a plain number (e.g. "1,250") up from 0 when it appears or changes. */
export function CountUp({ value, duration = 700 }: { value: ReactNode; duration?: number }) {
  const text = typeof value === 'number' ? String(value) : typeof value === 'string' ? value : null
  const target = text && /^[\d,]+$/.test(text) ? Number(text.replace(/,/g, '')) : null
  const [shown, setShown] = useState(target ?? 0)
  const from = useRef(0)
  useEffect(() => {
    if (target === null) return
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduce || target === 0) {
      setShown(target)
      return
    }
    const start = performance.now()
    const begin = from.current
    let frame = 0
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration)
      const eased = 1 - Math.pow(1 - p, 3)
      setShown(Math.round(begin + (target - begin) * eased))
      if (p < 1) frame = requestAnimationFrame(tick)
      else from.current = target
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [target, duration])
  if (target === null) return <>{value}</>
  return <>{text?.includes(',') ? shown.toLocaleString('en-IN') : shown}</>
}

export type Tone = 'default' | 'good' | 'attention' | 'warning' | 'dark'

/** Quiet tints for icon tiles, so a row of numbers can be told apart. */
export type Accent = 'blue' | 'cyan' | 'violet' | 'mint' | 'amber' | 'rose'
const ACCENT_TOKEN: Record<Accent, string> = { blue: 'main', cyan: 'info', violet: 'violet', mint: 'good', amber: 'warm', rose: 'late' }
const TONE_ACCENT: Record<Tone, Accent> = { default: 'blue', good: 'mint', attention: 'rose', warning: 'amber', dark: 'violet' }

const cardBorder = '1px solid var(--c-line)'

/** The paper card used everywhere. */
export const glassSx = {
  border: cardBorder,
  bgcolor: 'var(--c-paper)',
  boxShadow: cardShadow,
} as const

export function PageHeader({
  title,
  subtitle,
  eyebrow,
  actions,
  children,
}: {
  title: ReactNode
  subtitle?: ReactNode
  eyebrow?: ReactNode
  actions?: ReactNode
  children?: ReactNode
}) {
  return (
    <Stack spacing={2} sx={{ minWidth: 0 }}>
      <Stack direction="row" spacing={2} sx={{ alignItems: 'flex-start', justifyContent: 'space-between', minWidth: 0 }}>
        <PageTitle eyebrow={eyebrow} title={title} subtitle={subtitle} />
        {actions ? (
          <Stack direction="row" spacing={0.75} useFlexGap sx={{ flexWrap: 'wrap', alignItems: 'center', flexShrink: 0 }}>
            {actions}
          </Stack>
        ) : null}
      </Stack>
      {children}
    </Stack>
  )
}

export function IconTile({ icon: Icon, tone = 'default', size = 32, accent }: { icon: SvgIconComponent; tone?: Tone; size?: number; accent?: Accent }) {
  const color = ACCENT_TOKEN[accent ?? TONE_ACCENT[tone]]
  return (
    <Box
      sx={{
        width: size,
        height: size,
        borderRadius: size > 36 ? '12px' : '9px',
        bgcolor: mix(color, 14),
        color: `var(--c-${color})`,
        display: 'grid',
        placeItems: 'center',
        flexShrink: 0,
      }}
    >
      <Icon sx={{ fontSize: size * 0.52 }} />
    </Box>
  )
}

/** One number with a label: gradient icon tile, big number, coloured hint and a soft accent glow. */
export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = 'default',
  accent,
  onClick,
  active,
}: {
  label: ReactNode
  value: ReactNode
  hint?: ReactNode
  icon: SvgIconComponent
  tone?: Tone
  accent?: Accent
  onClick?: () => void
  active?: boolean
  featured?: boolean
}) {
  const color = ACCENT_TOKEN[accent ?? TONE_ACCENT[tone]]
  const clickable = Boolean(onClick)
  return (
    <Box
      role={clickable ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      aria-pressed={clickable ? active : undefined}
      onClick={onClick}
      onKeyDown={(event) => {
        if (clickable && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault()
          onClick?.()
        }
      }}
      sx={{
        position: 'relative',
        overflow: 'hidden',
        display: 'flex',
        alignItems: 'center',
        gap: 1.5,
        px: 1.75,
        py: 1.4,
        borderRadius: '18px',
        ...glassSx,
        borderColor: active ? 'var(--c-main)' : 'var(--c-line)',
        cursor: clickable ? 'pointer' : 'default',
        minWidth: 0,
        height: '100%',
        boxSizing: 'border-box',
        transition: 'border-color .2s, transform .25s, box-shadow .25s',
        ...(clickable && { '&:hover': { transform: 'translateY(-2px)', borderColor: 'var(--c-edge)' } }),
        ...(clickable && { '&:focus-visible': { outline: '2px solid var(--c-main)', outlineOffset: 2 } }),
        '@media (prefers-reduced-motion: reduce)': { '&:hover': { transform: 'none' } },
      }}
    >
      <Box
        sx={{
          width: 40,
          height: 40,
          flexShrink: 0,
          borderRadius: '12px',
          display: 'grid',
          placeItems: 'center',
          color: `var(--c-${color})`,
          bgcolor: mix(color, 13),
        }}
      >
        <Icon sx={{ fontSize: 21 }} />
      </Box>
      <Box sx={{ minWidth: 0, position: 'relative', zIndex: 1 }}>
        <Typography noWrap sx={{ fontSize: 12.5, fontWeight: 500, color: 'text.secondary' }}>
          {label}
        </Typography>
        <Typography
          sx={{
            fontSize: { xs: 22, sm: 24 },
            fontWeight: 620,
            letterSpacing: '-0.015em',
            lineHeight: 1.2,
            fontVariantNumeric: 'tabular-nums',
            color: tone === 'attention' ? 'var(--c-late)' : 'text.primary',
          }}
        >
          <CountUp value={value} />
        </Typography>
        {hint ? (
          <Typography noWrap sx={{ fontSize: 13, color: 'text.secondary', pr: clickable ? 2 : 0 }}>
            {hint}
          </Typography>
        ) : null}
      </Box>
      {clickable ? (
        <ArrowForwardRoundedIcon
          sx={{ position: 'absolute', right: 14, top: 14, fontSize: 16, color: 'text.secondary', zIndex: 1 }}
        />
      ) : null}
    </Box>
  )
}

export function SectionCard({
  title,
  hint,
  action,
  children,
  fill,
  padded = true,
  sx,
}: {
  title?: ReactNode
  hint?: ReactNode
  action?: ReactNode
  children: ReactNode
  fill?: boolean
  padded?: boolean
  sx?: SxProps<Theme>
}) {
  return (
    <Box
      sx={[
        {
          borderRadius: '18px',
          ...glassSx,
          minWidth: 0,
          height: fill ? '100%' : undefined,
          boxSizing: 'border-box',
          overflow: 'hidden',
        },
        ...(Array.isArray(sx) ? sx : sx ? [sx] : []),
      ]}
    >
      {title ? (
        <Stack
          direction="row"
          spacing={1.5}
          sx={{
            alignItems: 'center',
            justifyContent: 'space-between',
            px: { xs: 1.5, sm: 2 },
            minHeight: 48,
            py: 1.25,
            borderBottom: cardBorder,
          }}
        >
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontWeight: 600, fontSize: '0.875rem', letterSpacing: '-0.01em' }}>{title}</Typography>
            {hint ? <Typography sx={{ color: 'text.secondary', fontSize: 12 }}>{hint}</Typography> : null}
          </Box>
          {action}
        </Stack>
      ) : null}
      <Box sx={{ p: padded ? { xs: 1.5, sm: 2 } : 0 }}>{children}</Box>
    </Box>
  )
}

const PILL: Record<Tone, { bg: string; fg: string; dot: string }> = {
  default: { bg: 'var(--c-raise)', fg: 'var(--c-soft)', dot: 'var(--c-track)' },
  good: { bg: 'color-mix(in srgb, var(--c-good) 14%, transparent)', fg: 'var(--c-good)', dot: 'var(--c-good)' },
  attention: { bg: 'color-mix(in srgb, var(--c-late) 14%, transparent)', fg: 'var(--c-late)', dot: 'var(--c-late)' },
  warning: { bg: 'color-mix(in srgb, var(--c-warm) 14%, transparent)', fg: 'var(--c-warm)', dot: 'var(--c-warm)' },
  dark: { bg: 'color-mix(in srgb, var(--c-main) 14%, transparent)', fg: 'var(--c-main)', dot: 'var(--c-main)' },
}

export function Pill({ label, tone = 'default', dot = false }: { label: ReactNode; tone?: Tone; dot?: boolean }) {
  const c = PILL[tone]
  return (
    <Box
      component="span"
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 0.6,
        px: 1,
        height: 24,
        borderRadius: '8px',
        bgcolor: c.bg,
        color: c.fg,
        fontSize: 13,
        fontWeight: 500,
        whiteSpace: 'nowrap',
      }}
    >
      {dot ? <Box component="span" sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: c.dot }} /> : null}
      {label}
    </Box>
  )
}

/** Page title: the name in the serif, a count and one short line about the page. */
export function PageTitle({
  title,
  subtitle,
  count,
}: {
  eyebrow?: ReactNode
  title: ReactNode
  subtitle?: ReactNode
  icon?: SvgIconComponent
  count?: ReactNode
}) {
  return (
    <Box sx={{ flex: 1, minWidth: 0 }}>
      <Stack direction="row" spacing={1.25} sx={{ alignItems: 'baseline', minWidth: 0 }}>
        <Typography variant="h1" noWrap sx={{ fontSize: { xs: '1.625rem', sm: '2rem' } }}>
          {title}
        </Typography>
        {count !== undefined && count !== null ? (
          <Typography sx={{ color: 'text.secondary', fontSize: 15, fontVariantNumeric: 'tabular-nums' }}>{count}</Typography>
        ) : null}
      </Stack>
      {subtitle ? (
        <Typography noWrap sx={{ color: 'text.secondary', fontSize: 14, maxWidth: '72ch', display: { xs: 'none', sm: 'block' } }}>
          {subtitle}
        </Typography>
      ) : null}
    </Box>
  )
}

export function TonePill({ label, bg, color }: { label: string; bg?: string; color?: string }) {
  const fg = color ?? 'var(--c-soft)'
  return (
    <Box
      component="span"
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 0.6,
        px: 1,
        height: 24,
        borderRadius: '8px',
        bgcolor: bg ?? 'var(--c-raise)',
        color: fg,
        fontSize: 13,
        fontWeight: 500,
        whiteSpace: 'nowrap',
      }}
    >
      <Box component="span" sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: fg }} />
      {label || '—'}
    </Box>
  )
}

/** Record code (HIRING-0037) in mono so codes line up and scan like IDs. */
export function MonoId({ children, sx }: { children: ReactNode; sx?: SxProps<Theme> }) {
  return (
    <Box
      component="span"
      sx={[
        { fontFamily: mono, fontSize: 11.5, color: 'text.secondary', letterSpacing: '-0.01em', whiteSpace: 'nowrap' },
        ...(Array.isArray(sx) ? sx : sx ? [sx] : []),
      ]}
    >
      {children}
    </Box>
  )
}

/** Initials avatar with the look's soft tint. */
export function NameAvatar({ name, size = 28 }: { name: string; size?: number }) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  const initials = parts.length === 0 ? '?' : parts.length === 1 ? parts[0].slice(0, 2) : `${parts[0][0]}${parts[parts.length - 1][0]}`
  return (
    <Box
      aria-hidden
      sx={{
        width: size,
        height: size,
        borderRadius: size > 30 ? '12px' : '9px',
        flexShrink: 0,
        display: 'grid',
        placeItems: 'center',
        bgcolor: 'var(--c-tint)',
        color: 'var(--c-main)',
        fontSize: size * 0.37,
        fontWeight: 600,
        textTransform: 'uppercase',
      }}
    >
      {initials}
    </Box>
  )
}

function greeting() {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

/** Greeting row at the top of overview pages: date, greeting, one-line summary, actions. */
export function HeroBanner({
  name,
  summary,
  actions,
  eyebrow,
}: {
  name?: string
  summary?: ReactNode
  actions?: ReactNode
  eyebrow?: ReactNode
}) {
  const first = name?.trim().split(/\s+/)[0]
  const date = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
  return (
    <Box
      sx={{
        py: { xs: 0.5, sm: 1 },
      }}
    >
      <Stack
        direction={{ xs: 'column', md: 'row' }}
        spacing={2}
        sx={{ position: 'relative', alignItems: { md: 'flex-end' }, justifyContent: 'space-between' }}
      >
        <Box sx={{ minWidth: 0 }}>
          <Typography sx={{ fontSize: 14, color: 'text.secondary' }}>{eyebrow ?? date}</Typography>
          <Typography sx={{ fontFamily: serif, fontSize: { xs: 27, sm: 34 }, fontWeight: 600, letterSpacing: '-0.01em', mt: 0.25, lineHeight: 1.2 }}>
            {greeting()}
            {first ? `, ${first}` : null}
          </Typography>
          {summary ? <Typography sx={{ color: 'text.secondary', mt: 0.75, fontSize: 14, maxWidth: '60ch' }}>{summary}</Typography> : null}
        </Box>
        {actions ? (
          <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap', flexShrink: 0 }}>
            {actions}
          </Stack>
        ) : null}
      </Stack>
    </Box>
  )
}

export type ViewOption<V extends string> = { value: V; label: ReactNode; count?: number; tone?: 'attention' }

/** Saved-view tabs under a page title (All / Due today / Overdue …). Underline marks the open one. */
export function ViewTabs<V extends string>({
  value,
  onChange,
  options,
  label,
  end,
}: {
  value: V
  onChange: (value: V) => void
  options: ViewOption<V>[]
  label: string
  end?: ReactNode
}) {
  return (
    <Stack
      direction="row"
      sx={{ alignItems: 'center', borderBottom: cardBorder, minWidth: 0, gap: 1 }}
    >
      <Stack
        role="tablist"
        aria-label={label}
        direction="row"
        sx={{ gap: { xs: 1.75, sm: 2.25 }, overflowX: 'auto', flex: 1, minWidth: 0, scrollbarWidth: 'none', '&::-webkit-scrollbar': { display: 'none' } }}
      >
        {options.map((option) => {
          const active = option.value === value
          return (
            <ButtonBase
              key={option.value}
              role="tab"
              aria-selected={active}
              onClick={() => onChange(option.value)}
              sx={{
                position: 'relative',
                gap: 0.75,
                height: 38,
                flexShrink: 0,
                fontFamily: 'inherit',
                fontSize: 14,
                fontWeight: 550,
                color: active ? 'text.primary' : 'text.secondary',
                transition: 'color .12s',
                '&:hover': { color: 'text.primary' },
                '&::after': {
                  content: '""',
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  bottom: -1,
                  height: 2,
                  borderRadius: 2,
                  bgcolor: active ? 'var(--c-main)' : 'transparent',
                  transition: 'all .2s',
                },
                '&:focus-visible': { outline: '2px solid var(--c-main)', outlineOffset: 2 },
              }}
            >
              {option.label}
              {option.count !== undefined ? (
                <Box
                  component="span"
                  sx={{
                    fontSize: 11.5,
                    fontVariantNumeric: 'tabular-nums',
                    color: option.tone === 'attention' && option.count > 0 ? 'var(--c-late)' : active ? 'var(--c-main)' : 'var(--c-faint)',
                    px: 0.6,
                    py: '1px',
                    borderRadius: '6px',
                    bgcolor: option.tone === 'attention' && option.count > 0 ? 'color-mix(in srgb, var(--c-late) 14%, transparent)' : active ? 'color-mix(in srgb, var(--c-main) 18%, transparent)' : 'var(--c-raise)',
                  }}
                >
                  {option.count}
                </Box>
              ) : null}
            </ButtonBase>
          )
        })}
      </Stack>
      {end ? <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', flexShrink: 0, pb: 0.5 }}>{end}</Stack> : null}
    </Stack>
  )
}

export type ChipOption = { value: string; label: ReactNode }

/**
 * Compact filter: dashed chip "Status ▾" when empty; filled "Status: Hot ×" when set.
 * Opens a menu of options. `emptyValue` is the value meaning "no filter" (default '').
 */
export function FilterChip({
  label,
  value,
  options,
  onChange,
  emptyValue = '',
  clearable = true,
  icon: Icon,
}: {
  label: string
  value: string
  options: ChipOption[]
  onChange: (value: string) => void
  emptyValue?: string
  clearable?: boolean
  icon?: SvgIconComponent
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const set = value !== emptyValue && value !== ''
  const current = options.find((option) => option.value === value)
  return (
    <>
      <ButtonBase
        aria-haspopup="menu"
        aria-label={`${label}${set && current ? `: ${typeof current.label === 'string' ? current.label : value}` : ''}`}
        onClick={(event) => setAnchor(event.currentTarget)}
        sx={{
          height: 40,
          pl: 1.25,
          pr: set && clearable ? 0.5 : 1,
          gap: 0.6,
          borderRadius: '12px',
          fontFamily: 'inherit',
          fontSize: 14,
          fontWeight: 500,
          whiteSpace: 'nowrap',
          flexShrink: 0,
          border: set ? '1px solid color-mix(in srgb, var(--c-main) 40%, transparent)' : '1px solid var(--c-line)',
          bgcolor: set ? 'color-mix(in srgb, var(--c-main) 14%, transparent)' : 'var(--c-field)',
          color: set ? 'var(--c-main)' : 'text.secondary',
          transition: 'border-color .12s, background-color .12s, color .12s',
          '&:hover': { borderColor: set ? 'var(--c-main)' : 'color-mix(in srgb, var(--c-main) 45%, transparent)', color: set ? 'var(--c-main)' : 'text.primary' },
          '&:focus-visible': { outline: '2px solid var(--c-main)', outlineOffset: 2 },
        }}
      >
        {Icon ? <Icon sx={{ fontSize: 16 }} /> : null}
        {set ? (
          <>
            <Box component="span" sx={{ color: 'var(--c-main)' }}>
              {label}:
            </Box>
            <Box component="span" sx={{ maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {current?.label ?? value}
            </Box>
          </>
        ) : (
          label
        )}
        {set && clearable ? (
          <Box
            component="span"
            role="button"
            aria-label={`Clear ${label}`}
            onClick={(event) => {
              event.stopPropagation()
              onChange(emptyValue)
            }}
            sx={{ display: 'grid', placeItems: 'center', width: 20, height: 20, borderRadius: '4px', '&:hover': { bgcolor: 'color-mix(in srgb, var(--c-main) 22%, transparent)' } }}
          >
            <CloseRoundedIcon sx={{ fontSize: 14 }} />
          </Box>
        ) : (
          <KeyboardArrowDownRoundedIcon sx={{ fontSize: 16 }} />
        )}
      </ButtonBase>
      <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)} slotProps={{ paper: { sx: { minWidth: 180, maxHeight: 360 } } }}>
        {options.map((option) => (
          <MenuItem
            key={option.value}
            selected={option.value === value}
            onClick={() => {
              onChange(option.value)
              setAnchor(null)
            }}
          >
            {option.label}
          </MenuItem>
        ))}
      </Menu>
    </>
  )
}
