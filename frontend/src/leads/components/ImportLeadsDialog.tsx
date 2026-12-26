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
  Step,
  StepLabel,
  Stepper,
  TextField,
  Typography,
  useMediaQuery,
} from '@mui/material'
import { useTheme } from '@mui/material/styles'
import { useEffect, useRef, useState } from 'react'

import { ErrorAlert } from '../../components/common/ErrorAlert'
import {
  checkImport,
  IMPORT_FILES,
  IN_TURN,
  isUnnamed,
  messageOf,
  missingTargets,
  previewImport,
  runImport,
  WITH_ME,
  type ImportCheck,
  type ImportResult,
} from '../import-api'
import { ImportColumns, type ColumnChoice } from './ImportColumns'
import { ImportPreviewTable, type ImportPreview } from './ImportPreviewTable'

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

const boxSx = { border: '1px solid', borderColor: 'divider', borderRadius: 1, px: 1.5, py: 1 }

export function ImportLeadsDialog(props: Props) {
  // A fresh window every time it opens.
  return props.open ? <OpenDialog {...props} /> : null
}

function OpenDialog({ projects, startProjectId, assignees, onClose, onImported }: Props) {
  const [atColumns, setAtColumns] = useState(false)
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const phone = useMediaQuery(useTheme().breakpoints.down(preview ? 'md' : 'sm'))
  const input = useRef<HTMLInputElement | null>(null)
  const [projectId, setProjectId] = useState(startProjectId)
  const [chosenOwners, setOwnerIds] = useState<string[]>([])
  // The people may arrive after the window opened, so the starting choice is worked out here.
  const ownerIds = chosenOwners.length > 0 ? chosenOwners : [assignees.length > 0 ? IN_TURN : WITH_ME]
  const [file, setFile] = useState<File | null>(null)
  const [check, setCheck] = useState<ImportCheck | null>(null)
  const [choices, setChoices] = useState<Record<number, ColumnChoice>>({})
  const [result, setResult] = useState<ImportResult | null>(null)
  const [error, setError] = useState('')
  const [importing, setImporting] = useState(false)
  const step = preview ? 'preview' : atColumns ? 'columns' : 'file'
  const steps = [
    { key: 'file', label: 'File' },
    // Nothing to ask when every column is known.
    ...(check && check.columns.length === 0 ? [] : [{ key: 'columns', label: 'Columns' }]),
    { key: 'preview', label: 'Preview' },
  ]
  const checking = Boolean(file && projectId) && !check && !error

  // Look at the file as soon as it is chosen, and again for another project.
  useEffect(() => {
    if (!file || !projectId) return
    let current = true
    checkImport(projectId, file)
      .then((read) => {
        if (!current) return
        setCheck(read.check)
        setChoices(read.choices)
      })
      .catch((requestError) => {
        if (current) setError(messageOf(requestError))
      })
    return () => {
      current = false
    }
  }, [file, projectId])

  function startOver() {
    setCheck(null)
    setChoices({})
    setAtColumns(false)
    setPreview(null)
    setResult(null)
    setError('')
  }

  const change = (index: number, next: Partial<ColumnChoice>) =>
    setChoices((all) => ({ ...all, [index]: { ...all[index], ...next } }))

  const missing = missingTargets(check, choices)
  const unnamed = Object.values(choices).some(isUnnamed)

  /** The special choices stand alone, people can be combined. */
  function changeOwners(next: string[]) {
    const last = next[next.length - 1]
    if (!last) setOwnerIds([IN_TURN])
    else if (last === IN_TURN || last === WITH_ME) setOwnerIds([last])
    else setOwnerIds(next.filter((id) => id !== IN_TURN && id !== WITH_ME))
  }

  async function showPreview() {
    if (!file || !check) return
    setImporting(true)
    setError('')
    try {
      setPreview(await previewImport({ file, projectId, ownerIds, choices }))
    } catch (requestError) {
      setError(messageOf(requestError))
    } finally {
      setImporting(false)
    }
  }

  async function save() {
    if (!file || !check) return
    setImporting(true)
    setError('')
    try {
      const { data, message } = await runImport({ file, projectId, ownerIds, choices })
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

  function back() {
    setError('')
    if (preview) setPreview(null)
    else setAtColumns(false)
  }

  function next() {
    setError('')
    if (step === 'preview') void save()
    else if (step === 'file' && check && check.columns.length > 0) setAtColumns(true)
    else void showPreview()
  }

  return (
    <Dialog open disableEscapeKeyDown fullScreen={phone} fullWidth maxWidth={step === 'preview' ? 'lg' : step === 'columns' ? 'sm' : 'xs'}>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1, pr: 1, py: 1.5 }}>
        <Box component="span" sx={{ flex: 1 }}>
          Import leads
        </Box>
        <IconButton aria-label="Close" color="error" onClick={onClose} edge="end" size="small" disabled={importing}>
          <CloseOutlinedIcon fontSize="small" />
        </IconButton>
      </DialogTitle>
      <DialogContent sx={{ pt: 0.5, pb: 1.5 }}>
        {result ? (
          <Result result={result} />
        ) : (
          <Stepper
            activeStep={steps.findIndex((item) => item.key === step)}
            sx={{ maxWidth: 420, pt: 0.5, pb: 2.5, '& .MuiStepLabel-label': { fontSize: 13 } }}
          >
            {steps.map((item) => (
              <Step key={item.key}>
                <StepLabel>{item.label}</StepLabel>
              </Step>
            ))}
          </Stepper>
        )}
        {preview ? (
          <Stack spacing={1.5}>
            <ImportPreviewTable preview={preview} />
            {error ? <ErrorAlert message={error} /> : null}
          </Stack>
        ) : null}
        {step === 'columns' ? (
          <Stack spacing={1.5}>
          {check && check.columns.length > 0 ? (
            <ImportColumns
              columns={check.columns}
              choices={choices}
              targets={check.targets}
              canAddFields={check.can_add_fields}
              disabled={importing}
              onChange={change}
            />
          ) : null}
          {missing.length > 0 ? (
            <Alert severity="warning">
              Choose which column holds the {missing.map((target) => target.label.toLowerCase()).join(' and the ')}. Every
              lead needs both.
            </Alert>
          ) : null}
            {error ? <ErrorAlert message={error} /> : null}
          </Stack>
        ) : null}
        <Stack spacing={1.5} sx={{ display: step !== 'file' || result ? 'none' : undefined }}>
          <Typography variant="caption" color="text.secondary">
            Excel or CSV, up to 500 rows.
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
            accept={IMPORT_FILES}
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
              {check.rows} {check.rows === 1 ? 'row' : 'rows'} found
              {check.is_cut ? ' (the file has more, only these are imported)' : ''}.
            </Typography>
          ) : null}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 2, pb: 1.5 }}>
        {result ? (
          <>
            <Button color="inherit" onClick={startOver}>
              Import another file
            </Button>
            <Button variant="contained" onClick={onClose}>
              Done
            </Button>
          </>
        ) : (
          <>
            {step === 'file' ? null : (
              <Button color="inherit" onClick={back} disabled={importing}>
                Back
              </Button>
            )}
            <Button
              variant="contained"
              disabled={
                importing ||
                !check ||
                check.rows === 0 ||
                (step !== 'file' && (missing.length > 0 || unnamed)) ||
                (preview !== null && preview.created + preview.repeated === 0)
              }
              onClick={next}
            >
              {step === 'preview'
                ? importing
                  ? 'Importing…'
                  : `Import ${preview?.created ? `${preview.created} ${preview.created === 1 ? 'lead' : 'leads'}` : ''}`.trim()
                : importing
                  ? 'Reading…'
                  : 'Next'}
            </Button>
          </>
        )}
      </DialogActions>
    </Dialog>
  )
}

function Result({ result }: { result: ImportResult }) {
  return (
    <Stack spacing={1}>
      <Alert severity={result.created + result.repeat_enquiries.length > 0 ? 'success' : 'warning'}>
        Imported {result.created} lead(s)
        {result.skipped ? `; skipped ${result.skipped}` : ''}.
      </Alert>
      {result.repeat_enquiries.length > 0 ? (
        <Box sx={boxSx}>
          <Typography variant="body2" fontWeight={600}>
            Asked again
          </Typography>
          <Typography variant="caption" color="text.secondary" component="p" sx={{ mb: 0.5 }}>
            Written in the history of the lead you already have. Open leads are due for a call now.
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
