import { glassSx } from './ui'
import InboxOutlinedIcon from '@mui/icons-material/InboxOutlined'
import SearchRoundedIcon from '@mui/icons-material/SearchRounded'
import type { SvgIconComponent } from '@mui/icons-material'
import {
  Box,
  IconButton,
  InputBase,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Tooltip,
  Typography,
  useMediaQuery,
} from '@mui/material'
import { useTheme } from '@mui/material/styles'
import type { ReactNode } from 'react'

/**
 * One table design for every list in the CRM:
 * card shell, toolbar (search, filters, count, actions), sticky header,
 * row actions that appear on hover, card rows on phones, and an empty state.
 */

export type Column<T> = {
  key: string
  label: string
  render: (row: T) => ReactNode
  width?: number | string
  align?: 'left' | 'right' | 'center'
  /** Hide on screens narrower than this breakpoint (desktop table only). */
  hideBelow?: 'md' | 'lg' | 'xl'
}

export function DataTable<T>({
  rows,
  columns,
  getRowId,
  onRowClick,
  rowActions,
  search,
  onSearch,
  searchPlaceholder = 'Search…',
  filters,
  actions,
  countLabel,
  empty,
  mobileTitle,
  mobileMeta,
  mobileAside,
}: {
  rows: T[]
  columns: Column<T>[]
  getRowId: (row: T) => string
  onRowClick?: (row: T) => void
  rowActions?: (row: T) => ReactNode
  search?: string
  onSearch?: (value: string) => void
  searchPlaceholder?: string
  filters?: ReactNode
  actions?: ReactNode
  countLabel?: ReactNode
  empty?: { icon?: SvgIconComponent; title: string; hint?: string; action?: ReactNode }
  /** Phone card layout: main line, small line under it, and right-side slot (pill). */
  mobileTitle?: (row: T) => ReactNode
  mobileMeta?: (row: T) => ReactNode
  mobileAside?: (row: T) => ReactNode
}) {
  const theme = useTheme()
  const phone = useMediaQuery(theme.breakpoints.down('md'))
  const EmptyIcon = empty?.icon ?? InboxOutlinedIcon
  const hasToolbar = Boolean(onSearch || filters || actions || countLabel)

  return (
    <Box
      sx={{
        ...glassSx,
        borderRadius: '16px',
        overflow: 'hidden',
        minWidth: 0,
      }}
    >
      {hasToolbar ? (
        <Stack
          direction={{ xs: 'column', md: 'row' }}
          spacing={1}
          useFlexGap
          sx={{
            alignItems: { md: 'center' },
            px: { xs: 1.25, sm: 1.5 },
            py: 1,
            borderBottom: '1px solid',
            borderColor: 'divider',
            flexWrap: 'wrap',
          }}
        >
          {onSearch ? (
            <Stack
              direction="row"
              spacing={1}
              sx={{
                alignItems: 'center',
                px: 1,
                height: 30,
                width: { xs: '100%', md: 240 },
                borderRadius: '7px',
                border: '1px solid',
                borderColor: 'divider',
                bgcolor: 'var(--c-raise)',
                transition: 'border-color .15s, box-shadow .15s',
                '&:focus-within': { borderColor: 'var(--c-main)', boxShadow: '0 0 0 3px color-mix(in srgb, var(--c-violet) 12%, transparent)' },
              }}
            >
              <SearchRoundedIcon sx={{ fontSize: 16, color: 'text.secondary' }} />
              <InputBase
                value={search ?? ''}
                onChange={(e) => onSearch(e.target.value)}
                placeholder={searchPlaceholder}
                inputProps={{ 'aria-label': searchPlaceholder }}
                sx={{ flex: 1, fontSize: 12.5 }}
              />
            </Stack>
          ) : null}
          {filters ? (
            <Stack direction="row" spacing={0.75} useFlexGap sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
              {filters}
            </Stack>
          ) : null}
          <Box sx={{ flex: 1, display: { xs: 'none', md: 'block' } }} />
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
            {countLabel ? (
              <Typography sx={{ fontSize: 12, color: 'text.secondary', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                {countLabel}
              </Typography>
            ) : (
              <span />
            )}
            {actions ? (
              <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                {actions}
              </Stack>
            ) : null}
          </Stack>
        </Stack>
      ) : null}

      {rows.length === 0 ? (
        <Stack spacing={1} sx={{ alignItems: 'center', textAlign: 'center', py: 7, px: 2, animation: 'inkFade .3s both' }}>
          <Box
            sx={{
              width: 40,
              height: 40,
              borderRadius: '14px',
              display: 'grid',
              placeItems: 'center',
              border: '1px solid var(--c-line)',
              color: 'var(--c-faint)',
              mb: 0.5,
            }}
          >
            <EmptyIcon />
          </Box>
          <Typography sx={{ fontWeight: 600, fontSize: 14 }}>{empty?.title ?? 'Nothing here yet'}</Typography>
          {empty?.hint ? <Typography sx={{ color: 'text.secondary', fontSize: 13, maxWidth: 380 }}>{empty.hint}</Typography> : null}
          {empty?.action ? <Box sx={{ pt: 1 }}>{empty.action}</Box> : null}
        </Stack>
      ) : phone && mobileTitle ? (
        <Box className="ink-stagger">
          {rows.map((row, i) => (
            <Stack
              key={getRowId(row)}
              direction="row"
              spacing={1.25}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              sx={{
                alignItems: 'center',
                px: 1.5,
                py: 1.1,
                borderTop: i ? '1px solid var(--c-line)' : 0,
                cursor: onRowClick ? 'pointer' : 'default',
                '&:active': onRowClick ? { bgcolor: 'var(--c-hover)' } : {},
              }}
            >
              <Box sx={{ flex: 1, minWidth: 0 }}>
                {mobileTitle(row)}
                {mobileMeta ? <Box sx={{ mt: 0.25, color: 'text.secondary', fontSize: 12 }}>{mobileMeta(row)}</Box> : null}
              </Box>
              {mobileAside ? <Box sx={{ flexShrink: 0 }}>{mobileAside(row)}</Box> : null}
              {rowActions ? (
                <Stack direction="row" spacing={0.25} sx={{ flexShrink: 0 }} onClick={(e) => e.stopPropagation()}>
                  {rowActions(row)}
                </Stack>
              ) : null}
            </Stack>
          ))}
        </Box>
      ) : (
        <Box sx={{ overflowX: 'auto' }}>
          <Table size="small" stickyHeader sx={{ minWidth: 720 }}>
            <TableHead>
              <TableRow>
                {columns.map((col, index) => (
                  <TableCell
                    key={col.key}
                    align={col.align}
                    sx={{
                      // The first column takes the spare width; the rest hug their content,
                      // so the row actions sit close to the data instead of far right.
                      width: col.width ?? (index === 0 ? 'auto' : '1%'),
                      whiteSpace: 'nowrap',
                      pr: index === columns.length - 1 ? 2 : 4,
                      display: col.hideBelow ? { xs: 'none', [col.hideBelow]: 'table-cell' } : undefined,
                    }}
                  >
                    {col.label}
                  </TableCell>
                ))}
                {rowActions ? <TableCell align="right" sx={{ width: '1%' }} aria-label="Actions" /> : null}
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((row) => (
                <TableRow
                  key={getRowId(row)}
                  hover
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  sx={{
                    cursor: onRowClick ? 'pointer' : 'default',
                    '& .row-actions': { opacity: 0, transition: 'opacity .12s' },
                    '&:hover .row-actions, &:focus-within .row-actions': { opacity: 1 },
                    '@media (hover: none)': { '& .row-actions': { opacity: 1 } },
                  }}
                >
                  {columns.map((col, index) => (
                    <TableCell
                      key={col.key}
                      align={col.align}
                      sx={{
                        display: col.hideBelow ? { xs: 'none', [col.hideBelow]: 'table-cell' } : undefined,
                        py: 0.9,
                        pr: index === columns.length - 1 ? 2 : 4,
                        whiteSpace: index === 0 ? undefined : 'nowrap',
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      {col.render(row)}
                    </TableCell>
                  ))}
                  {rowActions ? (
                    <TableCell align="right" sx={{ whiteSpace: 'nowrap', py: 0.25, width: '1%' }} onClick={(e) => e.stopPropagation()}>
                      <Stack className="row-actions" direction="row" spacing={0.25} sx={{ justifyContent: 'flex-end' }}>
                        {rowActions(row)}
                      </Stack>
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Box>
      )}
    </Box>
  )
}

/** Square icon action with tooltip — used instead of text buttons. */
export function ActionIcon({
  title,
  icon: Icon,
  onClick,
  tone = 'default',
  disabled,
  primary,
}: {
  title: string
  icon: SvgIconComponent
  onClick?: () => void
  tone?: 'default' | 'danger'
  disabled?: boolean
  primary?: boolean
}) {
  return (
    <Tooltip title={title}>
      <span>
        <IconButton
          size="small"
          aria-label={title}
          onClick={onClick}
          disabled={disabled}
          sx={
            primary
              ? {
                  width: 32,
                  height: 32,
                  borderRadius: '9px',
                  bgcolor: 'var(--c-main)',
                  boxShadow: '0 6px 18px -8px color-mix(in srgb, var(--c-main) 80%, transparent)',
                  color: 'var(--c-onmain)',
                  '&:hover': { filter: 'brightness(1.1)', color: 'var(--c-onmain)' },
                  '&.Mui-disabled': { bgcolor: 'var(--c-track)', color: 'var(--c-soft)' },
                }
              : {
                  width: 28,
                  height: 28,
                  borderRadius: '6px',
                  color: tone === 'danger' ? 'var(--c-faint)' : 'var(--c-soft)',
                  '&:hover': tone === 'danger' ? { bgcolor: 'color-mix(in srgb, var(--c-late) 14%, transparent)', color: 'var(--c-late)' } : { bgcolor: 'var(--c-raise)', color: 'var(--c-ink)' },
                }
          }
        >
          <Icon sx={{ fontSize: primary ? 18 : 17 }} />
        </IconButton>
      </span>
    </Tooltip>
  )
}

/** Segmented filter (e.g. All · Active · Inactive) with a sliding highlight. */
export function Segmented<V extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: V
  options: { value: V; label: string; count?: number }[]
  onChange: (value: V) => void
  label: string
}) {
  const index = Math.max(0, options.findIndex((o) => o.value === value))
  return (
    <Box
      role="radiogroup"
      aria-label={label}
      sx={{
        position: 'relative',
        display: 'inline-grid',
        gridTemplateColumns: `repeat(${options.length}, auto)`,
        p: '2px',
        borderRadius: '7px',
        bgcolor: 'var(--c-raise)',
      }}
    >
      {options.map((option, i) => {
        const active = i === index
        return (
          <Box
            key={option.value}
            component="button"
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option.value)}
            sx={{
              position: 'relative',
              zIndex: 1,
              border: 0,
              cursor: 'pointer',
              font: 'inherit',
              fontWeight: 500,
              fontSize: 12,
              color: active ? 'var(--c-ink)' : 'var(--c-faint)',
              px: 1.25,
              height: 24,
              borderRadius: '5px',
              bgcolor: active ? 'var(--c-paper)' : 'transparent',
              boxShadow: active ? '0 0 0 1px var(--c-line)' : 'none',
              transition: 'all .2s cubic-bezier(0.22, 1, 0.36, 1)',
              whiteSpace: 'nowrap',
              '&:hover': { color: 'var(--c-ink)' },
              '&:focus-visible': { outline: '2px solid var(--c-main)', outlineOffset: 1 },
            }}
          >
            {option.label}
            {option.count !== undefined ? (
              <Box component="span" sx={{ ml: 0.75, color: 'var(--c-soft)', fontVariantNumeric: 'tabular-nums' }}>
                {option.count}
              </Box>
            ) : null}
          </Box>
        )
      })}
    </Box>
  )
}
