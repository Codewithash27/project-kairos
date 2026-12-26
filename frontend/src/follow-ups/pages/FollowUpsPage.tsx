import {
  Alert,
  Box,
  ButtonBase,
  IconButton,
  InputBase,
  Stack,
  Tooltip,
  Typography,
  useMediaQuery,
} from '@mui/material'
import { useTheme } from '@mui/material/styles'
import { useCallback, useEffect, useRef, useState } from 'react'

import { ErrorAlert } from '../../components/common/ErrorAlert'
import { LoadingScreen } from '../../components/common/LoadingScreen'
import { columnHeaderSx } from '../../components/common/tableStyles'
import { resolveCallSummary } from '../../lead-fields/builtinLabels'
import { Pager } from '../../components/common/Pager'
import { FollowupPlanSettingsDialog } from '../../followup-plan/FollowupPlanSettingsDialog'
import { useFollowupPlan } from '../../followup-plan/useFollowupPlan'
import { useDebounced } from '../../hooks/useDebounced'
import { useOpenLead } from '../../leads/useOpenLead'
import { refreshReminderBadge } from '../../reminders/reminder-badge'
import { followWhen, formatDueLabel, parseFollowup, type FollowWhen } from '../../leads/lead-dates'
import {
  Lead,
  LeadList,
  LeadProjectOption,
  PRIORITY_LABEL,
  PRIORITY_TONE,
  type LeadPriority,
} from '../../leads/types'
import { ReminderLeadDrawer } from '../../reminders/components/ReminderLeadDrawer'
import { ApiError } from '../../services/api/errors'
import { searchBoxSx, toolbarIconSx } from '../../components/common/toolbarStyles'
import { api } from '../../services/api/client'
import { useAuth } from '../../store/auth-context'
import { FilterChip, MonoId, NameAvatar, TonePill, ViewTabs, PageTitle, glassSx } from '../../components/common/ui'
import { mono } from '../../theme/theme'
import EditCalendarOutlinedIcon from '@mui/icons-material/EditCalendarOutlined'
import FolderOutlinedIcon from '@mui/icons-material/FolderOutlined'
import SearchRoundedIcon from '@mui/icons-material/SearchRounded'

function dateChipSx(set: boolean) {
  return {
    height: 34,
    px: 1,
    fontSize: 13,
    borderRadius: '10px',
    border: set ? '1px solid color-mix(in srgb, var(--c-main) 40%, transparent)' : '1px solid var(--c-line)',
    bgcolor: set ? 'color-mix(in srgb, var(--c-main) 14%, transparent)' : 'var(--c-field)',
    color: set ? 'var(--c-main)' : 'text.secondary',
    '& input': { p: 0 },
  } as const
}

type DueFilter = 'ALL' | FollowWhen

const PER_PAGE = 20
const DUE_PARAM: Record<FollowWhen, string> = { o: 'late', t: 'today', u: 'upcoming' }

/**
 * Follow-ups ≠ Reminders.
 * Reminders = today’s call workbench (quick actions).
 * Follow-ups = who is due next — remark + date + channel; open drawer to act.
 */

function lastRemark(lead: Lead): { title: string; detail?: string } {
  const fromSummary = resolveCallSummary(lead.call_summary, lead.extra_values)
  const fromReq = (lead.requirement || '').trim()
  const text = fromSummary || fromReq
  if (!text) return { title: 'No remark yet' }

  const lines = text
    .split(/\n+/)
    .map((line: string) => line.trim())
    .filter(Boolean)
  if (lines.length === 0) return { title: 'No remark yet' }
  if (lines.length === 1) return { title: lines[0] }
  return { title: lines[lines.length - 1], detail: lines[lines.length - 2] }
}

function nextFollowupMeta(lead: Lead): {
  text: string
  overdue: boolean
  today: boolean
  when: FollowWhen | null
} {
  const when = followWhen(lead.next_followup_at)
  const due = parseFollowup(lead.next_followup_at)
  if (!due || !when) return { text: '—', overdue: false, today: false, when: null }

  const base = formatDueLabel(lead.next_followup_at)
  if (when === 'o') return { text: `${base} · Overdue`, overdue: true, today: false, when }
  if (when === 't') {
    const hasClock = due.getHours() !== 0 || due.getMinutes() !== 0
    const time = due.toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true })
    return { text: hasClock ? `Today · ${time}` : 'Today', overdue: false, today: true, when }
  }
  return { text: base, overdue: false, today: false, when }
}

const DUE_FILTERS: { id: DueFilter; label: string }[] = [
  { id: 'ALL', label: 'All' },
  { id: 'o', label: 'Overdue' },
  { id: 't', label: 'Today' },
  { id: 'u', label: 'Upcoming' },
]

const FOLLOWUPS_GRID_MD = 'minmax(0,1.5fr) 130px 96px minmax(0,1.35fr) minmax(140px,180px)'
const FOLLOWUPS_GRID_XS = '1fr'

function ToneChip({ label, bg, color }: { label: string; bg?: string; color?: string }) {
  return <TonePill label={label} bg={bg} color={color} />
}

export function FollowUpsPage() {
  const theme = useTheme()
  const phone = useMediaQuery(theme.breakpoints.down('md'))
  const { user } = useAuth()
  const canUpdate = Boolean(user?.permissions.includes('leads.update'))
  const canDelete = Boolean(user?.permissions.includes('leads.delete'))

  const [items, setItems] = useState<Lead[]>([])
  const [projects, setProjects] = useState<LeadProjectOption[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [counts, setCounts] = useState({ overdue: 0, today: 0, upcoming: 0, all: 0 })
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [projectId, setProjectId] = useState('')
  const loadSeq = useRef(0)
  const [search, setSearch] = useState('')
  const searchTerm = useDebounced(search.trim())
  const [dueFilter, setDueFilter] = useState<DueFilter>('ALL')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const { plan, canEdit: canEditPlan, save: savePlan } = useFollowupPlan()
  const [planOpen, setPlanOpen] = useState(false)
  const { lead: openedLead, open: openLead, close: closeLead, refresh: refreshOpenLead } = useOpenLead()

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 1800)
    return () => window.clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    void (async () => {
      try {
        const result = await api.get<{ items: LeadProjectOption[] }>('/api/v1/projects')
        setProjects(result.data.items)
        setProjectId((current) => current || result.data.items[0]?.id || '')
      } catch {
        setProjects([])
      }
    })()
  }, [])

  const load = useCallback(async () => {
    const seq = ++loadSeq.current
    setError('')
    const range = new URLSearchParams()
    if (projectId) range.set('project_id', projectId)
    if (dateFrom) range.set('followup_from', dateFrom)
    if (dateTo) range.set('followup_to', dateTo)
    const params = new URLSearchParams(range)
    params.set('limit', String(PER_PAGE))
    params.set('offset', String((page - 1) * PER_PAGE))
    params.set('sort', 'followup')
    params.set('exclude_lost', 'true')
    params.set('has_followup', 'true')
    if (dueFilter !== 'ALL') params.set('due', DUE_PARAM[dueFilter])
    if (searchTerm) params.set('search', searchTerm)
    try {
      const [list, due] = await Promise.all([
        api.get<LeadList>(`/api/v1/leads?${params}`),
        api.get<{ late: number; today: number; upcoming: number }>(`/api/v1/leads/due-counts?${range}`),
      ])
      if (seq !== loadSeq.current) return
      const { late, today, upcoming } = due.data
      setCounts({ overdue: late, today, upcoming, all: late + today + upcoming })
      setTotal(list.data.total)
      const lastPage = Math.max(1, Math.ceil(list.data.total / PER_PAGE))
      if (page > lastPage) {
        setPage(lastPage)
        return
      }
      setItems(list.data.items)
    } catch (requestError) {
      if (seq !== loadSeq.current) return
      setError(requestError instanceof ApiError ? requestError.message : 'Could not load follow-ups.')
    } finally {
      if (seq === loadSeq.current) setReady(true)
    }
  }, [dateFrom, dateTo, dueFilter, page, projectId, searchTerm])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    setPage(1)
  }, [dateFrom, dateTo, dueFilter, projectId, searchTerm])

  const onDrawerChanged = useCallback(
    async (message: string) => {
      setNotice(message)
      await Promise.all([load(), refreshOpenLead()])
      refreshReminderBadge()
    },
    [load, refreshOpenLead],
  )

  if (!ready) return <LoadingScreen />

  return (
    <Stack spacing={2}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <PageTitle title="Follow-ups" count={counts.all} subtitle="Every lead with a next step, and the last thing said." />
        {canEditPlan ? (
          <Tooltip title="Follow-up plan">
            <IconButton size="small" aria-label="Follow-up plan" onClick={() => setPlanOpen(true)} sx={toolbarIconSx}>
              <EditCalendarOutlinedIcon sx={{ fontSize: 17 }} />
            </IconButton>
          </Tooltip>
        ) : null}
      </Stack>

      {error ? <ErrorAlert message={error} /> : null}
      {notice ? <Alert severity="success">{notice}</Alert> : null}

      <ViewTabs
        label="Follow-up due"
        value={dueFilter}
        onChange={setDueFilter}
        options={DUE_FILTERS.map((item) => ({
          value: item.id,
          label: item.label,
          tone: item.id === 'o' ? ('attention' as const) : undefined,
          count:
            item.id === 'ALL' ? counts.all : item.id === 'o' ? counts.overdue : item.id === 't' ? counts.today : counts.upcoming,
        }))}
      />

      <Box sx={{ ...glassSx, borderRadius: '16px', overflow: 'hidden' }}>
        <Stack
          direction="row"
          useFlexGap
          spacing={0.75}
          sx={{ alignItems: 'center', flexWrap: 'wrap', px: 1.25, py: 1, borderBottom: '1px solid', borderColor: 'divider' }}
        >
          <FilterChip
            label="Project"
            icon={FolderOutlinedIcon}
            value={projectId}
            clearable={false}
            options={projects.length ? projects.map((project) => ({ value: project.id, label: project.name })) : [{ value: '', label: 'No projects' }]}
            onChange={setProjectId}
          />
          <Stack
            direction="row"
            spacing={0.75}
            sx={{ ...searchBoxSx }}
          >
            <SearchRoundedIcon sx={{ fontSize: 16, color: 'text.secondary' }} />
            <InputBase
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search name, mobile, remark…"
              disabled={!projectId}
              inputProps={{ 'aria-label': 'Search follow-ups' }}
              sx={{ flex: 1, fontSize: 12.5 }}
            />
          </Stack>
          <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
            <InputBase
              type="date"
              value={dateFrom}
              disabled={!projectId}
              inputProps={{ max: dateTo || undefined, 'aria-label': 'From date' }}
              onChange={(event) => setDateFrom(event.target.value)}
              sx={dateChipSx(Boolean(dateFrom))}
            />
            <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>to</Typography>
            <InputBase
              type="date"
              value={dateTo}
              disabled={!projectId}
              inputProps={{ min: dateFrom || undefined, 'aria-label': 'To date' }}
              onChange={(event) => setDateTo(event.target.value)}
              sx={dateChipSx(Boolean(dateTo))}
            />
          </Stack>
          {dateFrom || dateTo || search ? (
            <ButtonBase
              onClick={() => {
                setDateFrom('')
                setDateTo('')
                setSearch('')
              }}
              sx={{ fontFamily: 'inherit', fontSize: 12.5, color: 'text.secondary', px: 1, height: 34, borderRadius: '10px', '&:hover': { color: 'text.primary', bgcolor: 'var(--c-raise)' } }}
            >
              Clear
            </ButtonBase>
          ) : null}
        </Stack>
        {items.length === 0 ? (
          <Typography color="text.secondary" sx={{ p: 3 }}>
            {searchTerm || dueFilter !== 'ALL' || dateFrom || dateTo
              ? 'No follow-ups match these filters.'
              : 'When a lead has a next follow-up date, it appears here for the salesperson.'}
          </Typography>
        ) : (
          <Box sx={{ overflowX: { xs: 'visible', md: 'auto' } }}>
            <Box sx={{ minWidth: { md: 720 } }}>
              <Box
                sx={{
                  display: { xs: 'none', md: 'grid' },
                  gridTemplateColumns: FOLLOWUPS_GRID_MD,
                  columnGap: 1.25,
                  alignItems: 'center',
                  px: 2,
                  py: 0.9,
                  bgcolor: 'var(--c-raise)',
                  borderBottom: '1px solid var(--c-line)',
                }}
              >
                <Typography sx={columnHeaderSx}>Lead</Typography>
                <Typography sx={columnHeaderSx}>Phone</Typography>
                <Typography sx={columnHeaderSx}>Priority</Typography>
                <Typography sx={columnHeaderSx}>Last Remark</Typography>
                <Typography sx={columnHeaderSx}>Follow-up</Typography>
              </Box>

              {items.map((lead) => {
                const priorityKey: LeadPriority = lead.priority in PRIORITY_TONE ? lead.priority : 'medium'
                const remark = lastRemark(lead)
                const next = nextFollowupMeta(lead)

                return (
                  <Box
                    key={lead.id}
                    onClick={() => openLead(lead)}
                    sx={{
                      display: 'grid',
                      gridTemplateColumns: {
                        xs: FOLLOWUPS_GRID_XS,
                        md: FOLLOWUPS_GRID_MD,
                      },
                      columnGap: 1.25,
                      rowGap: 0.75,
                      alignItems: 'center',
                      px: 2,
                      py: 0.9,
                      borderBottom: '1px solid var(--c-line)',
                      cursor: 'pointer',
                      '&:hover': { bgcolor: 'var(--c-hover)' },
                    }}
                  >
                    <Stack direction="row" spacing={1.25} sx={{ minWidth: 0, alignItems: 'center' }}>
                    <NameAvatar name={lead.full_name} size={26} />
                    <Box sx={{ minWidth: 0 }}>
                      <Typography fontWeight={500} noWrap sx={{ fontSize: '0.8125rem' }}>
                        {lead.full_name}
                      </Typography>
                      <Typography variant="caption" color="text.secondary" noWrap display="block">
                        <MonoId>{lead.lead_number}</MonoId>
                        {lead.project_name ? ` · ${lead.project_name}` : ''}
                      </Typography>
                      {phone ? (
                        <Typography variant="caption" color="text.secondary" noWrap display="block">
                          {remark.title}
                        </Typography>
                      ) : null}
                    </Box>
                    </Stack>

                    <Typography
                      variant="body2"
                      noWrap
                      sx={{ gridColumn: { xs: '1', md: 'auto' }, fontFamily: mono, fontSize: 12.5 }}
                    >
                      {lead.mobile || '—'}
                    </Typography>

                    <Box sx={{ gridColumn: { xs: '1', md: 'auto' } }}>
                      <ToneChip label={PRIORITY_LABEL[priorityKey]} {...PRIORITY_TONE[priorityKey]} />
                    </Box>

                    <Box sx={{ minWidth: 0, gridColumn: { xs: '1', md: 'auto' } }}>
                      <Typography variant="body2" noWrap title={remark.title} sx={{ fontWeight: 500 }}>
                        {remark.title}
                      </Typography>
                      {remark.detail ? (
                        <Typography variant="caption" color="text.secondary" noWrap display="block" title={remark.detail}>
                          {remark.detail}
                        </Typography>
                      ) : null}
                    </Box>

                    <Stack
                      direction="row"
                      spacing={0.5}
                      sx={{
                        alignItems: 'center',
                        gridColumn: { xs: '1', md: 'auto' },
                        color: next.overdue ? 'var(--c-late)' : 'text.secondary',
                        fontWeight: 500,
                        fontSize: 12.5,
                        whiteSpace: 'nowrap',
                        minWidth: 0,
                      }}
                    >
                      <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }} title={next.text}>
                        {next.text}
                      </Box>
                    </Stack>
                  </Box>
                )
              })}
            </Box>
          </Box>
        )}

        <Pager page={page} perPage={PER_PAGE} total={total} noun="follow-ups" compact={phone} onChange={setPage} />
      </Box>

      <ReminderLeadDrawer
        lead={openedLead}
        canUpdate={canUpdate}
        canDelete={canDelete}
        plan={plan}
        onClose={closeLead}
        onChanged={onDrawerChanged}
      />

      <FollowupPlanSettingsDialog
        open={planOpen}
        plan={plan}
        onClose={() => setPlanOpen(false)}
        onSave={savePlan}
      />
    </Stack>
  )
}
