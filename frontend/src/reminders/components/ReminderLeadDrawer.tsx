import {
  Box,
  Button,
  ButtonBase,
  IconButton,
  Drawer,
  InputAdornment,
  MenuItem,
  Stack,
  TextField,
  Tooltip,
  Typography,
  useMediaQuery,
} from '@mui/material'
import { useTheme } from '@mui/material/styles'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { SvgIconComponent } from '@mui/icons-material'
import CloseRoundedIcon from '@mui/icons-material/CloseRounded'
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded'
import ReplayOutlinedIcon from '@mui/icons-material/ReplayOutlined'
import ThumbDownOffAltOutlinedIcon from '@mui/icons-material/ThumbDownOffAltOutlined'

import { PaperStack } from '../../components/common/PaperStack'
import { MonoId } from '../../components/common/ui'
import { CallIcon, ChatIcon, LaterIcon, NoAnswerIcon, WonIcon } from '../../theme/icons'
import { deepShadow, ease, serif } from '../../theme/theme'

import { ConfirmDialog } from '../../components/common/ConfirmDialog'
import { DeleteIconButton } from '../../components/common/DeleteIconButton'
import { isDuplicateBuiltinLeadField, resolveCallSummary } from '../../lead-fields/builtinLabels'
import type { LeadField, LeadFieldList } from '../../lead-fields/types'
import { OPTION_TYPES } from '../../lead-fields/types'
import {
  CUSTOM_STEP,
  FollowupPlanStep,
  nextCall,
} from '../../followup-plan/plan'
import {
  dateInputToIsoNoon,
  daysFromToday,
  followWhen,
  formatDueLabel,
  formatEnquiryDate,
  isoToDateInput,
} from '../../leads/lead-dates'
import {
  LEAD_SOURCES,
  Lead,
  LeadPriority,
  LeadStatus,
  PRIORITY_LABEL,
} from '../../leads/types'
import {
  DuplicateLeadDialog,
  duplicateMessage,
  type DuplicateWarning,
} from '../../leads/components/DuplicateLeadDialog'
import { OrderAmountDialog } from '../../leads/components/OrderAmountDialog'
import { stageLabel, useProjectStages } from '../../leads/stages'
import { useAssignees } from '../../leads/useAssignees'
import { useAuth } from '../../store/auth-context'
import { waNumber } from '../../templates/message'
import { ApiError } from '../../services/api/errors'
import { api } from '../../services/api/client'

type DrawerForm = {
  full_name: string
  mobile: string
  email: string
  city: string
  requirement: string
  call_summary: string
  lead_source: string
  priority: LeadPriority
  status: LeadStatus
  enquiry_date: string
  expected_value: string
  order_amount: string
  extra_values: Record<string, string>
}

const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })

const CALL_AGAIN = [
  { label: 'Tomorrow', days: 1 },
  { label: '3 days', days: 3 },
  { label: '1 week', days: 7 },
  { label: '1 month', days: 30 },
]

/** "120000.00" from the server reads as 120000 in the box. */
function amountInput(value: string | null): string {
  return value ? String(Number(value)) : ''
}

function formFromLead(lead: Lead): DrawerForm {
  const extras: Record<string, string> = {}
  for (const [key, value] of Object.entries(lead.extra_values ?? {})) {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      extras[key] = String(value)
    } else if (Array.isArray(value)) {
      extras[key] = value.map(String).join(', ')
    }
  }
  return {
    full_name: lead.full_name,
    mobile: lead.mobile,
    email: lead.email ?? '',
    city: lead.city ?? '',
    requirement: lead.requirement ?? '',
    call_summary: '',
    lead_source: lead.lead_source ?? '',
    priority: lead.priority,
    status: lead.status,
    enquiry_date: (lead.enquiry_date ?? '').slice(0, 10),
    expected_value: amountInput(lead.expected_value),
    order_amount: amountInput(lead.order_amount),
    extra_values: extras,
  }
}

type LeadCallItem = {
  id: string
  user_name: string
  outcome: string
  summary: string | null
  is_imported: boolean
  created_at: string
}

type LeadChangeItem = { id: string; action: string; actor_name: string; at: string; message: string }

type Props = {
  lead: Lead | null
  canUpdate: boolean
  canDelete?: boolean
  plan: FollowupPlanStep[]
  onClose: () => void
  /** `done` = the lead was dealt with (called, moved, won, lost), not only edited. */
  onChanged: (message: string, done?: boolean) => Promise<void>
  /** Shown as a card on the page instead of a side panel. */
  docked?: boolean
  /** Docked: how many more leads are waiting behind this one. */
  behind?: number
  /** Opens the message templates; without it WhatsApp opens directly. */
  onWhatsApp?: (lead: Lead) => void
}

function earlierNote(lead: Lead): string {
  return resolveCallSummary(lead.call_summary, lead.extra_values)
}

const NOTE_LABELS = new Set([
  'call summary',
  'follow-up notes',
  'follow up notes',
  'remarks',
  'discussion summary',
])

function extraHistoryNotes(lead: Lead, fields: LeadField[]): string[] {
  const notes: string[] = []
  const seen = new Set<string>()
  const add = (value: string) => {
    const text = value.trim()
    if (!text || seen.has(text)) return
    seen.add(text)
    notes.push(text)
  }
  add(earlierNote(lead))
  for (const field of fields) {
    const label = field.label.trim().toLowerCase()
    if (!NOTE_LABELS.has(label) && field.key !== 'follow_up_notes' && field.key !== 'remarks') continue
    const raw = lead.extra_values?.[field.key]
    if (typeof raw === 'string' || typeof raw === 'number') add(String(raw))
  }
  return notes
}

function structuredHistory(summary: string) {
  const lines = historyLines(summary)
  if (lines.length < 2 || lines.every((line) => line.title === 'Imported note')) return null
  return lines
}

function historyLines(note: string): { title: string; message: string }[] {
  return note
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const splitAt = line.indexOf(':')
      if (splitAt <= 0 || splitAt > 40) return { title: 'Imported note', message: line }
      const message = line.slice(splitAt + 1).trim()
      return { title: line.slice(0, splitAt).trim(), message: message || line }
    })
}

function formatHistoryDate(value: string | null | undefined): string {
  if (!value) return ''
  const trimmed = value.trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed) || /^\d{4}-\d{2}-\d{2}T00:00:00/.test(trimmed)) {
    const formatted = formatEnquiryDate(trimmed)
    return formatted === '—' ? '' : formatted
  }
  const date = new Date(trimmed)
  if (Number.isNaN(date.getTime())) {
    const formatted = formatEnquiryDate(trimmed)
    return formatted === '—' ? '' : formatted
  }
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

function importedHistoryDate(title: string, lead: Lead): string {
  const laterFollowup = /\bfollow/i.test(title) && /\b(2nd|2|second|3rd|third)\b/i.test(title)
  const raw = laterFollowup
    ? lead.next_followup_at || lead.enquiry_date || lead.created_at
    : lead.enquiry_date || lead.created_at
  return formatHistoryDate(raw)
}

/** Activity timeline row: a dot on a thin line, title, then the note. */
const historyRowSx = {
  position: 'relative',
  pl: 2.25,
  pb: 1.5,
  '&::before': {
    content: '""',
    position: 'absolute',
    left: 4,
    top: 6,
    width: 7,
    height: 7,
    borderRadius: '50%',
    bgcolor: 'var(--c-main)',
    boxShadow: '0 0 0 3px var(--c-paper)',
    zIndex: 1,
  },
  '&::after': {
    content: '""',
    position: 'absolute',
    left: 7,
    top: 12,
    bottom: -4,
    width: '1px',
    bgcolor: 'var(--c-track)',
  },
  '&:last-child::after': { display: 'none' },
  '& .MuiTypography-root': { fontSize: 13.5 },
} as const

function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <Typography sx={{ fontSize: 14, fontWeight: 600, color: 'text.secondary', mb: 1 }}>
      {children}
    </Typography>
  )
}

type EarlierItem = { key: string; at: string; title: string; when: string; text?: string | null }

/** What the customer said last, and everything before it, without showing the same note twice. */
function describeHistory(lead: Lead, fields: LeadField[], calls: LeadCallItem[]) {
  const items: EarlierItem[] = []
  const logged = new Set(calls.map((call) => (call.summary || '').trim()).filter(Boolean))
  for (const call of calls) {
    const lines = structuredHistory(call.summary || '')
    if (lines) {
      lines.forEach((line, index) =>
        items.push({
          key: `${call.id}-${index}`,
          at: call.created_at,
          title: line.title,
          when: importedHistoryDate(line.title, lead) || formatActivityAt(call.created_at),
          text: line.message,
        }),
      )
      continue
    }
    items.push({
      key: call.id,
      at: call.created_at,
      title: call.is_imported ? 'Imported note' : call.outcome === 'connected' ? 'Connected' : 'No answer',
      when: [call.user_name, formatActivityAt(call.created_at)].filter(Boolean).join(' · '),
      text: call.summary,
    })
  }
  extraHistoryNotes(lead, fields)
    .filter((note) => !logged.has(note))
    .flatMap(historyLines)
    .forEach((line, index) =>
      items.push({
        key: `imported-${index}-${line.title}`,
        at: '',
        title: line.title,
        when: importedHistoryDate(line.title, lead),
        text: line.message,
      }),
    )
  const last = items.find((item) => item.text && item.title !== 'No answer') ?? items.find((item) => item.text)
  if (last) {
    return {
      said: last.text as string,
      saidBy: [last.title === 'Connected' ? 'Last call' : last.title, last.when].filter(Boolean).join(' · '),
      earlier: items.filter((item) => item !== last),
    }
  }
  return {
    said: calls.length ? 'Called, but nobody picked up yet.' : 'First call. Nobody has spoken to them yet.',
    saidBy: '',
    earlier: items,
  }
}

function Timeline({ items, changes }: { items: EarlierItem[]; changes: LeadChangeItem[] }) {
  const rows = [
    ...items.map((item) => ({ ...item, change: false })),
    ...changes.map((change) => ({
      key: change.id,
      at: change.at,
      title: change.message,
      when: `${change.actor_name} · ${formatActivityAt(change.at)}`,
      text: null,
      change: true,
    })),
  ].sort((a, b) => b.at.localeCompare(a.at))
  return (
    <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none' }}>
      {rows.map((row) => (
        <Box
          component="li"
          key={row.key}
          sx={{ ...historyRowSx, '&::before': { ...historyRowSx['&::before'], bgcolor: row.change ? 'var(--c-edge)' : 'var(--c-main)' } }}
        >
          <Typography variant="body2" sx={{ fontWeight: row.change ? 400 : 600 }}>
            {row.title}
            <Box component="span" sx={{ color: 'text.secondary', fontWeight: 400 }}>
              {row.when ? ` · ${row.when}` : ''}
            </Box>
          </Typography>
          {row.text ? (
            <Typography variant="body2" sx={{ whiteSpace: 'pre-line' }}>
              {row.text}
            </Typography>
          ) : null}
        </Box>
      ))}
    </Box>
  )
}

/** One round of the bottom row: an icon with its name on hover. */
function DockAction({
  title,
  icon: Icon,
  onClick,
  href,
  external,
  danger,
  disabled,
}: {
  title: string
  icon: SvgIconComponent
  onClick?: () => void
  href?: string
  external?: boolean
  danger?: boolean
  disabled?: boolean
}) {
  const linkProps = href ? { component: 'a' as const, href, ...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {}) } : {}
  return (
    <Tooltip title={title}>
      <span>
        <IconButton
          {...linkProps}
          aria-label={title}
          onClick={onClick}
          disabled={disabled}
          sx={{
            width: 46,
            height: 48,
            borderRadius: '13px',
            bgcolor: 'var(--c-paper)',
            color: 'var(--c-ink)',
            boxShadow: '0 0 0 1px var(--c-line)',
            '&:hover': { bgcolor: 'var(--c-paper)', color: danger ? 'var(--c-late)' : 'var(--c-main)', transform: 'translateY(-2px)' },
            '&.Mui-disabled': { bgcolor: 'var(--c-paper)' },
          }}
        >
          <Icon sx={{ fontSize: 21 }} />
        </IconButton>
      </span>
    </Tooltip>
  )
}

function formatActivityAt(value: string) {
  return formatHistoryDate(value) || value
}

export function ReminderLeadDrawer({ lead, canUpdate, canDelete = false, plan, onClose, onChanged, docked = false, behind = 0, onWhatsApp }: Props) {
  const theme = useTheme()
  const phone = useMediaQuery(theme.breakpoints.down('md'))
  const open = Boolean(lead)
  const { user } = useAuth()
  const canAssign = canUpdate && Boolean(user?.permissions.includes('leads.assign'))
  const assignees = useAssignees(canAssign)
  const stages = useProjectStages(lead?.project_id)
  const shownLead = useRef<string | null>(null)
  /** Notes being typed, per lead: opening another lead must not lose them. */
  const drafts = useRef(new Map<string, string>())
  const stackRef = useRef<HTMLDivElement>(null)
  const sheetRef = useRef<HTMLDivElement>(null)

  const [form, setForm] = useState<DrawerForm | null>(null)
  const [fields, setFields] = useState<LeadField[]>([])
  const [calls, setCalls] = useState<LeadCallItem[]>([])
  const [changes, setChanges] = useState<LeadChangeItem[]>([])
  const [nextDate, setNextDate] = useState('')
  const [wonStatus, setWonStatus] = useState<string | null>(null)
  const [duplicate, setDuplicate] = useState<DuplicateWarning | null>(null)
  const [historyFor, setHistoryFor] = useState<string | null>(null)
  const [detailsOpen, setDetailsOpen] = useState(!docked)
  const [saving, setSaving] = useState(false)
  const [localError, setLocalError] = useState('')
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false)
  const [confirmClearOpen, setConfirmClearOpen] = useState(false)

  const loadHistory = useCallback(async (leadId: string) => {
    const [callResult, changeResult] = await Promise.allSettled([
      api.get<{ items: LeadCallItem[] }>(`/api/v1/leads/${leadId}/calls`),
      api.get<{ items: LeadChangeItem[] }>(`/api/v1/leads/${leadId}/activity?limit=100`),
    ])
    if (shownLead.current !== leadId) return
    setCalls(callResult.status === 'fulfilled' ? callResult.value.data.items : [])
    // Calls have their own rows with the full note.
    setChanges(
      changeResult.status === 'fulfilled'
        ? changeResult.value.data.items.filter((item) => item.action !== 'lead_call_logged')
        : [],
    )
    setHistoryFor(leadId)
  }, [])

  const leadId = lead?.id
  const projectId = lead?.project_id

  useEffect(() => {
    if (!lead) {
      shownLead.current = null
      setForm(null)
      setCalls([])
      setChanges([])
      setLocalError('')
      return
    }
    // The same lead comes back after every save; a note that is still being typed must survive that.
    const sameLead = shownLead.current === lead.id
    shownLead.current = lead.id
    setForm({ ...formFromLead(lead), call_summary: drafts.current.get(lead.id) ?? '' })
    if (!sameLead) {
      setLocalError('')
      setCalls([])
      setChanges([])
    }
    void loadHistory(lead.id)
  }, [lead, loadHistory])

  useEffect(() => {
    setFields([])
    if (!projectId) return
    let active = true
    api
      .get<LeadFieldList>(`/api/v1/lead-fields?project_id=${projectId}`)
      .then((result) => {
        if (active) setFields(result.data.items.filter((field) => field.is_active))
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [projectId])

  // The plan suggests the next call; it can be changed before saving. After the last step a date that is still ahead stays.
  const suggested = useMemo(() => (lead ? nextCall(plan, lead.plan_step) : null), [lead, plan])
  useEffect(() => {
    const ahead = followWhen(lead?.next_followup_at) === 'u' ? isoToDateInput(lead?.next_followup_at) : ''
    setNextDate(suggested ? isoToDateInput(daysFromToday(suggested.days)) : ahead)
  }, [leadId, lead?.next_followup_at, suggested?.days, suggested?.step]) // eslint-disable-line react-hooks/exhaustive-deps

  const stage = stages.find((item) => item.key === lead?.status)
  const isWon = Boolean(stage?.is_won)
  const closed = isWon || Boolean(stage?.is_lost)
  const wonStage = stages.find((item) => item.is_won)
  const lostStage = stages.find((item) => item.is_lost)
  const openStage =
    stages.find((item) => !item.is_entry && !item.is_won && !item.is_lost) ?? stages.find((item) => item.is_entry)

  /** The finished card slides off the pile while the next one comes up. */
  const flyAway = useCallback((toRight: boolean) => {
    const sheet = sheetRef.current
    const stack = stackRef.current
    if (!docked || !sheet || !stack || !sheet.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const ghost = sheet.cloneNode(true) as HTMLElement
    ghost.inert = true
    ghost.setAttribute('aria-hidden', 'true')
    Object.assign(ghost.style, {
      position: 'absolute', zIndex: '3', top: `${sheet.offsetTop}px`, left: '0', width: `${sheet.offsetWidth}px`, height: `${sheet.offsetHeight}px`,
      pointerEvents: 'none', animation: `sheetOut .36s ${ease} forwards`,
    })
    ghost.style.setProperty('--fly', toRight ? '60%' : '-60%')
    ghost.style.setProperty('--turn', toRight ? '6deg' : '-6deg')
    stack.append(ghost)
    window.setTimeout(() => ghost.remove(), 360)
  }, [docked])

  const finish = useCallback(
    async (message: string, toRight = false) => {
      flyAway(toRight)
      await onChanged(message, true)
    },
    [flyAway, onChanged],
  )

  const patch = useCallback(
    async (body: Record<string, unknown>, message: string, done?: 'moved' | 'won'): Promise<void> => {
      if (!lead) return
      setSaving(true)
      setLocalError('')
      try {
        await api.patch(`/api/v1/leads/${lead.id}`, body)
        setDuplicate(null)
        setWonStatus(null)
        if (done) await finish(message, done === 'won')
        else await onChanged(message)
      } catch (requestError) {
        const sameNumber = duplicateMessage(requestError)
        if (sameNumber) {
          setDuplicate({
            message: sameNumber,
            retry: () => void patch({ ...body, allow_duplicate: true }, message, done),
          })
          return
        }
        setDuplicate(null)
        setLocalError(requestError instanceof ApiError ? requestError.message : 'Could not update lead.')
      } finally {
        setSaving(false)
      }
    },
    [lead, onChanged, finish],
  )

  async function saveField(body: Record<string, unknown>) {
    if (!lead || !canUpdate) return
    await patch(body, 'Lead updated.')
  }

  async function deleteLead() {
    if (!lead || !canDelete) return
    const name = lead.full_name
    setSaving(true)
    setLocalError('')
    try {
      await api.delete(`/api/v1/leads/${lead.id}`)
      setConfirmDeleteOpen(false)
      onClose()
      await onChanged(`Lead deleted · ${name}`)
    } catch (requestError) {
      setLocalError(requestError instanceof ApiError ? requestError.message : 'Could not delete lead.')
      setConfirmDeleteOpen(false)
    } finally {
      setSaving(false)
    }
  }

  async function markNoAnswer() {
    if (!lead || !form) return
    setSaving(true)
    setLocalError('')
    try {
      await api.post(`/api/v1/leads/${lead.id}/calls`, {
        outcome: 'no_answer',
        summary: form.call_summary.trim() || null,
        next_followup_at: daysFromToday(1, lead.next_followup_at),
      })
      writeNote('')
      await finish(`No answer · ${lead.full_name}. Reminder set for tomorrow.`)
    } catch (requestError) {
      setLocalError(requestError instanceof ApiError ? requestError.message : 'Could not save this call.')
    } finally {
      setSaving(false)
    }
  }

  function writeNote(text: string) {
    if (!lead) return
    if (text) drafts.current.set(lead.id, text)
    else drafts.current.delete(lead.id)
    setForm((current) => (current ? { ...current, call_summary: text } : current))
  }

  async function saveThisCall() {
    if (!lead || !form) return
    const summary = form.call_summary.trim()
    if (!summary) {
      setLocalError('Write what was said on this call.')
      return
    }
    const next = nextDate ? dateInputToIsoNoon(nextDate) : null
    if (nextDate && !next) {
      setLocalError('Pick a valid next date.')
      return
    }
    setSaving(true)
    setLocalError('')
    try {
      // One request: the call and its next date are saved together, or not at all.
      await api.post(`/api/v1/leads/${lead.id}/calls`, {
        outcome: 'connected',
        summary,
        ...(closed ? {} : { next_followup_at: next }),
        ...(!closed && next && suggested ? { plan_step: suggested.step } : {}),
      })
      writeNote('')
      await finish(`Call saved · ${lead.full_name}`, true)
    } catch (requestError) {
      setLocalError(requestError instanceof ApiError ? requestError.message : 'Could not save this call.')
    } finally {
      setSaving(false)
    }
  }

  const history = lead ? describeHistory(lead, fields, calls) : null
  const late = followWhen(lead?.next_followup_at) === 'o'
  const dateChanged = nextDate !== isoToDateInput(lead?.next_followup_at)
  const typed = Boolean(form?.call_summary.trim())

  const sheet =
    lead && form && history ? (
      <Box
        ref={sheetRef}
        key={lead.id}
        sx={{
          minHeight: 0,
          flex: '1 1 auto',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          bgcolor: 'var(--c-paper)',
          ...(docked
            ? { border: '1px solid var(--c-line)', borderRadius: '18px', boxShadow: deepShadow, animation: `sheetIn .42s ${ease}` }
            : {}),
        }}
      >
        <Stack direction="row" spacing={1} sx={{ flexShrink: 0, alignItems: 'center', minHeight: 50, pl: 2.75, pr: 1.25, borderBottom: '1px solid var(--c-line)' }}>
          <Typography noWrap sx={{ fontWeight: 620, fontSize: 16 }}>
            {lead.full_name}
          </Typography>
          <MonoId sx={{ flexShrink: 0 }}>{lead.lead_number}</MonoId>
          <Box sx={{ flex: 1 }} />
          {lead.next_followup_at ? (
            <Typography noWrap sx={{ flexShrink: 0, fontSize: 14, fontWeight: late ? 600 : 400, color: late ? 'var(--c-late)' : 'text.secondary', pr: 0.75 }}>
              {late ? `Due ${formatDueLabel(lead.next_followup_at)}` : formatDueLabel(lead.next_followup_at)}
            </Typography>
          ) : null}
          {canDelete ? (
            <DeleteIconButton onClick={() => setConfirmDeleteOpen(true)} disabled={saving} tooltip="Delete lead" />
          ) : null}
          {docked ? null : (
            <Tooltip title="Close">
              <IconButton size="small" aria-label="Close" onClick={onClose}>
                <CloseRoundedIcon sx={{ fontSize: 20 }} />
              </IconButton>
            </Tooltip>
          )}
        </Stack>

        <Stack spacing={2.25} sx={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto', px: 2.75, pt: 2.25, pb: 3 }}>
          {localError ? (
            <Typography role="alert" color="error" variant="body2">
              {localError}
            </Typography>
          ) : null}

          <Box>
            <Typography component="h2" sx={{ fontFamily: serif, fontWeight: 600, fontSize: 26, lineHeight: 1.18, letterSpacing: '-0.01em', overflowWrap: 'anywhere' }}>
              {lead.requirement || 'Requirement not noted'}
            </Typography>
            <Typography sx={{ mt: 0.5, color: 'text.secondary' }}>
              {[lead.city, lead.project_name].filter(Boolean).join(', ')}
            </Typography>
            <Stack direction="row" spacing={1.25} useFlexGap sx={{ mt: 1.25, alignItems: 'baseline', flexWrap: 'wrap' }}>
              {lead.order_amount ?? lead.expected_value ? (
                <Typography sx={{ fontSize: 20, fontWeight: 620, fontVariantNumeric: 'tabular-nums' }}>
                  {rupees.format(Number(lead.order_amount ?? lead.expected_value))}
                </Typography>
              ) : null}
              <Typography sx={{ color: 'text.secondary' }}>
                {stageLabel(stages, lead.status)}, {(PRIORITY_LABEL[lead.priority] ?? lead.priority).toLowerCase()} lead
              </Typography>
            </Stack>
          </Box>

          {historyFor === lead.id ? (
            <Box sx={{ borderRadius: '12px', bgcolor: 'var(--c-raise)', px: 2.25, py: 1.75 }}>
              <Typography sx={{ fontFamily: serif, fontSize: 18, lineHeight: 1.4, whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>
                {history.said}
              </Typography>
              {history.saidBy ? (
                <Typography sx={{ mt: 0.5, fontSize: 13, color: 'text.secondary' }}>{history.saidBy}</Typography>
              ) : null}
            </Box>
          ) : null}

          {canUpdate ? (
            <TextField
              hiddenLabel
              inputProps={{ 'aria-label': 'This call' }}
              value={form.call_summary}
              disabled={saving}
              multiline
              minRows={2}
              fullWidth
              placeholder="What did they say?"
              onChange={(event) => writeNote(event.target.value)}
            />
          ) : null}

          {canUpdate && !closed ? (
            <Box role="group" aria-label="Call again">
              <SectionLabel>Call again</SectionLabel>
              <Stack direction="row" spacing={0.75} useFlexGap sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
                {CALL_AGAIN.map((choice) => {
                  const day = isoToDateInput(daysFromToday(choice.days))
                  const on = nextDate === day
                  return (
                    <ButtonBase
                      key={choice.label}
                      aria-pressed={on}
                      disabled={saving}
                      onClick={() => setNextDate(day)}
                      sx={{
                        height: 38,
                        px: 1.5,
                        borderRadius: '10px',
                        border: '1px solid',
                        borderColor: on ? 'var(--c-main)' : 'var(--c-line)',
                        bgcolor: on ? 'var(--c-main)' : 'transparent',
                        color: on ? 'var(--c-onmain)' : 'var(--c-ink)',
                        fontSize: 14,
                        '&:hover': { borderColor: 'var(--c-main)' },
                        '&:focus-visible': { outline: '2px solid var(--c-main)', outlineOffset: 2 },
                      }}
                    >
                      {choice.label}
                    </ButtonBase>
                  )
                })}
                <TextField
                  hiddenLabel
                  type="date"
                  value={nextDate}
                  disabled={saving}
                  slotProps={{ htmlInput: { min: isoToDateInput(daysFromToday(0)), 'aria-label': 'Next call' } }}
                  sx={{ width: 150, '& .MuiOutlinedInput-root': { minHeight: 38, height: 38, borderRadius: '10px' } }}
                  onChange={(event) => setNextDate(event.target.value)}
                />
              </Stack>
              <Stack direction="row" spacing={0.5} useFlexGap sx={{ mt: 0.5, minHeight: 32, flexWrap: 'wrap', alignItems: 'center' }}>
                <Typography sx={{ fontSize: 13, color: 'text.secondary', mr: 'auto' }}>
                  {!nextDate
                    ? 'No date: this lead leaves Reminders'
                    : suggested && suggested.step !== CUSTOM_STEP && nextDate === isoToDateInput(daysFromToday(suggested.days))
                      ? `Plan: ${suggested.step}`
                      : ''}
                </Typography>
                {nextDate && dateChanged && !typed ? (
                  <Button
                    size="small"
                    disabled={saving}
                    onClick={() => {
                      const iso = dateInputToIsoNoon(nextDate)
                      if (!iso) {
                        setLocalError('Pick a valid date.')
                        return
                      }
                      void patch({ plan_step: CUSTOM_STEP, next_followup_at: iso }, `Reminder scheduled · ${lead.full_name}`, 'moved')
                    }}
                  >
                    Only change the date
                  </Button>
                ) : null}
                {lead.next_followup_at ? (
                  <Button size="small" color="error" disabled={saving} onClick={() => setConfirmClearOpen(true)}>
                    Remove reminder
                  </Button>
                ) : null}
              </Stack>
            </Box>
          ) : null}

          {history.earlier.length || changes.length ? (
            <Box>
              <SectionLabel>Earlier</SectionLabel>
              <Timeline items={history.earlier} changes={changes} />
            </Box>
          ) : null}

          <Box>
            <ButtonBase
              aria-expanded={detailsOpen}
              onClick={() => setDetailsOpen((value) => !value)}
              sx={{ gap: 0.5, py: 0.5, borderRadius: '8px', fontSize: 14, fontWeight: 600, color: 'text.secondary', '&:hover': { color: 'text.primary' }, '&:focus-visible': { outline: '2px solid var(--c-main)', outlineOffset: 2 } }}
            >
              Lead details
              <ExpandMoreRoundedIcon sx={{ fontSize: 20, transition: 'transform .2s', transform: detailsOpen ? 'rotate(180deg)' : 'none' }} />
            </ButtonBase>
            {detailsOpen ? (
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' },
                gap: 1.5,
                mt: 1.5,
              }}
            >
              <TextField
                label="Contact Person Name"
                value={form.full_name}
                disabled={!canUpdate || saving}
                onChange={(event) => setForm({ ...form, full_name: event.target.value })}
                onBlur={() => {
                  if (form.full_name.trim() && form.full_name !== lead.full_name) {
                    void saveField({ full_name: form.full_name.trim() })
                  }
                }}
              />
              <TextField
                label="Mobile Number"
                value={form.mobile}
                disabled={!canUpdate || saving}
                onChange={(event) => setForm({ ...form, mobile: event.target.value })}
                onBlur={() => {
                  if (form.mobile.trim() && form.mobile !== lead.mobile) {
                    void saveField({ mobile: form.mobile.trim() })
                  }
                }}
              />
              <TextField
                label="Enquiry Date"
                type="date"
                value={form.enquiry_date}
                disabled
                InputLabelProps={{ shrink: true }}
              />
              <TextField
                label="Location"
                value={form.city}
                disabled={!canUpdate || saving}
                onChange={(event) => setForm({ ...form, city: event.target.value })}
                onBlur={() => {
                  if (form.city !== (lead.city ?? '')) {
                    void saveField({ city: form.city.trim() || null })
                  }
                }}
              />
              <TextField
                label="Email"
                value={form.email}
                disabled={!canUpdate || saving}
                onChange={(event) => setForm({ ...form, email: event.target.value })}
                onBlur={() => {
                  if (form.email !== (lead.email ?? '')) {
                    void saveField({ email: form.email.trim() || null })
                  }
                }}
              />
              <TextField
                label="Requirement"
                value={form.requirement}
                disabled={!canUpdate || saving}
                onChange={(event) => setForm({ ...form, requirement: event.target.value })}
                onBlur={() => {
                  if (form.requirement !== (lead.requirement ?? '')) {
                    void saveField({ requirement: form.requirement.trim() || null })
                  }
                }}
              />
              <TextField
                label="Expected value"
                type="number"
                value={form.expected_value}
                disabled={!canUpdate || saving}
                slotProps={{
                  input: { startAdornment: <InputAdornment position="start">₹</InputAdornment> },
                  htmlInput: { min: 0 },
                }}
                onChange={(event) => setForm({ ...form, expected_value: event.target.value })}
                onBlur={() => {
                  if (form.expected_value !== amountInput(lead.expected_value)) {
                    void saveField({ expected_value: form.expected_value.trim() || null })
                  }
                }}
              />
              {isWon ? (
                <TextField
                  label="Final order amount"
                  type="number"
                  value={form.order_amount}
                  disabled={!canUpdate || saving}
                  slotProps={{
                    input: { startAdornment: <InputAdornment position="start">₹</InputAdornment> },
                    htmlInput: { min: 0 },
                  }}
                  onChange={(event) => setForm({ ...form, order_amount: event.target.value })}
                  onBlur={() => {
                    if (form.order_amount !== amountInput(lead.order_amount)) {
                      void saveField({ order_amount: form.order_amount.trim() || null })
                    }
                  }}
                />
              ) : null}
              {canAssign ? (
                <TextField
                  select
                  label="Salesperson"
                  value={lead.owner_id}
                  disabled={saving}
                  onChange={(event) => {
                    const person = assignees.find((item) => item.id === event.target.value)
                    if (person) void patch({ owner_id: person.id }, `Given to ${person.full_name} · ${lead.full_name}`)
                  }}
                >
                  {assignees.some((item) => item.id === lead.owner_id) ? null : (
                    <MenuItem value={lead.owner_id}>{lead.owner_name ?? 'Former member'}</MenuItem>
                  )}
                  {assignees.map((person) => (
                    <MenuItem key={person.id} value={person.id}>
                      {person.full_name}
                    </MenuItem>
                  ))}
                </TextField>
              ) : null}
              <TextField
                select
                label="Lead Source"
                value={form.lead_source}
                disabled={!canUpdate || saving}
                onChange={(event) => {
                  const lead_source = event.target.value
                  setForm({ ...form, lead_source })
                  void saveField({ lead_source: lead_source || null })
                }}
              >
                <MenuItem value="">—</MenuItem>
                {form.lead_source && !(LEAD_SOURCES as readonly string[]).includes(form.lead_source) ? (
                  <MenuItem value={form.lead_source}>{form.lead_source}</MenuItem>
                ) : null}
                {LEAD_SOURCES.map((source) => (
                  <MenuItem key={source} value={source}>
                    {source}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                select
                label="Priority"
                value={form.priority}
                disabled={!canUpdate || saving}
                onChange={(event) => {
                  const priority = event.target.value as LeadPriority
                  setForm({ ...form, priority })
                  void saveField({ priority })
                }}
              >
                <MenuItem value="high">{PRIORITY_LABEL.high}</MenuItem>
                <MenuItem value="medium">{PRIORITY_LABEL.medium}</MenuItem>
                <MenuItem value="low">{PRIORITY_LABEL.low}</MenuItem>
              </TextField>
              <TextField
                select
                label="Status"
                value={form.status}
                disabled={!canUpdate || saving || closed}
                onChange={(event) => {
                  const status = event.target.value as LeadStatus
                  if (stages.find((item) => item.key === status)?.is_won) {
                    setLocalError('')
                    setWonStatus(status)
                    return
                  }
                  setForm({ ...form, status })
                  void saveField({ status })
                }}
              >
                {stages.some((item) => item.key === form.status) ? null : (
                  <MenuItem value={form.status}>{stageLabel(stages, form.status)}</MenuItem>
                )}
                {stages.map((item) => (
                  <MenuItem key={item.key} value={item.key}>
                    {item.label}
                  </MenuItem>
                ))}
              </TextField>
              {/* Hidden for now: Selling point / Interested product / Student strength / No of branch */}
              {fields
                .filter((field) => !isDuplicateBuiltinLeadField(field.label, field.key))
                .map((field) => {
                const value = form.extra_values[field.key] ?? ''
                if (OPTION_TYPES.has(field.field_type)) {
                  return (
                    <TextField
                      key={field.id}
                      select
                      label={field.label}
                      value={value}
                      disabled={!canUpdate || saving}
                      onChange={(event) => {
                        const next = event.target.value
                        const extra_values = { ...form.extra_values, [field.key]: next }
                        setForm({ ...form, extra_values })
                        void saveField({
                          extra_values: { ...(lead.extra_values ?? {}), [field.key]: next || null },
                        })
                      }}
                    >
                      <MenuItem value="">—</MenuItem>
                      {(field.options ?? []).map((option) => (
                        <MenuItem key={option} value={option}>
                          {option}
                        </MenuItem>
                      ))}
                    </TextField>
                  )
                }
                return (
                  <TextField
                    key={field.id}
                    label={field.label}
                    type={field.field_type === 'date' ? 'date' : field.field_type === 'number' ? 'number' : 'text'}
                    value={value}
                    disabled={!canUpdate || saving}
                    InputLabelProps={field.field_type === 'date' ? { shrink: true } : undefined}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        extra_values: { ...form.extra_values, [field.key]: event.target.value },
                      })
                    }
                    onBlur={() => {
                      const next = form.extra_values[field.key] ?? ''
                      const prev = String(lead.extra_values?.[field.key] ?? '')
                      if (next !== prev) {
                        void saveField({
                          extra_values: { ...(lead.extra_values ?? {}), [field.key]: next || null },
                        })
                      }
                    }}
                  />
                )
              })}
            </Box>

            ) : null}
          </Box>
        </Stack>
      </Box>
    ) : null

  const dock =
    lead && form && (canUpdate || lead.mobile) ? (
      <Stack
        direction="row"
        spacing={0.875}
        useFlexGap
        sx={{
          flexShrink: 0,
          flexWrap: 'wrap',
          ...(docked ? { pt: 1.75 } : { p: 1.75, bgcolor: 'var(--c-raise)', borderTop: '1px solid var(--c-line)' }),
        }}
      >
        {canUpdate && (!closed || lead.next_followup_at) ? (
          <>
            <DockAction title="No answer, call tomorrow" icon={NoAnswerIcon} disabled={saving} onClick={() => void markNoAnswer()} />
            <DockAction
              title="Move to tomorrow"
              icon={LaterIcon}
              disabled={saving}
              onClick={() =>
                void patch({ next_followup_at: daysFromToday(1, lead.next_followup_at) }, `Moved to tomorrow · ${lead.full_name}`, 'moved')
              }
            />
          </>
        ) : null}
        {lead.mobile ? (
          <>
            <DockAction title={`Call ${lead.mobile}`} icon={CallIcon} href={`tel:${lead.mobile}`} />
            {onWhatsApp ? (
              <DockAction title="WhatsApp" icon={ChatIcon} onClick={() => onWhatsApp(lead)} />
            ) : (
              <DockAction title="WhatsApp" icon={ChatIcon} href={`https://wa.me/${waNumber(lead.mobile)}`} external />
            )}
          </>
        ) : null}
        {canUpdate && !closed && wonStage ? (
          <DockAction
            title="Mark won"
            icon={WonIcon}
            disabled={saving}
            onClick={() => {
              setLocalError('')
              setWonStatus(wonStage.key)
            }}
          />
        ) : null}
        {canUpdate && !closed && lostStage ? (
          <DockAction
            title="Mark lost"
            icon={ThumbDownOffAltOutlinedIcon}
            danger
            disabled={saving}
            onClick={() => void patch({ status: lostStage.key, next_followup_at: null }, `Marked lost · ${lead.full_name}`, 'moved')}
          />
        ) : null}
        {canUpdate && closed ? (
          <DockAction
            title="Reopen lead"
            icon={ReplayOutlinedIcon}
            disabled={saving}
            onClick={() =>
              void patch(
                {
                  status: openStage?.key ?? 'new',
                  plan_step: plan[0]?.label || 'Day 1',
                  next_followup_at: daysFromToday(plan[0]?.gapDays ?? 1),
                },
                `Reopened · ${lead.full_name}`,
              )
            }
          />
        ) : null}
        {canUpdate ? (
          <Button
            variant="contained"
            disabled={saving || !typed}
            onClick={() => void saveThisCall()}
            sx={{ flex: '1 1 104px', minHeight: 48, borderRadius: '13px', whiteSpace: 'nowrap' }}
          >
            Save call
          </Button>
        ) : null}
      </Stack>
    ) : null

  return (
    <>
      {docked ? (
        lead ? (
          <PaperStack ref={stackRef} behind={behind} sx={{ height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
            {sheet}
            {dock}
          </PaperStack>
        ) : null
      ) : (
        <Drawer
          anchor={phone ? 'bottom' : 'right'}
          open={open}
          onClose={(_event, reason) => {
            if (reason === 'backdropClick' || reason === 'escapeKeyDown') return
            onClose()
          }}
          PaperProps={{
            sx: {
              width: { xs: '100%', sm: 480 },
              maxWidth: '100%',
              height: { xs: 'auto', sm: '100%' },
              maxHeight: { xs: '92dvh', sm: '100%' },
              borderTopLeftRadius: { xs: 18, sm: 0 },
              borderTopRightRadius: { xs: 18, sm: 0 },
              p: 0,
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              boxShadow: deepShadow,
              borderLeft: '1px solid var(--c-line)',
            },
          }}
        >
          {sheet}
          {dock}
        </Drawer>
      )}

      <OrderAmountDialog
        open={Boolean(lead && wonStatus)}
        leadName={lead?.full_name ?? ''}
        expected={lead?.order_amount ?? lead?.expected_value}
        busy={saving}
        error={localError}
        onClose={() => {
          setWonStatus(null)
          setLocalError('')
        }}
        onSave={(amount) => {
          if (lead && wonStatus) void patch({ status: wonStatus, order_amount: amount }, `Won · ${lead.full_name}`, 'won')
        }}
      />

      <DuplicateLeadDialog
        warning={duplicate}
        busy={saving}
        onClose={() => {
          setDuplicate(null)
          if (form && lead) setForm({ ...form, mobile: lead.mobile })
        }}
      />

      <ConfirmDialog
        open={confirmDeleteOpen}
        title={lead ? `Delete ${lead.full_name}?` : 'Delete lead?'}
        description="It moves to Leads → Deleted, where it can be brought back."
        confirmLabel="Delete"
        loading={saving}
        onCancel={() => setConfirmDeleteOpen(false)}
        onConfirm={() => void deleteLead()}
      />

      <ConfirmDialog
        open={confirmClearOpen}
        title="Remove this reminder?"
        description="Clear the next follow-up date for this lead?"
        confirmLabel="Remove"
        loading={saving}
        onCancel={() => setConfirmClearOpen(false)}
        onConfirm={() => {
          setConfirmClearOpen(false)
          if (lead) void patch({ next_followup_at: null }, `Reminder removed · ${lead.full_name}`, 'moved')
        }}
      />
    </>
  )
}
