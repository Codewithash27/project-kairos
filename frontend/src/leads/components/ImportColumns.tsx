import ArrowForwardRoundedIcon from '@mui/icons-material/ArrowForwardRounded'
import { Box, MenuItem, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'

import { FIELD_TYPE_OPTIONS, type LeadFieldType } from '../../lead-fields/types'

export type ColumnChoice = {
  action: 'new' | 'use' | 'skip'
  target: string | null
  label: string | null
  field_type: LeadFieldType
}

export type UnknownColumn = {
  index: number
  name: string
  samples: string[]
  filled: number
  field_types: LeadFieldType[]
  suggestion: ColumnChoice
}

export type ImportTarget = { key: string; label: string; is_required: boolean }

const NOTES = 'notes'
const SKIP = 'skip'

/** The suggestion found a place for this column. The others are missing and need an answer. */
export function hasPlace(column: UnknownColumn) {
  return column.suggestion.action === 'use' && column.suggestion.target !== NOTES
}

type Props = {
  columns: UnknownColumn[]
  choices: Record<number, ColumnChoice>
  targets: ImportTarget[]
  canAddFields: boolean
  disabled: boolean
  onChange: (index: number, next: Partial<ColumnChoice>) => void
}

/** Places already used, so two columns do not fill the same field. Call notes take any number. */
export function takenTargets(choices: Record<number, ColumnChoice>): Set<string | null> {
  return new Set(
    Object.values(choices)
      .filter((choice) => choice.action === 'use' && choice.target !== NOTES)
      .map((choice) => choice.target),
  )
}

export function ImportColumns({ columns, choices, ...rest }: Props) {
  const missing = columns.filter((column) => !hasPlace(column))
  const placed = columns.filter(hasPlace)
  const taken = takenTargets(choices)
  return (
    <Stack spacing={2.5}>
      {missing.length > 0 ? (
        <Box>
          <Typography fontWeight={600}>
            {missing.length === 1 ? 'This column is' : `These ${missing.length} columns are`} not in Kairos. Add{' '}
            {missing.length === 1 ? 'it' : 'them'}?
          </Typography>
          <Stack spacing={1} sx={{ mt: 1 }}>
            {missing.map((column) => (
              <MissingColumn key={column.index} column={column} choice={choices[column.index]} taken={taken} {...rest} />
            ))}
          </Stack>
        </Box>
      ) : null}
      {placed.length > 0 ? (
        <Box>
          <Typography fontWeight={600}>Is this right?</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
            The names differ, so check where each column goes.
          </Typography>
          <PlacedColumns columns={placed} choices={choices} taken={taken} {...rest} />
        </Box>
      ) : null}
    </Stack>
  )
}

export function PlacedColumns({ columns, choices, ...rest }: Props & { taken: Set<string | null> }) {
  return (
    <Box>
      {columns.map((column) => (
        <Box
          key={column.index}
          sx={{
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1fr) 18px minmax(0, 1fr)',
            gap: 1,
            alignItems: 'center',
            py: 0.75,
            borderTop: '1px solid',
            borderColor: 'divider',
          }}
        >
          <ColumnName column={column} />
          <ArrowForwardRoundedIcon sx={{ fontSize: 18, color: 'text.secondary' }} />
          <PlaceSelect column={column} choice={choices[column.index]} withSkip {...rest} />
        </Box>
      ))}
    </Box>
  )
}

function ColumnName({ column }: { column: UnknownColumn }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography variant="body2" fontWeight={600} sx={{ overflowWrap: 'anywhere' }}>
        {column.name}
      </Typography>
      <Typography variant="caption" color="text.secondary" noWrap component="p">
        {column.samples.join(', ')}
      </Typography>
    </Box>
  )
}

type RowProps = Omit<Props, 'columns' | 'choices'> & {
  column: UnknownColumn
  choice: ColumnChoice
  taken: Set<string | null>
}

function PlaceSelect({ column, choice, targets, taken, disabled, onChange, withSkip }: RowProps & { withSkip?: boolean }) {
  const value = choice.action === 'skip' ? SKIP : (choice.target ?? '')
  return (
    <TextField
      select
      size="small"
      fullWidth
      disabled={disabled}
      value={value}
      slotProps={{ htmlInput: { 'aria-label': `Where ${column.name} goes` } }}
      onChange={(event) => {
        const next = event.target.value
        onChange(column.index, next === SKIP ? { action: 'skip', target: null } : { action: 'use', target: next })
      }}
    >
      {targets.map((target) => (
        <MenuItem key={target.key} value={target.key} disabled={target.key !== value && taken.has(target.key)}>
          {target.label}
        </MenuItem>
      ))}
      {withSkip ? <MenuItem value={SKIP}>Leave out</MenuItem> : null}
    </TextField>
  )
}

export function MissingColumn({ stacked, ...props }: RowProps & { stacked?: boolean }) {
  const { column, choice, targets, taken, canAddFields, disabled, onChange } = props
  const label = choice.label ?? ''

  function choose(action: ColumnChoice['action'] | null) {
    if (!action || action === choice.action) return
    // Call notes take any number of columns, so there is always a place to start with.
    const free = targets.find((target) => target.key === NOTES || !taken.has(target.key))
    const notes = targets.find((target) => target.key === NOTES) ?? free
    onChange(column.index, { action, target: action === 'use' ? (notes?.key ?? null) : null })
  }

  return (
    <Box sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1, p: 1.5 }}>
      <Stack
        direction={stacked ? 'column' : { xs: 'column', sm: 'row' }}
        spacing={1.25}
        sx={{ alignItems: stacked ? undefined : { sm: 'center' }, justifyContent: 'space-between' }}
      >
        <ColumnName column={column} />
        <ToggleButtonGroup
          exclusive
          size="small"
          value={choice.action}
          disabled={disabled}
          onChange={(_event, next: ColumnChoice['action'] | null) => choose(next)}
          aria-label={`What to do with ${column.name}`}
          sx={{
            flexShrink: 0,
            '& .MuiToggleButton-root': { flex: 1, px: 1.5, textTransform: 'none', whiteSpace: 'nowrap', fontSize: 13 },
            '& .MuiToggleButton-root.Mui-selected, & .MuiToggleButton-root.Mui-selected:hover': {
              bgcolor: 'var(--c-main)',
              color: 'var(--c-onmain)',
            },
          }}
        >
          {canAddFields ? <ToggleButton value="new">Add field</ToggleButton> : null}
          <ToggleButton value="use">Existing field</ToggleButton>
          <ToggleButton value="skip">Leave out</ToggleButton>
        </ToggleButtonGroup>
      </Stack>
      {choice.action === 'new' ? (
        <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 150px)', gap: 1, mt: 1.5 }}>
          <TextField
            size="small"
            label="Field name"
            value={label}
            disabled={disabled}
            error={label.trim().length < 2}
            slotProps={{ htmlInput: { maxLength: 40 } }}
            onChange={(event) => onChange(column.index, { label: event.target.value })}
          />
          <TextField
            select
            size="small"
            label="Type"
            value={choice.field_type}
            disabled={disabled}
            onChange={(event) => onChange(column.index, { field_type: event.target.value as LeadFieldType })}
          >
            {FIELD_TYPE_OPTIONS.filter((option) => column.field_types.includes(option.value)).map((option) => (
              <MenuItem key={option.value} value={option.value}>
                {option.label}
              </MenuItem>
            ))}
          </TextField>
        </Box>
      ) : null}
      {choice.action === 'use' ? (
        <Stack direction="row" spacing={1} sx={{ mt: 1.5, alignItems: 'center' }}>
          <Typography variant="body2" color="text.secondary" sx={{ flexShrink: 0 }}>
            Put it into
          </Typography>
          <PlaceSelect {...props} />
        </Stack>
      ) : null}
    </Box>
  )
}
