import CloseOutlinedIcon from '@mui/icons-material/CloseOutlined'
import MoreVertIcon from '@mui/icons-material/MoreVert'
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  InputBase,
  Menu,
  MenuItem,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material'
import { FormEvent, useCallback, useEffect, useRef, useState } from 'react'

import { DeleteIconButton } from '../../components/common/DeleteIconButton'

import { ErrorAlert } from '../../components/common/ErrorAlert'
import { LoadingScreen } from '../../components/common/LoadingScreen'
import { OrderAmountDialog } from '../../leads/components/OrderAmountDialog'
import { refreshReminderBadge } from '../../reminders/reminder-badge'
import { formatDueLabel, followWhen } from '../../leads/lead-dates'
import {
  LEAD_PRIORITIES,
  LEAD_SOURCES,
  Lead,
  LeadList,
  LeadPriority,
  LeadProjectOption,
  PRIORITY_LABEL,
  PRIORITY_TONE,
} from '../../leads/types'
import { ApiError } from '../../services/api/errors'
import { api } from '../../services/api/client'
import { useAuth } from '../../store/auth-context'
import { PipelineStage, PipelineStageList, STAGE_COLOR_PRESETS } from '../types'
import { FilterChip, MonoId, NameAvatar, PageTitle, TonePill } from '../../components/common/ui'
import { toolbarIconSx, searchBoxSx } from '../../components/common/toolbarStyles'
import FolderOutlinedIcon from '@mui/icons-material/FolderOutlined'
import ScheduleRoundedIcon from '@mui/icons-material/ScheduleRounded'
import SearchRoundedIcon from '@mui/icons-material/SearchRounded'
import ViewWeekOutlinedIcon from '@mui/icons-material/ViewWeekOutlined'

function dayAge(createdAt: string) {
  const created = new Date(createdAt)
  if (Number.isNaN(created.getTime())) return null
  const days = Math.max(0, Math.floor((Date.now() - created.getTime()) / 86400000))
  return `Day ${Math.max(1, days + 1)}`
}

/** Cards loaded per column at first, and with every "Show more". */
const COLUMN_STEP = 50

type BoardFilters = { search: string; source: string; priority: string }
type BoardColumn = { items: Lead[]; total: number }

type StageForm = {
  label: string
  color: string
  is_won: boolean
  is_lost: boolean
}

function blankStageForm(): StageForm {
  return { label: '', color: 'var(--c-faint)', is_won: false, is_lost: false }
}

export function PipelinePage() {
  const { user } = useAuth()
  const canManage = Boolean(user?.permissions.includes('pipeline.manage'))
  const canMove = Boolean(user?.permissions.includes('leads.update'))

  const [stages, setStages] = useState<PipelineStage[]>([])
  const [columns, setColumns] = useState<Record<string, BoardColumn>>({})
  const boardSeq = useRef(0)
  const [winning, setWinning] = useState<{ lead: Lead; status: string } | null>(null)
  const [moveError, setMoveError] = useState('')
  const [projects, setProjects] = useState<LeadProjectOption[]>([])
  const [booting, setBooting] = useState(true)
  const [boardLoading, setBoardLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [projectId, setProjectId] = useState('')
  const [source, setSource] = useState('')
  const [priority, setPriority] = useState('')
  const [menuAnchor, setMenuAnchor] = useState<null | HTMLElement>(null)
  const [menuLead, setMenuLead] = useState<Lead | null>(null)
  const [dragging, setDragging] = useState<Lead | null>(null)
  const [manageOpen, setManageOpen] = useState(false)
  const [stageForm, setStageForm] = useState<StageForm>(blankStageForm())
  const [editStage, setEditStage] = useState<PipelineStage | null>(null)
  const [deleteStage, setDeleteStage] = useState<PipelineStage | null>(null)
  const [moveToKey, setMoveToKey] = useState('')
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 2200)
    return () => window.clearTimeout(timer)
  }, [notice])

  function closeManageDialog() {
    if (saving) return
    setManageOpen(false)
    setEditStage(null)
    setStageForm(blankStageForm())
  }

  function closeDeleteStageDialog() {
    if (saving) return
    setDeleteStage(null)
  }

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 300)
    return () => window.clearTimeout(timer)
  }, [search])

  const loadStages = useCallback(async (selectedProjectId: string) => {
    if (!selectedProjectId) {
      setStages([])
      return []
    }
    const result = await api.get<PipelineStageList>(
      `/api/v1/pipeline-stages?project_id=${encodeURIComponent(selectedProjectId)}`,
    )
    setStages(result.data.items)
    return result.data.items
  }, [])

  const loadColumn = useCallback(async (selectedProjectId: string, key: string, filters: BoardFilters, count: number) => {
    const params = new URLSearchParams({ project_id: selectedProjectId, status: key, limit: String(Math.min(500, count)) })
    if (filters.search) params.set('search', filters.search)
    if (filters.source) params.set('source', filters.source)
    if (filters.priority) params.set('priority', filters.priority)
    const result = await api.get<LeadList>(`/api/v1/leads?${params}`)
    return { items: result.data.items, total: result.data.total }
  }, [])

  const loadBoard = useCallback(
    async (selectedProjectId: string, filters: BoardFilters) => {
      const seq = ++boardSeq.current
      const stageResult = await api.get<PipelineStageList>(
        `/api/v1/pipeline-stages?project_id=${encodeURIComponent(selectedProjectId)}`,
      )
      const items = stageResult.data.items
      const lists = await Promise.all(items.map((stage) => loadColumn(selectedProjectId, stage.key, filters, COLUMN_STEP)))
      if (seq !== boardSeq.current) return
      setStages(items)
      setColumns(Object.fromEntries(items.map((stage, index) => [stage.key, lists[index]])))
    },
    [loadColumn],
  )

  useEffect(() => {
    let cancelled = false
    async function boot() {
      setBooting(true)
      setError(null)
      try {
        const result = await api.get<{ items: LeadProjectOption[] }>('/api/v1/projects')
        if (cancelled) return
        setProjects(result.data.items)
        setProjectId((current) => current || result.data.items[0]?.id || '')
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : 'Could not load projects.')
        }
      } finally {
        if (!cancelled) setBooting(false)
      }
    }
    void boot()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!projectId) {
      setStages([])
      setColumns({})
      return
    }
    let cancelled = false
    async function refresh() {
      setError(null)
      setBoardLoading(true)
      try {
        await loadBoard(projectId, {
          search: debouncedSearch,
          source,
          priority,
        })
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : 'Could not load the pipeline.')
        }
      } finally {
        if (!cancelled) setBoardLoading(false)
      }
    }
    void refresh()
    return () => {
      cancelled = true
    }
  }, [projectId, debouncedSearch, source, priority, loadBoard])

  const selectedProject = projects.find((project) => project.id === projectId)

  const filters = { search: debouncedSearch, source, priority }

  async function showMore(key: string) {
    const loaded = columns[key]?.items.length ?? 0
    const seq = boardSeq.current
    try {
      const column = await loadColumn(projectId, key, filters, loaded + COLUMN_STEP)
      if (seq === boardSeq.current) setColumns((current) => ({ ...current, [key]: column }))
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load more leads.')
    }
  }

  function askMove(lead: Lead, status: string) {
    setMenuAnchor(null)
    setMenuLead(null)
    if (!canMove || lead.status === status) return
    if (stages.find((stage) => stage.key === status)?.is_won) {
      setMoveError('')
      setWinning({ lead, status })
      return
    }
    void moveLead(lead, { status })
  }

  async function moveLead(lead: Lead, body: { status: string; order_amount?: string | null }) {
    setError(null)
    setMoveError('')
    setSaving(true)
    try {
      await api.patch<Lead>(`/api/v1/leads/${lead.id}`, body)
      setWinning(null)
      refreshReminderBadge()
      const seq = boardSeq.current
      const keys = [lead.status as string, body.status]
      const lists = await Promise.all(
        keys.map((key) => loadColumn(projectId, key, filters, Math.max(COLUMN_STEP, columns[key]?.items.length ?? 0))),
      )
      if (seq === boardSeq.current) {
        setColumns((current) => ({ ...current, [keys[0]]: lists[0], [keys[1]]: lists[1] }))
      }
      await loadStages(projectId)
    } catch (err) {
      const message = err instanceof ApiError ? err.message : 'Could not move the lead.'
      if (body.order_amount !== undefined) setMoveError(message)
      else setError(message)
    } finally {
      setSaving(false)
    }
  }

  async function reloadBoard() {
    if (!projectId) return
    await loadBoard(projectId, filters)
  }

  async function saveStage(event: FormEvent) {
    event.preventDefault()
    if (!projectId) return
    setSaving(true)
    setError(null)
    try {
      if (editStage) {
        const body = editStage.is_locked
          ? { color: stageForm.color }
          : {
              label: stageForm.label,
              color: stageForm.color,
              is_won: stageForm.is_won,
              is_lost: stageForm.is_lost,
            }
        await api.patch(`/api/v1/pipeline-stages/${editStage.id}`, body)
      } else {
        await api.post('/api/v1/pipeline-stages', {
          project_id: projectId,
          label: stageForm.label,
          color: stageForm.color,
          is_won: stageForm.is_won,
          is_lost: stageForm.is_lost,
        })
      }
      setEditStage(null)
      setStageForm(blankStageForm())
      await loadStages(projectId)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the stage.')
    } finally {
      setSaving(false)
    }
  }

  async function confirmDelete() {
    if (!deleteStage || deleteStage.is_locked) return
    const stageName = deleteStage.label
    setSaving(true)
    setError(null)
    setNotice('')
    try {
      const q = moveToKey ? `?move_to_stage_key=${encodeURIComponent(moveToKey)}` : ''
      await api.delete(`/api/v1/pipeline-stages/${deleteStage.id}${q}`)
      setDeleteStage(null)
      setMoveToKey('')
      setNotice(`Stage "${stageName}" removed successfully.`)
      await reloadBoard()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not delete the stage.')
    } finally {
      setSaving(false)
    }
  }

  async function moveStage(stageId: string, direction: -1 | 1) {
    const index = stages.findIndex((stage) => stage.id === stageId)
    const swap = index + direction
    if (index < 0 || swap < 0 || swap >= stages.length) return
    if (stages[index]?.is_locked || stages[swap]?.is_locked) return
    if (index === 0 || swap === 0) return
    const next = [...stages]
    ;[next[index], next[swap]] = [next[swap], next[index]]
    setSaving(true)
    try {
      await api.post('/api/v1/pipeline-stages/reorder', {
        project_id: projectId,
        stage_ids: next.map((stage) => stage.id),
      })
      setStages(next.map((stage, order) => ({ ...stage, sort_order: order + 1 })))
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not reorder stages.')
      await loadStages(projectId)
    } finally {
      setSaving(false)
    }
  }

  if (booting && projects.length === 0) return <LoadingScreen />

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, minHeight: 0, height: '100%' }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <PageTitle title="Pipeline" subtitle="Every lead on a board, stage by stage. Drag a card to move it." />
        </Box>
        {canManage ? (
          <Tooltip title="Manage stages">
            <span>
              <IconButton size="small" aria-label="Manage stages" disabled={!projectId} onClick={() => setManageOpen(true)} sx={toolbarIconSx}>
                <ViewWeekOutlinedIcon sx={{ fontSize: 17 }} />
              </IconButton>
            </span>
          </Tooltip>
        ) : null}
      </Stack>

      {notice ? <Alert severity="success">{notice}</Alert> : null}
      {error ? <ErrorAlert message={error} /> : null}

      <Stack direction="row" useFlexGap spacing={0.75} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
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
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, mobile, location…"
            disabled={!projectId}
            inputProps={{ 'aria-label': 'Search pipeline' }}
            sx={{ flex: 1, fontSize: 12.5 }}
          />
        </Stack>
        <FilterChip
          label="Source"
          value={source}
          options={LEAD_SOURCES.map((item) => ({ value: item, label: item }))}
          onChange={setSource}
        />
        <FilterChip
          label="Priority"
          value={priority}
          options={LEAD_PRIORITIES.map((item) => ({ value: item, label: PRIORITY_LABEL[item] }))}
          onChange={setPriority}
        />
      </Stack>

      {!projectId ? (
        <Box sx={{ p: 4, border: '1px solid', borderColor: 'divider', borderRadius: 2, bgcolor: 'var(--c-raise)' }}>
          <Typography fontWeight={600}>Choose a project</Typography>
          <Typography color="text.secondary">
            Each project has its own pipeline columns. New is always the first column.
          </Typography>
        </Box>
      ) : (
        <Box
          sx={{
            display: 'flex',
            gap: 1.5,
            overflowX: 'auto',
            pb: 1,
            flex: 1,
            alignItems: 'stretch',
            minHeight: 420,
            opacity: boardLoading ? 0.65 : 1,
            transition: 'opacity 0.15s ease',
          }}
        >
          {stages.map((stage) => {
            const column = columns[stage.key]?.items ?? []
            const total = columns[stage.key]?.total ?? 0
            return (
              <Box
                key={stage.id}
                onDragOver={(e) => {
                  if (!canMove) return
                  e.preventDefault()
                }}
                onDrop={(e) => {
                  e.preventDefault()
                  if (dragging) askMove(dragging, stage.key)
                  setDragging(null)
                }}
                sx={{
                  minWidth: 260,
                  maxWidth: 300,
                  flex: '0 0 280px',
                  bgcolor: 'var(--c-hover)',
                  borderRadius: '16px',
                  border: '1px solid var(--c-line)',
                  borderTop: `4px solid ${stage.color}`,
                  display: 'flex',
                  flexDirection: 'column',
                  maxHeight: '100%',
                }}
              >
                <Stack direction="row" alignItems="center" spacing={1} sx={{ px: 1.5, py: 1.25 }}>
                  <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: stage.color }} />
                  <Typography sx={{ fontWeight: 600, fontSize: 13 }}>{stage.label}</Typography>
                  <Box component="span" sx={{ fontSize: 11.5, color: 'text.secondary', bgcolor: 'var(--c-raise)', px: 0.75, borderRadius: '6px' }}>
                    {total}
                  </Box>
                </Stack>
                <Stack spacing={1} sx={{ px: 1, pb: 1, overflowY: 'auto', flex: 1 }}>
                  {column.map((lead) => {
                    const when = followWhen(lead.next_followup_at)
                    const pTone = PRIORITY_TONE[lead.priority as LeadPriority] ?? PRIORITY_TONE.medium
                    return (
                      <Box
                        key={lead.id}
                        draggable={canMove}
                        onDragStart={(e) => {
                          setDragging(lead)
                          e.dataTransfer.setData('text/lead-id', lead.id)
                          e.dataTransfer.effectAllowed = 'move'
                        }}
                        onDragEnd={() => setDragging(null)}
                        sx={{
                          p: 1.25,
                          borderRadius: '12px',
                          border: '1px solid var(--c-line)',
                          bgcolor: 'var(--c-paper)',
                          boxShadow: '0 8px 20px -12px color-mix(in srgb, #2a1730 16%, transparent)',
                          cursor: canMove ? 'grab' : 'default',
                          opacity: dragging?.id === lead.id ? 0.5 : 1,
                          transition: 'border-color .15s, transform .15s, box-shadow .15s',
                          '&:hover': { borderColor: `${stage.color}88`, transform: 'translateY(-1px)', boxShadow: `0 12px 28px -12px ${stage.color}66` },
                        }}
                      >
                        <Stack direction="row" justifyContent="space-between" alignItems="flex-start">
                          <Box sx={{ minWidth: 0 }}>
                            <Stack direction="row" spacing={1} sx={{ alignItems: 'center', minWidth: 0 }}>
                              <NameAvatar name={lead.full_name} size={22} />
                              <Typography noWrap sx={{ fontWeight: 600, fontSize: 13 }}>
                                {lead.full_name}
                              </Typography>
                            </Stack>
                            <Typography noWrap sx={{ mt: 0.5, fontSize: 12, color: 'text.secondary' }}>
                              <MonoId>{lead.lead_number}</MonoId>
                              {lead.requirement ? ` · ${lead.requirement}` : ''}
                            </Typography>
                          </Box>
                          {canMove ? (
                            <IconButton
                              size="small"
                              aria-label="Move lead"
                              onClick={(e) => {
                                setMenuAnchor(e.currentTarget)
                                setMenuLead(lead)
                              }}
                            >
                              <MoreVertIcon fontSize="small" />
                            </IconButton>
                          ) : null}
                        </Stack>
                        <Stack direction="row" spacing={0.75} sx={{ mt: 1, alignItems: 'center' }} useFlexGap flexWrap="wrap">
                          <TonePill label={PRIORITY_LABEL[lead.priority as LeadPriority] ?? lead.priority} bg={pTone.bg} color={pTone.color} />
                          {lead.next_followup_at ? (
                            <Stack
                              direction="row"
                              spacing={0.4}
                              sx={{ alignItems: 'center', fontSize: 11.5, color: when === 'o' ? 'var(--c-late)' : when === 't' ? 'var(--c-warm)' : 'text.secondary' }}
                            >
                              <ScheduleRoundedIcon sx={{ fontSize: 13 }} />
                              <span>{formatDueLabel(lead.next_followup_at)}</span>
                            </Stack>
                          ) : null}
                          <Box sx={{ flex: 1 }} />
                          {dayAge(lead.created_at) ? (
                            <Typography sx={{ fontSize: 11, color: 'var(--c-faint)' }}>{dayAge(lead.created_at)}</Typography>
                          ) : null}
                        </Stack>
                      </Box>
                    )
                  })}
                  {column.length < total ? (
                    <Button size="small" onClick={() => void showMore(stage.key)}>
                      Show more ({total - column.length} left)
                    </Button>
                  ) : null}
                </Stack>
              </Box>
            )
          })}
        </Box>
      )}

      <Menu anchorEl={menuAnchor} open={Boolean(menuAnchor)} onClose={() => setMenuAnchor(null)}>
        {stages.map((stage) => (
          <MenuItem
            key={stage.id}
            disabled={menuLead?.status === stage.key}
            onClick={() => menuLead && askMove(menuLead, stage.key)}
          >
            Move to {stage.label}
          </MenuItem>
        ))}
      </Menu>

      <OrderAmountDialog
        open={Boolean(winning)}
        leadName={winning?.lead.full_name ?? ''}
        expected={winning?.lead.order_amount ?? winning?.lead.expected_value}
        busy={saving}
        error={moveError}
        onClose={() => setWinning(null)}
        onSave={(amount) => winning && void moveLead(winning.lead, { status: winning.status, order_amount: amount })}
      />

      <Dialog open={manageOpen} onClose={closeManageDialog} fullWidth maxWidth="sm">
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1, pr: 1 }}>
          <Box component="span" sx={{ flex: 1 }}>
            Manage stages · {selectedProject?.name ?? 'Project'}
          </Box>
          <IconButton
            type="button"
            aria-label="Close"
            color="error"
            onClick={(event) => {
              event.preventDefault()
              closeManageDialog()
            }}
            edge="end"
            size="small"
            disabled={saving}
          >
            <CloseOutlinedIcon fontSize="small" />
          </IconButton>
        </DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            New is fixed for every project. Add or change the other columns for this project only.
          </Typography>
          <Stack spacing={1.25} sx={{ mb: 2 }}>
            {stages.map((stage, index) => (
              <Stack
                key={stage.id}
                direction="row"
                spacing={1}
                alignItems="center"
                sx={{ p: 1, border: '1px solid', borderColor: 'divider', borderRadius: 1 }}
              >
                <Box sx={{ width: 14, height: 14, borderRadius: 0.5, bgcolor: stage.color, flexShrink: 0 }} />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography fontWeight={700} noWrap>
                    {stage.label}
                    {stage.is_locked ? ' (fixed)' : ''}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {`${stage.lead_count} ${stage.lead_count === 1 ? 'lead' : 'leads'}`}
                    {stage.is_entry ? ' · new leads start here' : ''}
                    {stage.is_won ? ' · counts as won' : ''}
                    {stage.is_lost ? ' · counts as lost' : ''}
                  </Typography>
                </Box>
                <Button
                  size="small"
                  disabled={stage.is_locked || index <= 1 || saving}
                  onClick={() => void moveStage(stage.id, -1)}
                >
                  Up
                </Button>
                <Button
                  size="small"
                  disabled={stage.is_locked || index === stages.length - 1 || saving}
                  onClick={() => void moveStage(stage.id, 1)}
                >
                  Down
                </Button>
                <Button
                  size="small"
                  onClick={() => {
                    setEditStage(stage)
                    setStageForm({
                      label: stage.label,
                      color: stage.color,
                      is_won: stage.is_won,
                      is_lost: stage.is_lost,
                    })
                  }}
                >
                  {stage.is_locked ? 'Color' : 'Edit'}
                </Button>
                <DeleteIconButton
                  onClick={() => {
                    setDeleteStage(stage)
                    setMoveToKey(stages.find((item) => item.id !== stage.id)?.key ?? '')
                  }}
                  disabled={stage.is_locked}
                  tooltip={stage.is_locked ? 'Cannot remove locked stage' : 'Remove stage'}
                />
              </Stack>
            ))}
          </Stack>

          <Box component="form" onSubmit={(e) => void saveStage(e)}>
            <Typography fontWeight={700} sx={{ mb: 1 }}>
              {editStage
                ? editStage.is_locked
                  ? `Recolor ${editStage.label}`
                  : `Edit ${editStage.label}`
                : 'Add stage'}
            </Typography>
            <Stack spacing={1.5}>
              {!editStage?.is_locked ? (
                <TextField
                  required
                  label="Label"
                  value={stageForm.label}
                  onChange={(e) => setStageForm((prev) => ({ ...prev, label: e.target.value }))}
                  fullWidth
                  disabled={Boolean(editStage?.is_locked)}
                />
              ) : null}
              <TextField
                select
                label="Color"
                value={stageForm.color}
                onChange={(e) => setStageForm((prev) => ({ ...prev, color: e.target.value }))}
                fullWidth
              >
                {STAGE_COLOR_PRESETS.map((color) => (
                  <MenuItem key={color} value={color}>
                    <Stack direction="row" spacing={1} alignItems="center">
                      <Box sx={{ width: 16, height: 16, bgcolor: color, borderRadius: 0.5 }} />
                      <span>{color}</span>
                    </Stack>
                  </MenuItem>
                ))}
              </TextField>
              {!editStage?.is_locked ? (
                <TextField
                  select
                  label="A lead in this stage is"
                  value={stageForm.is_won ? 'won' : stageForm.is_lost ? 'lost' : 'open'}
                  onChange={(e) =>
                    setStageForm((prev) => ({
                      ...prev,
                      is_won: e.target.value === 'won',
                      is_lost: e.target.value === 'lost',
                    }))
                  }
                  helperText="Won and lost stages close the lead and count in Dashboard and Reports."
                  fullWidth
                >
                  <MenuItem value="open">Still open</MenuItem>
                  <MenuItem value="won">Won</MenuItem>
                  <MenuItem value="lost">Lost</MenuItem>
                </TextField>
              ) : null}
              <Stack direction="row" spacing={1}>
                <Button type="submit" variant="contained" disabled={saving || (!editStage && !stageForm.label.trim())}>
                  {editStage ? 'Save' : 'Add stage'}
                </Button>
                {editStage ? (
                  <Button
                    type="button"
                    onClick={(event) => {
                      event.preventDefault()
                      setEditStage(null)
                      setStageForm(blankStageForm())
                    }}
                  >
                    Cancel
                  </Button>
                ) : null}
              </Stack>
            </Stack>
          </Box>
        </DialogContent>
        <DialogActions>
          <Button
            type="button"
            onClick={(event) => {
              event.preventDefault()
              closeManageDialog()
            }}
            disabled={saving}
          >
            Close
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={Boolean(deleteStage)} onClose={closeDeleteStageDialog} fullWidth maxWidth="xs">
        <DialogTitle>Remove {deleteStage?.label}?</DialogTitle>
        <DialogContent>
          {(deleteStage?.lead_count ?? 0) > 0 ? (
            <Stack spacing={1.5} sx={{ mt: 1 }}>
              <Typography>
                {deleteStage?.lead_count} lead(s) are in this stage. Move them to another stage first.
              </Typography>
              <TextField
                select
                label="Move leads to"
                value={moveToKey}
                onChange={(e) => setMoveToKey(e.target.value)}
                fullWidth
              >
                {stages
                  .filter((stage) => stage.id !== deleteStage?.id)
                  .map((stage) => (
                    <MenuItem key={stage.id} value={stage.key}>
                      {stage.label}
                    </MenuItem>
                  ))}
              </TextField>
            </Stack>
          ) : (
            <Typography sx={{ mt: 1 }}>This stage has no leads. It can be removed safely.</Typography>
          )}
        </DialogContent>
        <DialogActions>
          <Button
            type="button"
            onClick={(event) => {
              event.preventDefault()
              closeDeleteStageDialog()
            }}
            disabled={saving}
          >
            Cancel
          </Button>
          <Button
            type="button"
            color="error"
            variant="contained"
            disabled={saving || ((deleteStage?.lead_count ?? 0) > 0 && !moveToKey)}
            onClick={() => void confirmDelete()}
          >
            Remove
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}
