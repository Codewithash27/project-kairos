import { Box, Button, ButtonBase, Checkbox, LinearProgress, Stack, Typography } from '@mui/material'
import { useEffect, useRef, useState, type ReactNode } from 'react'

import { ErrorAlert } from '../components/common/ErrorAlert'
import {
  hasPlace,
  MissingColumn,
  PlacedColumns,
  takenTargets,
  type ColumnChoice,
} from '../leads/components/ImportColumns'
import { ImportPreviewTable, type ImportPreview } from '../leads/components/ImportPreviewTable'
import {
  checkImport,
  IN_TURN,
  isUnnamed,
  messageOf,
  missingTargets,
  previewImport,
  runImport,
  WITH_ME,
  type ImportCheck,
} from '../leads/import-api'
import { announceImport } from '../leads/import-event'
import type { LeadProjectOption } from '../leads/types'
import { useAssignees } from '../leads/useAssignees'
import { refreshReminderBadge } from '../reminders/reminder-badge'
import { api } from '../services/api/client'
import { importSummary } from './import-summary'
import { KaiBubble, UserBubble } from './KaiBubble'

export type Turn = { question: string; answer: string }
type Step = { kind: 'project' | 'owner' | 'match' | 'preview' } | { kind: 'column'; index: number }

type Props = {
  file: File
  canAssign: boolean
  /** The rows need more room than a talk does. */
  onWide: (wide: boolean) => void
  /** The talk so far and the last thing Kai says. It then stays in the chat as normal messages. */
  onEnd: (turns: Turn[], text: string, failed?: boolean) => void
}

/** Importing an Excel as a talk with Kai: one question at a time, all inside the chat. */
export function KaiImport({ file, canAssign, onWide, onEnd }: Props) {
  const [projects, setProjects] = useState<LeadProjectOption[] | null>(null)
  const assignees = useAssignees(canAssign)
  const [projectId, setProjectId] = useState('')
  const [ownerIds, setOwnerIds] = useState<string[]>([WITH_ME])
  const [people, setPeople] = useState<string[] | null>(null)
  const [check, setCheck] = useState<ImportCheck | null>(null)
  const [choices, setChoices] = useState<Record<number, ColumnChoice>>({})
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [turns, setTurns] = useState<Turn[]>([])
  const [working, setWorking] = useState('')
  const [error, setError] = useState('')
  const current = useRef<HTMLDivElement>(null)
  const end = useRef(onEnd)

  useEffect(() => {
    end.current = onEnd
  })

  useEffect(() => {
    let active = true
    api
      .get<{ items: LeadProjectOption[] }>('/api/v1/projects')
      .then(({ data }) => {
        if (!active) return
        if (data.items.length > 0) setProjects(data.items)
        else end.current([], 'You have no project yet. Leads are always imported into a project.', true)
      })
      .catch(() => {
        if (active) end.current([], 'Could not load your projects. Attach the file again.', true)
      })
    return () => {
      active = false
    }
  }, [])

  const missing = check?.columns.filter((column) => !hasPlace(column)) ?? []
  const placed = check?.columns.filter(hasPlace) ?? []
  const steps: Step[] = [
    { kind: 'project' },
    ...(assignees.length > 0 ? [{ kind: 'owner' } as const] : []),
    ...missing.map((column) => ({ kind: 'column', index: column.index }) as const),
    ...(placed.length > 0 ? [{ kind: 'match' } as const] : []),
    { kind: 'preview' },
  ]
  const at = turns.length
  const step = steps[Math.min(at, steps.length - 1)]
  const isLastQuestion = at === steps.length - 2

  useEffect(() => {
    onWide(step.kind === 'preview')
    // Only the talk scrolls. scrollIntoView would also push Kai's picture out of the panel.
    const list = current.current?.parentElement
    if (!current.current || !list) return
    const top = current.current.getBoundingClientRect().top - list.getBoundingClientRect().top
    list.scrollTo({ top: list.scrollTop + top - 16, behavior: 'smooth' })
  }, [at, onWide, step.kind])

  if (!projects) return <LinearProgress aria-label="Loading your projects" />

  const project = projects.find((item) => item.id === projectId)?.name ?? ''
  const lacking = missingTargets(check, choices)
  const column = step.kind === 'column' ? missing.find((item) => item.index === step.index) : undefined

  const question = {
    project: 'Which project should these leads go to?',
    owner: `I found ${check?.rows ?? 0} ${check?.rows === 1 ? 'row' : 'rows'}${check?.is_cut ? ' (the file has more, only these are imported)' : ''}. Who should get the leads?`,
    column: `${column?.name ?? ''} is not in Kairos. Should I add it?`,
    match: 'These names differ from Kairos. Is this right?',
    preview: `This is how the leads will be saved in ${project}. Nothing is saved yet.`,
  }[step.kind]

  /** Keep the answer in the talk and, after the last question, fetch the rows. */
  async function answer(text: string, owners = ownerIds) {
    if (isLastQuestion && !(await loadPreview(owners, choices))) return
    setTurns((all) => [...all, { question, answer: text }])
  }

  async function loadPreview(owners: string[], columns: Record<number, ColumnChoice>, id = projectId) {
    setWorking('Preparing the rows')
    setError('')
    try {
      setPreview(await previewImport({ file, projectId: id, ownerIds: owners, choices: columns }))
      return true
    } catch (requestError) {
      setError(messageOf(requestError))
      return false
    } finally {
      setWorking('')
    }
  }

  async function chooseProject(chosen: LeadProjectOption) {
    setWorking('Reading the file')
    setError('')
    try {
      const read = await checkImport(chosen.id, file)
      setProjectId(chosen.id)
      setCheck(read.check)
      setChoices(read.choices)
      // Nothing left to ask: go straight to the rows.
      if (
        assignees.length === 0 &&
        read.check.columns.length === 0 &&
        !(await loadPreview([WITH_ME], read.choices, chosen.id))
      ) {
        return
      }
      setTurns([{ question, answer: chosen.name }])
    } catch (requestError) {
      setError(messageOf(requestError))
    } finally {
      setWorking('')
    }
  }

  function giveTo(ids: string[], text: string) {
    setOwnerIds(ids)
    setPeople(null)
    void answer(text, ids)
  }

  function back() {
    setError('')
    setPeople(null)
    setPreview(null)
    setTurns((all) => all.slice(0, -1))
  }

  function answerColumn(choice: ColumnChoice) {
    if (choice.action === 'new') return `Add it as ${(choice.label ?? '').trim()}`
    if (choice.action === 'skip') return 'Leave it out'
    return `Put it into ${check?.targets.find((target) => target.key === choice.target)?.label ?? 'an existing field'}`
  }

  async function save() {
    setWorking('Saving the leads')
    setError('')
    try {
      const { data } = await runImport({ file, projectId, ownerIds, choices })
      announceImport(projectId)
      refreshReminderBadge()
      onEnd([...turns, { question, answer: importLabel }], importSummary(data, project))
    } catch (requestError) {
      setError(messageOf(requestError, 'Could not import leads. Check the file and try again.'))
      setWorking('')
    }
  }

  const busy = Boolean(working)
  const change = (index: number, next: Partial<ColumnChoice>) =>
    setChoices((all) => ({ ...all, [index]: { ...all[index], ...next } }))
  const columnProps = {
    targets: check?.targets ?? [],
    taken: takenTargets(choices),
    canAddFields: check?.can_add_fields ?? false,
    disabled: busy,
    onChange: change,
  }
  const saved = (preview?.created ?? 0) + (preview?.repeated ?? 0)
  const importLabel = `Import ${preview?.created ? `${preview.created} ${preview.created === 1 ? 'lead' : 'leads'}` : ''}`.trim()
  const lackingNote =
    isLastQuestion && lacking.length > 0
      ? `Choose which column holds the ${lacking.map((target) => target.label.toLowerCase()).join(' and the ')}. Every lead needs both.`
      : ''

  let main: ReactNode = null
  if (step.kind === 'owner' && people) {
    main = (
      <Button
        variant="contained"
        disabled={busy || people.length === 0}
        onClick={() =>
          giveTo(
            people,
            assignees
              .filter((person) => people.includes(person.id))
              .map((person) => person.full_name)
              .join(', '),
          )
        }
      >
        Next
      </Button>
    )
  } else if (step.kind === 'column' && column) {
    const choice = choices[column.index]
    main = (
      <Button
        variant="contained"
        disabled={busy || isUnnamed(choice) || Boolean(lackingNote)}
        onClick={() => void answer(answerColumn(choice))}
      >
        Next
      </Button>
    )
  } else if (step.kind === 'match') {
    main = (
      <Button variant="contained" disabled={busy || Boolean(lackingNote)} onClick={() => void answer('Yes, this is right')}>
        Yes, next
      </Button>
    )
  } else if (step.kind === 'preview') {
    main = (
      <Button variant="contained" disabled={busy || saved === 0} onClick={() => void save()}>
        {importLabel}
      </Button>
    )
  }

  return (
    <>
      {turns.map((turn, index) => (
        <Stack key={index} spacing={1.25}>
          <KaiBubble>{turn.question}</KaiBubble>
          <UserBubble>{turn.answer}</UserBubble>
        </Stack>
      ))}
      <Stack ref={current} spacing={1.25} role="group" aria-label="Import leads" sx={{ scrollMarginTop: 16 }}>
        <KaiBubble>{question}</KaiBubble>
        {step.kind === 'project' ? (
          <Options
            disabled={busy}
            options={projects.map((item) => ({ key: item.id, label: item.name, onClick: () => void chooseProject(item) }))}
          />
        ) : null}
        {step.kind === 'owner' ? (
          people ? (
            <Box sx={{ border: '1px solid var(--c-line)', borderRadius: '14px', py: 0.5 }}>
              {assignees.map((person) => (
                <Box
                  key={person.id}
                  component="label"
                  sx={{ display: 'flex', alignItems: 'center', gap: 0.5, px: 1, fontSize: 14, cursor: 'pointer' }}
                >
                  <Checkbox
                    size="small"
                    checked={people.includes(person.id)}
                    onChange={(event) =>
                      setPeople(
                        event.target.checked ? [...people, person.id] : people.filter((id) => id !== person.id),
                      )
                    }
                  />
                  {person.full_name}
                  {person.is_away ? ' (on leave)' : ''}
                </Box>
              ))}
            </Box>
          ) : (
            <Options
              disabled={busy}
              options={[
                {
                  key: IN_TURN,
                  label: 'Everyone on this project, in turn',
                  note: 'Shared equally. People on leave are left out.',
                  onClick: () => giveTo([IN_TURN], 'Everyone on this project, in turn'),
                },
                { key: WITH_ME, label: 'Keep with me', onClick: () => giveTo([WITH_ME], 'Keep with me') },
                { key: 'people', label: 'Choose people', onClick: () => setPeople([]) },
              ]}
            />
          )
        ) : null}
        {column ? <MissingColumn stacked column={column} choice={choices[column.index]} {...columnProps} /> : null}
        {step.kind === 'match' ? <PlacedColumns columns={placed} choices={choices} {...columnProps} /> : null}
        {step.kind === 'preview' && preview ? <ImportPreviewTable preview={preview} inChat /> : null}
        {lackingNote ? (
          <Typography variant="body2" color="warning.main">
            {lackingNote}
          </Typography>
        ) : null}
        {error ? <ErrorAlert message={error} /> : null}
        {working ? (
          <Box role="status">
            <Typography sx={{ fontSize: 12, mb: 0.5, color: 'var(--c-soft)' }}>{working}…</Typography>
            <LinearProgress />
          </Box>
        ) : null}
        <Stack
          direction="row"
          spacing={1}
          sx={{ position: 'sticky', bottom: -20, zIndex: 4, alignItems: 'center', bgcolor: 'var(--c-paper)', py: 1 }}
        >
          <Button
            color="inherit"
            size="small"
            disabled={busy}
            onClick={() => onEnd(turns, 'The import was cancelled. Nothing was saved.')}
          >
            Cancel import
          </Button>
          <Box sx={{ flex: 1 }} />
          {at > 0 || people ? (
            <Button color="inherit" disabled={busy} onClick={people ? () => setPeople(null) : back}>
              Back
            </Button>
          ) : null}
          {main}
        </Stack>
      </Stack>
    </>
  )
}

type Option = { key: string; label: string; note?: string; onClick: () => void }

function Options({ options, disabled }: { options: Option[]; disabled: boolean }) {
  return (
    <Stack spacing={0.75}>
      {options.map((option) => (
        <ButtonBase
          key={option.key}
          disabled={disabled}
          onClick={option.onClick}
          sx={{
            display: 'block',
            width: '100%',
            textAlign: 'left',
            px: 1.5,
            py: 1.1,
            border: '1px solid var(--c-line)',
            borderRadius: '12px',
            fontSize: 14,
            fontFamily: 'inherit',
            color: 'var(--c-ink)',
            '&:hover': { bgcolor: 'var(--c-tint)', borderColor: 'var(--c-main)' },
            '&.Mui-disabled': { opacity: 0.55 },
            '&:focus-visible': { outline: '2px solid var(--c-main)', outlineOffset: 2 },
          }}
        >
          {option.label}
          {option.note ? (
            <Box component="span" sx={{ display: 'block', fontSize: 12, color: 'var(--c-soft)' }}>
              {option.note}
            </Box>
          ) : null}
        </ButtonBase>
      ))}
    </Stack>
  )
}
