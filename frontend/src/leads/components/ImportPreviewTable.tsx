import { Box, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from '@mui/material'
import { useState } from 'react'

import { Segmented } from '../../components/common/DataTable'
import { Pill } from '../../components/common/ui'

type RowResult = 'new' | 'repeat' | 'left_out'

export type ImportPreview = {
  created: number
  skipped: number
  repeated: number
  columns: { label: string; file_name: string; is_new: boolean }[]
  rows: { row: number; result: RowResult; note: string; owner_name: string; cells: string[] }[]
  ignored_columns: string[]
}

const RESULT = {
  new: { label: 'New', tone: 'good' },
  repeat: { label: 'Asked again', tone: 'warning' },
  left_out: { label: 'Left out', tone: 'attention' },
} as const

/** Every row of the file as it would be saved. */
export function ImportPreviewTable({ preview, inChat }: { preview: ImportPreview; inChat?: boolean }) {
  const [shown, setShown] = useState<'all' | RowResult>('all')
  const rows = shown === 'all' ? preview.rows : preview.rows.filter((row) => row.result === shown)
  const counts: { value: 'all' | RowResult; label: string; count: number }[] = [
    { value: 'all', label: 'All', count: preview.rows.length },
    { value: 'new', label: 'New', count: preview.created },
    { value: 'repeat', label: 'Asked again', count: preview.repeated },
    { value: 'left_out', label: 'Left out', count: preview.skipped },
  ]

  return (
    <Stack spacing={1.25} sx={{ minWidth: 0 }}>
      <Stack direction="row" useFlexGap spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
        <Segmented
          label="Rows"
          value={shown}
          onChange={setShown}
          options={counts.filter((option) => option.value === 'all' || option.count > 0)}
        />
        <Typography variant="body2" color="text.secondary">
          {inChat ? '' : 'Nothing is saved yet.'}
          {preview.ignored_columns.length ? ` Not imported: ${preview.ignored_columns.join(', ')}.` : ''}
        </Typography>
      </Stack>
      <TableContainer
        tabIndex={0}
        aria-label="Rows of the file"
        sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1, maxHeight: inChat ? '44vh' : { xs: 'none', md: '56vh' } }}
      >
        <Table
          stickyHeader
          size="small"
          sx={{
            '& th, & td': { whiteSpace: 'nowrap', verticalAlign: 'top', fontSize: 13 },
            '& th': { bgcolor: 'var(--c-raise)', lineHeight: 1.35 },
            // The name stays in sight while the rest scrolls sideways.
            '& th:first-of-type, & td:first-of-type': {
              position: 'sticky',
              left: 0,
              bgcolor: 'var(--c-paper)',
              minWidth: inChat ? 120 : { xs: 120, sm: 170 },
              maxWidth: inChat ? 130 : { xs: 120, sm: 220 },
              whiteSpace: 'normal',
              overflowWrap: 'break-word',
              borderRight: '1px solid',
              borderRightColor: 'divider',
            },
            '& td:first-of-type': { zIndex: 1 },
            '& th:first-of-type': { zIndex: 3, bgcolor: 'var(--c-raise)' },
          }}
        >
          <TableHead>
            <TableRow>
              {preview.columns.slice(0, 1).map((column) => (
                <HeadCell key="name" column={column} />
              ))}
              <TableCell>Result</TableCell>
              {preview.columns.slice(1).map((column, index) => (
                <HeadCell key={index} column={column} />
              ))}
              <TableCell>Salesperson</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.row} sx={{ '& td': { color: row.result === 'left_out' ? 'text.secondary' : undefined } }}>
                <TableCell>
                  <Typography component="span" sx={{ display: 'block', fontSize: 13, fontWeight: 600 }}>
                    {row.cells[0] || '—'}
                  </Typography>
                  <Typography component="span" sx={{ fontSize: 11.5, color: 'text.secondary' }}>
                    Row {row.row}
                  </Typography>
                </TableCell>
                <TableCell>
                  <Pill label={RESULT[row.result].label} tone={RESULT[row.result].tone} dot />
                  {row.note ? (
                    <Box sx={{ mt: 0.5, width: 190, whiteSpace: 'normal', fontSize: 12, color: 'text.secondary' }}>
                      {row.note}
                    </Box>
                  ) : null}
                </TableCell>
                {row.cells.slice(1).map((cell, index) => (
                  <TableCell key={index}>
                    <Box sx={{ maxWidth: 240, overflow: 'hidden', textOverflow: 'ellipsis' }} title={cell || undefined}>
                      {cell || '—'}
                    </Box>
                  </TableCell>
                ))}
                <TableCell>{row.owner_name || '—'}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </Stack>
  )
}

function HeadCell({ column }: { column: ImportPreview['columns'][number] }) {
  const sameName = column.file_name.toLowerCase() === column.label.toLowerCase()
  return (
    <TableCell>
      {column.label}
      {column.is_new ? (
        <Typography component="span" sx={{ display: 'block', fontSize: 11.5, color: 'success.main' }}>
          New field
        </Typography>
      ) : sameName || !column.file_name ? null : (
        <Typography component="span" sx={{ display: 'block', fontSize: 11.5, color: 'text.secondary' }}>
          {column.file_name}
        </Typography>
      )}
    </TableCell>
  )
}
