import CloseOutlinedIcon from '@mui/icons-material/CloseOutlined'
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  LinearProgress,
  MenuItem,
  Stack,
  TextField,
  Typography,
  useMediaQuery,
} from '@mui/material'
import { useTheme } from '@mui/material/styles'
import { useEffect, useRef, useState } from 'react'

import { ErrorAlert } from '../../components/common/ErrorAlert'
import { FIELD_TYPE_OPTIONS, type LeadFieldType } from '../../lead-fields/types'
import { ApiError } from '../../services/api/errors'
import { api } from '../../services/api/client'

type ColumnChoice = {
  action: 'new' | 'use' | 'skip'
  target: string | null
  label: string | null
  field_type: LeadFieldType
}

type UnknownColumn = {
  index: number
  name: string
  samples: string[]
  filled: number
  field_types: LeadFieldType[]
  suggestion: ColumnChoice
}

type ImportCheck = {
  rows: number
  is_cut: boolean
  matched: string[]
  columns: UnknownColumn[]
  targets: { key: string; label: string; is_required: boolean }[]
  can_add_fields: boolean
}

type ImportResult = {
  created: number
  skipped: number
  errors: { row: number; message: string; name?: string | null }[]
  repeat_enquiries: { row: number; lead_number: string; owner_name: string; is_closed: boolean }[]
}

type ImportPreview = ImportResult & {
  rows: { row: number; name: string; mobile: string; owner_name: string; values: [string, string][] }[]
  new_fields: string[]
  ignored_columns: string[]
  shares: [string, number][]
}

type Props = {
  open: boolean
  projects: { id: string; name: string }[]
  startProjectId: string
  /** People the leads can be given to. Empty when this person may not give leads to others. */
  assignees: { id: string; full_name: string; is_away?: boolean }[]
  onClose: () => void
  /** The message is empty while the window stays open to show the result. */
  onImported: (projectId: string, message: string) => void
}

const NEW = 'new'
const SKIP = 'skip'
const NOTES = 'notes'
/** Two choices of "Give leads to" that are not a person. */
const IN_TURN = '#turn'
const WITH_ME = '#me'
const boxSx = { border: '1px solid', borderColor: 'divider', borderRadius: 1, px: 1.5, py: 1 }

function messageOf(error: unknown, fallback: string) {
  return error instanceof ApiError ? error.message : fallback
}

export function ImportLeadsDialog(props: Props) {
  // A fresh window every time it opens.
  return props.open ? <OpenDialog {...props} /> : null
}

function OpenDialog({ projects, startProjectId, assignees, onClose, onImported }: Props) {
  const phone = useMediaQuery(useTheme().breakpoints.down('sm'))
  const input = useRef<HTMLInputElement | null>(null)
  const [projectId, setProjectId] = useState(startProjectId)
  const [ownerIds, setOwnerIds] = useState<string[]>([assignees.length > 0 ? IN_TURN : WITH_ME])
  const [file, setFile] = useState<File | null>(null)
  const [check, setCheck] = useState<ImportCheck | null>(null)
  const [choices, setChoices] = useState<Record<number, ColumnChoice>>({})
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [result, setResult] = useState<ImportResult | null>(null)
  const [error, setError] = useState('')
  const [importing, setImporting] = useState(false)
  const checking = Boolean(file) && !check && !error

  // Look at the file as soon as it is chosen, and again for another project.
  useEffect(() => {
    if (!file || !projectId) return
    let current = true
    const body = new FormData()
    body.append('project_id', projectId)
    body.append('file', file)
    api
      .postForm<ImportCheck>('/api/v1/leads/import/check', body)
      .then(({ data }) => {
        if (!current) return
        setCheck(data)
        setChoices(Object.fromEntries(data.columns.map((column) => [column.index, column.suggestion])))
      })
      .catch((requestError) => {
        if (current) setError(messageOf(requestError, 'Could not read this file. Check it and try again.'))
      })
    return () => {
      current = false
    }
  }, [file, projectId])

  function startOver() {
    setCheck(null)
    setChoices({})
    setPreview(null)
    setResult(null)
    setError('')
  }

  const change = (index: number, next: Partial<ColumnChoice>) =>
    setChoices((all) => ({ ...all, [index]: { ...all[index], ...next } }))

  const chosen = Object.values(choices)
  const taken = new Set(chosen.filter((choice) => choice.action === 'use').map((choice) => choice.target))
  const missing = check?.targets.filter((target) => target.is_required && !taken.has(target.key)) ?? []
  const unnamed = chosen.some((choice) => choice.action === 'new' && (choice.label ?? '').trim().length < 2)

  /** The special choices stand alone, people can be combined. */
  function changeOwners(next: string[]) {
    const last = next[next.length - 1]
    if (!last) setOwnerIds([IN_TURN])
    else if (last === IN_TURN || last === WITH_ME) setOwnerIds([last])
    else setOwnerIds(next.filter((id) => id !== IN_TURN && id !== WITH_ME))
  }

  function formBody(chosenFile: File) {
    const body = new FormData()
    body.append('project_id', projectId)
    body.append('file', chosenFile)
    if (ownerIds[0] === IN_TURN) body.append('share_in_turn', 'true')
    else if (ownerIds[0] !== WITH_ME) for (const id of ownerIds) body.append('owner_ids', id)
    body.append(
      'columns',
      JSON.stringify(Object.entries(choices).map(([index, choice]) => ({ index: Number(index), ...choice }))),
    )
    return body
  }

  async function showPreview() {
    if (!file || !check) return
    setImporting(true)
    setError('')
    try {
      setPreview((await api.postForm<ImportPreview>('/api/v1/leads/import/preview', formBody(file))).data)
    } catch (requestError) {
      setError(messageOf(requestError, 'Could not read this file. Check it and try again.'))
    } finally {
      setImporting(false)
    }
  }

  async function runImport() {
    if (!file || !check) return
    setImporting(true)
    setError('')
    try {
      const { data, message } = await api.postForm<ImportResult>('/api/v1/leads/import', formBody(file))
      if (data.errors.length === 0 && data.repeat_enquiries.length === 0) {
        onImported(projectId, message)
        onClose()
        return
      }
      // Something to read: stay open. The file is done, so Import is off until a new one is chosen.
      setFile(null)
      startOver()
      setResult(data)
      onImported(projectId, '')
    } catch (requestError) {
      setError(messageOf(requestError, 'Could not import leads. Check the file and try again.'))
    } finally {
      setImporting(false)
    }
  }

  return (
    <Dialog open disableEscapeKeyDown fullScreen={phone} fullWidth maxWidth={check?.columns.length || preview ? 'sm' : 'xs'}>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1, pr: 1, py: 1.5 }}>
        <Box component="span" sx={{ flex: 1 }}>
          {preview ? 'Check before you import' : 'Import leads'}
        </Box>
        <IconButton aria-label="Close" color="error" onClick={onClose} edge="end" size="small" disabled={importing}>
          <CloseOutlinedIcon fontSize="small" />
        </IconButton>
      </DialogTitle>
      <DialogContent sx={{ pt: 0.5, pb: 1.5 }}>
        {preview ? (
          <Stack spacing={1.5} sx={{ pt: 0.5 }}>
            <Preview preview={preview} />
            {error ? <ErrorAlert message={error} /> : null}
          </Stack>
        ) : null}
        <Stack spacing={1.5} sx={{ pt: 0.5, display: preview ? 'none' : undefined }}>
          <Typography variant="caption" color="text.secondary">
            Excel or CSV, up to 500 rows. Column names can be anything, you see where each one goes before it is saved.
          </Typography>
          <TextField
            select
            label="Project"
            value={projectId}
            onChange={(event) => {
              setProjectId(event.target.value)
              startOver()
            }}
            required
            fullWidth
            disabled={importing}
          >
            {projects.map((project) => (
              <MenuItem key={project.id} value={project.id}>
                {project.name}
              </MenuItem>
            ))}
          </TextField>
          {assignees.length > 0 ? (
            <TextField
              select
              label="Give leads to"
              value={ownerIds}
              fullWidth
              disabled={importing}
              helperText={
                ownerIds[0] === IN_TURN
                  ? 'Shared equally. People on leave are left out.'
                  : ownerIds.length > 1
                    ? 'Shared equally. Whoever has waited longest gets the first one.'
                    : undefined
              }
              slotProps={{
                inputLabel: { shrink: true },
                select: {
                  multiple: true,
                  displayEmpty: true,
                  renderValue: (value) => {
                    const names = assignees.filter((person) => (value as string[]).includes(person.id))
                    return (
                      <Typography component="span" noWrap sx={{ font: 'inherit', minWidth: 0 }}>
                        {names.length
                          ? names.map((person) => person.full_name).join(', ')
                          : (value as string[])[0] === IN_TURN
                            ? 'Everyone on this project, in turn'
                            : 'Keep with me'}
                      </Typography>
                    )
                  },
                },
              }}
              onChange={(event) => changeOwners(event.target.value as unknown as string[])}
            >
              <MenuItem value={IN_TURN}>Everyone on this project, in turn</MenuItem>
              <MenuItem value={WITH_ME}>Keep with me</MenuItem>
              {assignees.map((person) => (
                <MenuItem key={person.id} value={person.id}>
                  <Checkbox size="small" checked={ownerIds.includes(person.id)} sx={{ p: 0.5, mr: 0.5 }} />
                  {person.full_name}
                  {person.is_away ? ' (on leave)' : ''}
                </MenuItem>
              ))}
            </TextField>
          ) : null}
          <input
            ref={input}
            type="file"
            aria-label="Excel or CSV file"
            accept=".xlsx,.xlsm,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            hidden
            onChange={(event) => {
              const next = event.target.files?.[0]
              // So the same file can be chosen again after it was corrected.
              event.target.value = ''
              if (!next) return
              startOver()
              setFile(next)
            }}
          />
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <Button
              variant="outlined"
              onClick={() => input.current?.click()}
              disabled={importing}
              sx={{ flexShrink: 0 }}
            >
              Choose file
            </Button>
            <Typography variant="body2" color="text.secondary" noWrap sx={{ minWidth: 0 }}>
              {file ? file.name : 'No file selected'}
            </Typography>
          </Stack>
          {checking ? <LinearProgress aria-label="Reading the file" /> : null}
          {error ? <ErrorAlert message={error} /> : null}
          {check ? (
            <Typography variant="body2">
              {check.rows} {check.rows === 1 ? 'row' : 'rows'}
              {check.is_cut ? ' (the file has more, only these are imported)' : ''}.{' '}
              {check.matched.length > 0 ? (
                <Typography component="span" variant="body2" color="text.secondary">
                  Matched: {check.matched.join(', ')}.
                </Typography>
              ) : null}
            </Typography>
          ) : null}
          {check && check.columns.length > 0 ? (
            <Box>
              <Typography variant="body2" fontWeight={600}>
                {check.columns.length === 1 ? '1 column needs' : `${check.columns.length} columns need`} your OK
              </Typography>
              <Typography variant="caption" color="text.secondary">
                Change what does not fit.
              </Typography>
              <Stack spacing={1} sx={{ mt: 1 }}>
                {check.columns.map((column) => (
                  <ColumnRow
                    key={column.index}
                    column={column}
                    choice={choices[column.index]}
                    check={check}
                    taken={taken}
                    disabled={importing}
                    onChange={(next) => change(column.index, next)}
                  />
                ))}
              </Stack>
            </Box>
          ) : null}
          {missing.length > 0 ? (
            <Alert severity="warning">
              Choose which column holds the {missing.map((target) => target.label.toLowerCase()).join(' and the ')}. Every
              lead needs both.
            </Alert>
          ) : null}
          {result ? <Result result={result} /> : null}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 2, pb: 1.5 }}>
        <Button color={preview ? 'inherit' : 'error'} onClick={preview ? () => setPreview(null) : onClose} disabled={importing}>
          {preview ? 'Back' : 'Close'}
        </Button>
        <Button
          variant="contained"
          disabled={
            importing ||
            !check ||
            check.rows === 0 ||
            missing.length > 0 ||
            unnamed ||
            (preview !== null && preview.created + preview.repeat_enquiries.length === 0)
          }
          onClick={() => void (preview ? runImport() : showPreview())}
        >
          {preview ? (importing ? 'Importing…' : 'Import') : importing ? 'Reading…' : 'Preview'}
        </Button>
      </DialogActions>
    </Dialog>
  )
}

function ColumnRow({
  column,
  choice,
  check,
  taken,
  disabled,
  onChange,
}: {
  column: UnknownColumn
  choice: ColumnChoice
  check: ImportCheck
  taken: Set<string | null>
  disabled: boolean
  onChange: (next: Partial<ColumnChoice>) => void
}) {
  const value = choice.action === 'use' ? (choice.target ?? SKIP) : choice.action
  return (
    <Box sx={boxSx}>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 220px' }, gap: 1, alignItems: 'center' }}>
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="body2" fontWeight={600} noWrap title={column.name}>
            {column.name}
          </Typography>
          <Typography variant="caption" color="text.secondary" noWrap component="p">
            {column.samples.join(', ')}
          </Typography>
        </Box>
        <TextField
          select
          size="small"
          fullWidth
          disabled={disabled}
          value={value}
          slotProps={{ htmlInput: { 'aria-label': `What to do with ${column.name}` } }}
          onChange={(event) => {
            const next = event.target.value
            if (next === NEW || next === SKIP) onChange({ action: next, target: null })
            else onChange({ action: 'use', target: next })
          }}
        >
          {check.can_add_fields ? <MenuItem value={NEW}>Add as a new field</MenuItem> : null}
          {check.targets.map((target) => (
            <MenuItem
              key={target.key}
              value={target.key}
              disabled={target.key !== NOTES && target.key !== value && taken.has(target.key)}
            >
              Put into {target.label}
            </MenuItem>
          ))}
          <MenuItem value={SKIP}>Leave out</MenuItem>
        </TextField>
      </Box>
      {choice.action === 'new' ? (
        <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 150px', gap: 1, mt: 1.25 }}>
          <TextField
            size="small"
            label="Field name"
            value={choice.label ?? ''}
            disabled={disabled}
            error={(choice.label ?? '').trim().length < 2}
            slotProps={{ htmlInput: { maxLength: 40 } }}
            onChange={(event) => onChange({ label: event.target.value })}
          />
          <TextField
            select
            size="small"
            label="Type"
            value={choice.field_type}
            disabled={disabled}
            onChange={(event) => onChange({ field_type: event.target.value as LeadFieldType })}
          >
            {FIELD_TYPE_OPTIONS.filter((option) => column.field_types.includes(option.value)).map((option) => (
              <MenuItem key={option.value} value={option.value}>
                {option.label}
              </MenuItem>
            ))}
          </TextField>
        </Box>
      ) : null}
    </Box>
  )
}

function count(number: number, one: string, many: string) {
  return `${number} ${number === 1 ? one : many}`
}

function Preview({ preview }: { preview: ImportPreview }) {
  const facts = [
    count(preview.created, 'new lead', 'new leads'),
    preview.repeat_enquiries.length
      ? count(preview.repeat_enquiries.length, 'customer asked again', 'customers asked again')
      : '',
    preview.skipped ? `${count(preview.skipped, 'row', 'rows')} left out` : '',
  ].filter(Boolean)
  return (
    <>
      <Box>
        <Typography fontWeight={600}>{facts.join(', ')}</Typography>
        <Typography variant="body2" color="text.secondary">
          Nothing is saved yet.
          {preview.new_fields.length ? ` New ${preview.new_fields.length === 1 ? 'field' : 'fields'}: ${preview.new_fields.join(', ')}.` : ''}
          {preview.ignored_columns.length ? ` Left out: ${preview.ignored_columns.join(', ')}.` : ''}
        </Typography>
      </Box>
      {preview.shares.length > 0 ? (
        <Box sx={boxSx}>
          <Typography variant="body2" fontWeight={600} sx={{ mb: 0.25 }}>
            Who gets them
          </Typography>
          <Box sx={{ maxHeight: 120, overflow: 'auto' }}>
            {preview.shares.map(([name, total]) => (
              <Stack key={name} direction="row" sx={{ justifyContent: 'space-between', gap: 2 }}>
                <Typography variant="body2" color="text.secondary" noWrap>
                  {name}
                </Typography>
                <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                  {total}
                </Typography>
              </Stack>
            ))}
          </Box>
        </Box>
      ) : null}
      {preview.rows.length > 0 ? (
        <Box sx={{ ...boxSx, py: 0 }}>
          {preview.rows.map((row) => (
            <Box key={row.row} sx={{ py: 1, '& + &': { borderTop: '1px solid', borderColor: 'divider' } }}>
              <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
                <b>{row.name}</b>, {row.mobile}
              </Typography>
              <Typography variant="caption" color="text.secondary" component="p" sx={{ overflowWrap: 'anywhere' }}>
                {row.values.map(([label, value]) => `${label}: ${value}`).join(' · ')}
              </Typography>
            </Box>
          ))}
          {preview.created > preview.rows.length ? (
            <Typography variant="caption" color="text.secondary" component="p" sx={{ pb: 1 }}>
              and {preview.created - preview.rows.length} more
            </Typography>
          ) : null}
        </Box>
      ) : null}
      <Result result={preview} isPreview />
    </>
  )
}

function Result({ result, isPreview = false }: { result: ImportResult; isPreview?: boolean }) {
  return (
    <Stack spacing={1}>
      {isPreview ? null : (
      <Alert severity={result.created + result.repeat_enquiries.length > 0 ? 'success' : 'warning'}>
        Imported {result.created} lead(s)
        {result.skipped ? `; skipped ${result.skipped}` : ''}.
      </Alert>
      )}
      {result.repeat_enquiries.length > 0 ? (
        <Box sx={boxSx}>
          <Typography variant="body2" fontWeight={600}>
            Asked again
          </Typography>
          <Typography variant="caption" color="text.secondary" component="p" sx={{ mb: 0.5 }}>
            {isPreview
              ? 'These are leads you already have. The new enquiry goes into their history.'
              : 'Written in the history of the lead you already have. Open leads are due for a call now.'}
          </Typography>
          <Box sx={{ maxHeight: 140, overflow: 'auto' }}>
            {result.repeat_enquiries.map((item) => (
              <Typography key={item.row} variant="body2" color="text.secondary">
                {item.lead_number}, with {item.owner_name}
                {item.is_closed ? ' (closed lead)' : ''}
              </Typography>
            ))}
          </Box>
        </Box>
      ) : null}
      {result.errors.length > 0 ? (
        <Box sx={{ ...boxSx, maxHeight: 180, overflow: 'auto' }}>
          {isPreview ? (
            <Typography variant="body2" fontWeight={600}>
              Rows left out
            </Typography>
          ) : null}
          {result.errors.map((item) => (
            <Typography key={`${item.row}-${item.message}`} variant="body2" color="text.secondary">
              Row {item.row}
              {item.name ? ` (${item.name})` : ''}: {item.message}
            </Typography>
          ))}
        </Box>
      ) : null}
    </Stack>
  )
}
