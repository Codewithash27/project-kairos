import { Pagination, Stack, Typography } from '@mui/material'

type Props = {
  page: number
  perPage: number
  total: number
  /** What the rows are called, e.g. "leads". */
  noun: string
  compact?: boolean
  onChange: (page: number) => void
}

/** Footer of a list that is loaded page by page: "Showing 13–24 of 260 leads" and the page buttons. */
export function Pager({ page, perPage, total, noun, compact, onChange }: Props) {
  const pages = Math.max(1, Math.ceil(total / perPage))
  const first = (page - 1) * perPage + 1
  return (
    <Stack
      direction="row"
      spacing={1}
      sx={{ px: 2, py: 1.25, alignItems: 'center', color: 'text.secondary', borderTop: '1px solid var(--c-line)' }}
    >
      <Typography variant="body2" sx={{ flex: 1, fontVariantNumeric: 'tabular-nums' }}>
        {total ? `Showing ${Math.min(first, total)}–${Math.min(page * perPage, total)} of ${total} ${noun}` : `No ${noun}`}
      </Typography>
      {pages > 1 ? (
        <Pagination
          count={pages}
          page={Math.min(page, pages)}
          onChange={(_event, next) => onChange(next)}
          size="small"
          shape="rounded"
          siblingCount={compact ? 0 : 1}
          sx={{
            '& .MuiPaginationItem-root': { color: 'var(--c-soft)', borderRadius: '8px', fontVariantNumeric: 'tabular-nums' },
            '& .MuiPaginationItem-root:hover': { bgcolor: 'color-mix(in srgb, var(--c-main) 10%, transparent)', color: 'var(--c-ink)' },
            '& .MuiPaginationItem-root.Mui-selected': {
              color: 'var(--c-onmain)',
              bgcolor: 'var(--c-main)',
              boxShadow: '0 6px 16px -8px color-mix(in srgb, var(--c-main) 90%, transparent)',
            },
          }}
        />
      ) : null}
    </Stack>
  )
}
