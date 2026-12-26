import BeachAccessOutlinedIcon from '@mui/icons-material/BeachAccessOutlined'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import {
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  IconButton,
  MenuItem,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
  useMediaQuery,
} from '@mui/material'
import { useTheme } from '@mui/material/styles'
import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react'

import { PasswordField } from '../../auth/components/PasswordField'
import { ConfirmDialog } from '../../components/common/ConfirmDialog'
import { DeleteIconButton } from '../../components/common/DeleteIconButton'
import { ErrorAlert } from '../../components/common/ErrorAlert'
import { LoadingScreen } from '../../components/common/LoadingScreen'
import { ApiError } from '../../services/api/errors'
import { api } from '../../services/api/client'
import { useAuth } from '../../store/auth-context'
import { PageTitle } from '../../components/common/ui'
import { LeaveDialog } from '../components/LeaveDialog'

interface TeamProject {
  id: string
  name: string
  code: string
  company_id: string
  company_name: string
}

interface TeamPerson {
  id: string
  full_name: string
  email: string
  mobile: string | null
  role: string
  company_id: string | null
  company_name: string | null
  role_id: string | null
  works_leads: boolean
  away_until: string | null
}

interface TeamRoleOption {
  id: string
  name: string
  is_system: boolean
}

interface TeamBoard {
  mode: 'platform' | 'owner'
  companies: { id: string; name: string }[]
  projects: TeamProject[]
  people: TeamPerson[]
  assignments: { project_id: string; user_id: string }[]
  lead_counts: { project_id: string; user_id: string; count: number }[]
  viewer: TeamPerson
  late_call_hours: number | null
  roles: TeamRoleOption[]
}

/** Built-in names read as words; custom roles keep the name the owner gave them. */
function roleName(name: string) {
  if (name === 'SALESPERSON') return 'Salesperson'
  if (name === 'BUSINESS_OWNER') return 'Business Owner'
  return name.charAt(0) + name.slice(1).toLowerCase()
}

function dayName(iso: string) {
  return new Date(`${iso}T00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
}

const LATE_HOURS = [1, 2, 4, 8]

function assignmentKey(projectId: string, userId: string) {
  return `${projectId}:${userId}`
}

function mobileDigits(value: string) {
  return value.replace(/\D/g, '')
}

function mobileIsValid(value: string) {
  const digits = mobileDigits(value)
  return digits.length === 10 || digits.length === 12
}

export function TeamPage() {
  const theme = useTheme()
  const phone = useMediaQuery(theme.breakpoints.down('sm'))
  const { refreshUser } = useAuth()
  const [board, setBoard] = useState<TeamBoard | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)
  const [companyId, setCompanyId] = useState('')
  const [addOpen, setAddOpen] = useState(false)
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [mobile, setMobile] = useState('')
  const [roleId, setRoleId] = useState('')
  const [ownMobile, setOwnMobile] = useState('')
  const [editTarget, setEditTarget] = useState<TeamPerson | null>(null)
  const [editName, setEditName] = useState('')
  const [editMobile, setEditMobile] = useState('')
  const [editRoleId, setEditRoleId] = useState('')
  const [moveProjectId, setMoveProjectId] = useState('')
  const [fromUserId, setFromUserId] = useState('')
  const [toUserIds, setToUserIds] = useState<string[]>([])
  const [moveWhich, setMoveWhich] = useState<'all' | 'open'>('open')
  const [moveLimit, setMoveLimit] = useState('')
  const [moveAnswer, setMoveAnswer] = useState<{ ok: boolean; text: string } | null>(null)
  const [leaveTarget, setLeaveTarget] = useState<TeamPerson | null>(null)
  const [leaveError, setLeaveError] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<TeamPerson | null>(null)

  const load = useCallback(async (selectedCompany?: string) => {
    setError('')
    try {
      const query = selectedCompany ? `?company_id=${selectedCompany}` : ''
      const result = await api.get<TeamBoard>(`/api/v1/team${query}`)
      setBoard(result.data)
      setOwnMobile(result.data.viewer.mobile ?? '')
      if (result.data.mode === 'platform') {
        setCompanyId((current) => selectedCompany || current || result.data.companies[0]?.id || '')
      }
      const sales = result.data.mode === 'owner' ? result.data.people.filter((person) => person.works_leads) : []
      setMoveProjectId((current) => current || result.data.projects[0]?.id || '')
      setFromUserId((current) => current || sales[0]?.id || '')
      setToUserIds((current) => (current.length > 0 ? current : sales.slice(1, 2).map((person) => person.id)))
    } catch (requestError) {
      setError(requestError instanceof ApiError ? requestError.message : 'Something went wrong. Please try again.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const assigned = useMemo(() => {
    const set = new Set<string>()
    for (const item of board?.assignments ?? []) set.add(assignmentKey(item.project_id, item.user_id))
    return set
  }, [board])

  const leadCountMap = useMemo(() => {
    const map = new Map<string, number>()
    for (const item of board?.lead_counts ?? []) {
      map.set(assignmentKey(item.project_id, item.user_id), item.count)
    }
    return map
  }, [board])

  const matrixPeople = useMemo(() => board?.people ?? [], [board])
  // Only people whose role can own leads are assigned to projects or handed leads.
  const leadWorkers = useMemo(() => matrixPeople.filter((person) => person.works_leads), [matrixPeople])
  const roleOptions = board?.roles ?? []
  const defaultRoleId = roleOptions.find((role) => role.is_system)?.id ?? roleOptions[0]?.id ?? ''

  const countPeople = useMemo(() => {
    if (!board || board.mode !== 'owner') return []
    return [board.viewer, ...board.people]
  }, [board])

  async function toggleAssignment(person: TeamPerson, project: TeamProject, next: boolean) {
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const result = await api.patch<TeamBoard>('/api/v1/team/assignments', {
        project_id: project.id,
        user_id: person.id,
        assigned: next,
      })
      setBoard(result.data)
      setNotice(
        result.message?.trim()
          ? result.message
          : next
            ? `Assigned ${person.full_name} to ${project.name}.`
            : `Removed ${person.full_name} from ${project.name}.`,
      )
    } catch (requestError) {
      setError(requestError instanceof ApiError ? requestError.message : 'Could not update assignment.')
    } finally {
      setSaving(false)
    }
  }

  async function onAddSalesperson(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setNotice('')
    if (!mobileIsValid(mobile)) {
      setError('Mobile number must be 10 or 12 digits.')
      setSaving(false)
      return
    }
    try {
      const result = await api.post<TeamBoard>('/api/v1/team/salespeople', {
        full_name: fullName,
        email,
        password,
        mobile,
        ...(roleId ? { role_id: roleId } : {}),
      })
      setBoard(result.data)
      setOwnMobile(result.data.viewer.mobile ?? '')
      setAddOpen(false)
      setFullName('')
      setEmail('')
      setPassword('')
      setMobile('')
      setRoleId('')
      setNotice('Person added.')
    } catch (requestError) {
      setError(requestError instanceof ApiError ? requestError.message : 'Could not add this person.')
    } finally {
      setSaving(false)
    }
  }

  async function onSaveOwnMobile(event: FormEvent) {
    event.preventDefault()
    if (!mobileIsValid(ownMobile)) {
      setError('Mobile number must be 10 or 12 digits.')
      return
    }
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const result = await api.patch<TeamBoard>('/api/v1/team/mobile', { mobile: ownMobile })
      setBoard(result.data)
      setOwnMobile(result.data.viewer.mobile ?? '')
      await refreshUser()
      setNotice('Your mobile number was saved.')
    } catch (requestError) {
      setError(requestError instanceof ApiError ? requestError.message : 'Could not save your mobile number.')
    } finally {
      setSaving(false)
    }
  }

  function openEdit(person: TeamPerson) {
    setEditTarget(person)
    setEditName(person.full_name)
    setEditMobile(person.mobile ?? '')
    setEditRoleId(person.role_id ?? '')
    setError('')
  }

  async function onEditSalesperson(event: FormEvent) {
    event.preventDefault()
    if (!editTarget) return
    if (editName.trim().length < 2) {
      setError('Enter the name.')
      return
    }
    if (!mobileIsValid(editMobile)) {
      setError('Mobile number must be 10 or 12 digits.')
      return
    }
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const result = await api.patch<TeamBoard>(`/api/v1/team/salespeople/${editTarget.id}`, {
        full_name: editName.trim(),
        mobile: editMobile,
        ...(editRoleId && editRoleId !== editTarget.role_id ? { role_id: editRoleId } : {}),
      })
      setBoard(result.data)
      setOwnMobile(result.data.viewer.mobile ?? '')
      setEditTarget(null)
      setNotice('Person updated.')
    } catch (requestError) {
      setError(requestError instanceof ApiError ? requestError.message : 'Could not update this person.')
    } finally {
      setSaving(false)
    }
  }

  async function saveLeave(awayUntil: string | null) {
    if (!leaveTarget) return
    setSaving(true)
    setLeaveError('')
    setNotice('')
    try {
      const path = `/api/v1/team/salespeople/${leaveTarget.id}/leave`
      const result = await api.put<TeamBoard>(path, { away_until: awayUntil })
      setBoard(result.data)
      setLeaveTarget(null)
      setNotice(
        awayUntil
          ? `${leaveTarget.full_name} gets no new leads until ${dayName(awayUntil)} is over.`
          : `${leaveTarget.full_name} gets new leads again.`,
      )
    } catch (requestError) {
      setLeaveError(requestError instanceof ApiError ? requestError.message : 'Could not save the leave.')
    } finally {
      setSaving(false)
    }
  }

  async function saveLateHours(hours: number | null) {
    setSaving(true)
    setError('')
    setNotice('')
    try {
      setBoard((await api.put<TeamBoard>('/api/v1/team/late-calls', { hours })).data)
    } catch (requestError) {
      setError(requestError instanceof ApiError ? requestError.message : 'Could not save. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  async function confirmDeleteSalesperson() {
    if (!deleteTarget) return
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const result = await api.delete<TeamBoard>(`/api/v1/team/salespeople/${deleteTarget.id}`)
      setBoard(result.data)
      setNotice(result.message || 'Salesperson deleted.')
      setDeleteTarget(null)
    } catch (requestError) {
      setDeleteTarget(null)
      setError(requestError instanceof ApiError ? requestError.message : 'Could not delete this person.')
    } finally {
      setSaving(false)
    }
  }

  async function onMoveLeads(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setNotice('')
    setMoveAnswer(null)
    try {
      const result = await api.post<{ moved: number }>('/api/v1/team/move-leads', {
        project_id: moveProjectId,
        from_user_id: fromUserId,
        to_user_ids: toUserIds.filter((id) => id !== fromUserId),
        which: moveWhich,
        limit: moveLimit ? Number(moveLimit) : null,
      })
      setMoveAnswer({
        ok: result.data.moved > 0,
        text: result.data.moved > 0 ? `Moved ${result.data.moved} lead(s).` : 'There were no leads to move.',
      })
      await load(companyId || undefined)
    } catch (requestError) {
      setMoveAnswer({
        ok: false,
        text: requestError instanceof ApiError ? requestError.message : 'Could not move leads.',
      })
    } finally {
      setSaving(false)
    }
  }

  if (loading && !board) return <LoadingScreen />
  if (!board) {
    return (
      <Stack spacing={2}>
        <PageTitle eyebrow="Workspace" title="Team" subtitle="Who works on which project." />
        {error ? <ErrorAlert message={error} /> : null}
      </Stack>
    )
  }

  const isPlatform = board.mode === 'platform'
  const projects = isPlatform && companyId
    ? board.projects.filter((project) => project.company_id === companyId)
    : board.projects
  const people = isPlatform && companyId
    ? matrixPeople.filter((person) => person.company_id === companyId)
    : matrixPeople

  return (
    <Stack spacing={3}>
      <Stack spacing={0.75}>
        <PageTitle eyebrow="Workspace" title="Team" subtitle="Who works on which project." />
      </Stack>

      {error ? <ErrorAlert message={error} /> : null}
      {notice ? (
        <Typography color="success.main" variant="body2">
          {notice}
        </Typography>
      ) : null}

      {!isPlatform ? (
        <Box
          component="form"
          onSubmit={(event) => void onSaveOwnMobile(event)}
          sx={{
            border: '1px solid',
            borderColor: 'divider',
            borderRadius: 1,
            bgcolor: 'var(--c-raise)',
            p: 2,
          }}
        >
          <Typography fontWeight={600}>Your WhatsApp number</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
            Your contact number on the team.
          </Typography>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ alignItems: { sm: 'flex-start' } }}>
            <TextField
              label="Mobile number"
              value={ownMobile}
              required
              disabled={saving}
              placeholder="9876543210"
              autoComplete="tel"
              onChange={(event) => setOwnMobile(event.target.value)}
              sx={{ maxWidth: 280 }}
            />
            <Button type="submit" variant="contained" disabled={saving}>
              Save number
            </Button>
          </Stack>
        </Box>
      ) : null}

      {isPlatform ? (
        <TextField
          select
          label="Business"
          value={companyId}
          onChange={(event) => {
            const next = event.target.value
            setCompanyId(next)
            setLoading(true)
            void load(next)
          }}
          sx={{ maxWidth: 360 }}
        >
          {board.companies.map((company) => (
            <MenuItem key={company.id} value={company.id}>
              {company.name}
            </MenuItem>
          ))}
        </TextField>
      ) : null}

      <Box
        sx={{
          border: '1px solid',
          borderColor: 'divider',
          borderRadius: 1,
          bgcolor: 'var(--c-raise)',
          overflow: 'auto',
        }}
      >
        <Box sx={{ px: 2, py: 1.5 }}>
          <Typography fontWeight={600}>
            {isPlatform ? 'Business owner × project' : 'People × project'}
          </Typography>
        </Box>
        {projects.length === 0 || people.length === 0 ? (
          <Typography color="text.secondary" sx={{ p: 2 }}>
            {isPlatform
              ? 'Create a business, its owners, and projects first. Then tick which owner gets which project.'
              : 'Add people and wait for projects from the platform admin.'}
          </Typography>
        ) : (
          <Table
            size="small"
            sx={{
              '& .MuiTableCell-root': { borderBottom: 'none' },
            }}
          >
            <TableHead>
              <TableRow>
                <TableCell>{isPlatform ? 'Business owner' : 'Person'}</TableCell>
                {projects.map((project) => (
                  <TableCell key={project.id} align="center">
                    {project.name}
                  </TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {people.map((person) => (
                <TableRow key={person.id}>
                  <TableCell>
                    <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
                      <Box sx={{ minWidth: 0 }}>
                        <Typography fontWeight={600}>{person.full_name}</Typography>
                        <Typography variant="caption" color="text.secondary" display="block">
                          {isPlatform ? person.email : `${roleName(person.role)} · ${person.email}`}
                        </Typography>
                        {person.mobile ? (
                          <Typography variant="caption" color="text.secondary" display="block">
                            {person.mobile}
                          </Typography>
                        ) : null}
                        {person.away_until ? (
                          <Typography variant="caption" color="warning.main" display="block">
                            On leave until {dayName(person.away_until)}
                          </Typography>
                        ) : null}
                      </Box>
                      {!isPlatform ? (
                        <Stack direction="row" spacing={0.5}>
                          {person.works_leads ? (
                            <Tooltip title="Leave">
                              <span>
                                <IconButton
                                  size="small"
                                  aria-label={`Leave for ${person.full_name}`}
                                  disabled={saving}
                                  color={person.away_until ? 'warning' : 'default'}
                                  onClick={() => {
                                    setLeaveError('')
                                    setLeaveTarget(person)
                                  }}
                                >
                                  <BeachAccessOutlinedIcon fontSize="small" />
                                </IconButton>
                              </span>
                            </Tooltip>
                          ) : null}
                          <IconButton
                            size="small"
                            aria-label={`Edit ${person.full_name}`}
                            disabled={saving}
                            onClick={() => openEdit(person)}
                          >
                            <EditOutlinedIcon fontSize="small" />
                          </IconButton>
                          <DeleteIconButton
                            onClick={() => setDeleteTarget(person)}
                            disabled={saving}
                            tooltip={`Delete ${person.full_name}`}
                          />
                        </Stack>
                      ) : null}
                    </Stack>
                  </TableCell>
                  {projects.map((project) => {
                    const checked = assigned.has(assignmentKey(project.id, person.id))
                    if (!isPlatform && !person.works_leads) {
                      return (
                        <TableCell key={project.id} align="center" sx={{ color: 'text.secondary', fontSize: 12 }}>
                          No leads
                        </TableCell>
                      )
                    }
                    return (
                      <TableCell key={project.id} align="center">
                        <FormControlLabel
                          control={
                            <Checkbox
                              checked={checked}
                              disabled={saving}
                              onChange={(event) => void toggleAssignment(person, project, event.target.checked)}
                            />
                          }
                          label={checked ? 'Assigned' : ''}
                          sx={{ m: 0, '& .MuiFormControlLabel-label': { fontSize: 12, color: 'text.secondary' } }}
                        />
                      </TableCell>
                    )
                  })}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {!isPlatform ? (
          <Box sx={{ p: 2 }}>
            <Button
              variant="contained"
              onClick={() => {
                setRoleId(defaultRoleId)
                setAddOpen(true)
              }}
            >
              + Add person
            </Button>
          </Box>
        ) : null}
      </Box>

      {!isPlatform && leadWorkers.length > 0 ? (
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={2}
          sx={{
            alignItems: { sm: 'center' },
            border: '1px solid',
            borderColor: 'divider',
            borderRadius: 1,
            bgcolor: 'var(--c-raise)',
            p: 2,
          }}
        >
          <Box sx={{ flex: 1 }}>
            <Typography fontWeight={600}>New leads nobody has called</Typography>
            <Typography variant="body2" color="text.secondary">
              You get a notification. Only 9 AM to 7 PM counts.
            </Typography>
          </Box>
          <TextField
            select
            label="Tell me after"
            value={board.late_call_hours ?? 0}
            disabled={saving}
            onChange={(event) => void saveLateHours(Number(event.target.value) || null)}
            sx={{ width: { xs: '100%', sm: 200 } }}
          >
            {LATE_HOURS.map((hours) => (
              <MenuItem key={hours} value={hours}>
                {hours === 1 ? '1 hour' : `${hours} hours`}
              </MenuItem>
            ))}
            <MenuItem value={0}>Never</MenuItem>
          </TextField>
        </Stack>
      ) : null}

      {!isPlatform && board.projects.length > 0 && leadWorkers.length > 0 ? (
        <Box
          component="form"
          onSubmit={(event) => void onMoveLeads(event)}
          sx={{
            border: '1px solid',
            borderColor: 'divider',
            borderRadius: 1,
            bgcolor: 'var(--c-raise)',
            p: 2,
          }}
        >
          <Typography fontWeight={600} sx={{ mb: 2 }}>
            Move leads between salespeople
          </Typography>
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} alignItems={{ md: 'flex-end' }}>
            <TextField
              select
              label="Project"
              value={moveProjectId}
              onChange={(event) => setMoveProjectId(event.target.value)}
              fullWidth
            >
              {board.projects.map((project) => (
                <MenuItem key={project.id} value={project.id}>
                  {project.name}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              select
              label="From"
              value={fromUserId}
              onChange={(event) => setFromUserId(event.target.value)}
              fullWidth
            >
              {leadWorkers.map((person) => (
                <MenuItem key={person.id} value={person.id}>
                  {person.full_name}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              select
              label="To"
              value={toUserIds.filter((id) => id !== fromUserId)}
              onChange={(event) => setToUserIds(event.target.value as unknown as string[])}
              slotProps={{
                select: {
                  multiple: true,
                  renderValue: (value) => (
                    <Typography component="span" noWrap sx={{ font: 'inherit', minWidth: 0 }}>
                      {leadWorkers
                        .filter((person) => (value as string[]).includes(person.id))
                        .map((person) => person.full_name)
                        .join(', ')}
                    </Typography>
                  ),
                },
              }}
              fullWidth
            >
              {leadWorkers
                .filter((person) => person.id !== fromUserId)
                .map((person) => (
                  <MenuItem key={person.id} value={person.id}>
                    <Checkbox size="small" checked={toUserIds.includes(person.id)} sx={{ p: 0.5, mr: 0.5 }} />
                    {person.full_name}
                  </MenuItem>
                ))}
            </TextField>
            <TextField
              select
              label="Which leads"
              value={moveWhich}
              onChange={(event) => setMoveWhich(event.target.value as 'all' | 'open')}
              fullWidth
            >
              <MenuItem value="open">Open leads</MenuItem>
              <MenuItem value="all">All, with won and lost</MenuItem>
            </TextField>
            <TextField
              label="How many"
              value={moveLimit}
              onChange={(event) => setMoveLimit(event.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder="All"
              slotProps={{ inputLabel: { shrink: true }, htmlInput: { inputMode: 'numeric' } }}
              fullWidth
            />
            <Button
              type="submit"
              variant="contained"
              disabled={
                saving ||
                !moveProjectId ||
                !fromUserId ||
                toUserIds.every((id) => id === fromUserId) ||
                moveLimit === '0'
              }
              sx={{ flexShrink: 0 }}
            >
              Move leads
            </Button>
          </Stack>
          {moveAnswer ? (
            <Typography role="status" variant="body2" color={moveAnswer.ok ? 'success.main' : 'warning.main'} sx={{ mt: 1.5 }}>
              {moveAnswer.text}
            </Typography>
          ) : null}
        </Box>
      ) : null}

      {!isPlatform && board.projects.length > 0 ? (
        <Box
          sx={{
            border: '1px solid',
            borderColor: 'divider',
            borderRadius: 1,
            bgcolor: 'var(--c-raise)',
            overflow: 'auto',
          }}
        >
          <Box sx={{ px: 2, py: 1.5 }}>
            <Typography fontWeight={600}>Lead counts</Typography>
          </Box>
          <Table
            size="small"
            sx={{
              '& .MuiTableCell-root': { borderBottom: 'none' },
            }}
          >
            <TableHead>
              <TableRow>
                <TableCell>Person</TableCell>
                <TableCell>Role</TableCell>
                {board.projects.map((project) => (
                  <TableCell key={project.id} align="center">
                    {project.name}
                  </TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {countPeople.map((person) => (
                <TableRow key={person.id}>
                  <TableCell>{person.full_name}</TableCell>
                  <TableCell>
                    {person.id === board.viewer.id ? 'Business Owner' : roleName(person.role)}
                  </TableCell>
                  {board.projects.map((project) => {
                    if (person.id === board.viewer.id) {
                      return (
                        <TableCell key={project.id} align="center" sx={{ color: 'success.main', fontWeight: 600 }}>
                          Sees all
                        </TableCell>
                      )
                    }
                    const count = leadCountMap.get(assignmentKey(project.id, person.id)) ?? 0
                    const onProject = assigned.has(assignmentKey(project.id, person.id))
                    return (
                      <TableCell key={project.id} align="center">
                        {onProject ? count : '—'}
                      </TableCell>
                    )
                  })}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Box>
      ) : null}

      <Dialog open={addOpen} onClose={() => setAddOpen(false)} fullScreen={phone} fullWidth maxWidth="sm">
        <Box component="form" onSubmit={(event) => void onAddSalesperson(event)}>
          <DialogTitle>Add person</DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ pt: 0.5 }}>
              <TextField
                label="Full name"
                value={fullName}
                required
                fullWidth
                autoFocus
                disabled={saving}
                onChange={(event) => setFullName(event.target.value)}
              />
              <TextField
                label="Email"
                type="email"
                value={email}
                required
                fullWidth
                disabled={saving}
                onChange={(event) => setEmail(event.target.value)}
              />
              <PasswordField
                id="add-salesperson-password"
                label="Password"
                autoComplete="new-password"
                value={password}
                disabled={saving}
                onChange={setPassword}
              />
              <TextField
                label="Mobile number"
                value={mobile}
                required
                fullWidth
                disabled={saving}
                placeholder="9876543210"
                helperText="Contact number for this person."
                autoComplete="off"
                onChange={(event) => setMobile(event.target.value)}
              />
              <TextField
                select
                label="Role"
                value={roleId}
                required
                fullWidth
                disabled={saving}
                helperText="Make more roles on the Roles page."
                onChange={(event) => setRoleId(event.target.value)}
              >
                {roleOptions.map((role) => (
                  <MenuItem key={role.id} value={role.id}>
                    {roleName(role.name)}
                  </MenuItem>
                ))}
              </TextField>
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button type="submit" variant="contained" disabled={saving}>
              Add
            </Button>
          </DialogActions>
        </Box>
      </Dialog>

      <Dialog open={Boolean(editTarget)} onClose={() => { if (!saving) setEditTarget(null) }} fullScreen={phone} fullWidth maxWidth="sm">
        <Box component="form" onSubmit={(event) => void onEditSalesperson(event)}>
          <DialogTitle>Edit person</DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ pt: 0.5 }}>
              <TextField
                label="Full name"
                value={editName}
                required
                fullWidth
                disabled={saving}
                onChange={(event) => setEditName(event.target.value)}
              />
              <TextField
                label="Mobile number"
                value={editMobile}
                required
                fullWidth
                disabled={saving}
                placeholder="9876543210"
                helperText="Contact number for this person."
                autoComplete="off"
                onChange={(event) => setEditMobile(event.target.value)}
              />
              <TextField
                select
                label="Role"
                value={editRoleId}
                fullWidth
                disabled={saving}
                helperText="Make more roles on the Roles page."
                onChange={(event) => setEditRoleId(event.target.value)}
              >
                {roleOptions.map((role) => (
                  <MenuItem key={role.id} value={role.id}>
                    {roleName(role.name)}
                  </MenuItem>
                ))}
              </TextField>
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button type="button" onClick={() => setEditTarget(null)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" variant="contained" disabled={saving}>
              Save
            </Button>
          </DialogActions>
        </Box>
      </Dialog>

      {leaveTarget ? (
        <LeaveDialog
          person={leaveTarget}
          saving={saving}
          error={leaveError}
          onClose={() => setLeaveTarget(null)}
          onSave={(awayUntil) => void saveLeave(awayUntil)}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={deleteTarget ? `Delete ${deleteTarget.full_name}?` : 'Delete person?'}
        description="They will not be able to sign in. This only works when they have no leads. Move their leads first."
        confirmLabel="Delete"
        loading={saving}
        onCancel={() => {
          if (!saving) setDeleteTarget(null)
        }}
        onConfirm={() => void confirmDeleteSalesperson()}
      />
    </Stack>
  )
}
