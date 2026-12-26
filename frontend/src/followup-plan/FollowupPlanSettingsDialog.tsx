import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import DeleteForeverOutlinedIcon from '@mui/icons-material/DeleteForeverOutlined'
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import { useEffect, useState } from 'react'

import { ApiError } from '../services/api/errors'

import {
  DEFAULT_FOLLOWUP_PLAN,
  FollowupPlanStep,
} from './plan'

type Props = {
  open: boolean
  plan: FollowupPlanStep[]
  onClose: () => void
  onSave: (steps: FollowupPlanStep[]) => Promise<void>
}

export function FollowupPlanSettingsDialog({ open, plan, onClose, onSave }: Props) {
  const [steps, setSteps] = useState<FollowupPlanStep[]>([])
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setSteps(plan.map((step) => ({ ...step })))
    setError('')
  }, [plan, open])

  async function save() {
    const labels = steps.map((step) => step.label.trim().toLowerCase())
    if (steps.some((step) => !step.label.trim())) {
      setError('Every step needs a name.')
      return
    }
    if (new Set(labels).size !== labels.length) {
      setError('Step names must be unique.')
      return
    }
    setSaving(true)
    setError('')
    try {
      await onSave(steps)
      onClose()
    } catch (requestError) {
      setError(requestError instanceof ApiError ? requestError.message : 'Could not save the plan.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onClose={saving ? undefined : onClose} fullWidth maxWidth="sm">
      <DialogTitle>Follow-up plan</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          Days between calls, the same for your whole team. When a call is saved, the next date is filled in
          from here. It can still be changed on that lead.
        </Typography>
        <Stack spacing={1.5}>
          {steps.map((step, index) => {
            const nextLabel = steps[index + 1]?.label
            return (
              <Box
                key={`step-${index}`}
                sx={{
                  border: '1px solid',
                  borderColor: 'divider',
                  borderRadius: 2,
                  p: 1.5,
                  bgcolor: 'var(--c-hover)',
                }}
              >
                <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
                  <TextField
                    label="Step name"
                    value={step.label}
                    fullWidth
                    helperText={index === 0 ? 'First call / first follow-up' : `Call ${index + 1}`}
                    onChange={(event) => {
                      const next = [...steps]
                      next[index] = { ...step, label: event.target.value }
                      setSteps(next)
                    }}
                  />
                  <IconButton
                    aria-label={`Remove ${step.label || `step ${index + 1}`}`}
                    disabled={steps.length <= 1}
                    onClick={() => setSteps(steps.filter((_, i) => i !== index))}
                    sx={{ mt: 0.5 }}
                  >
                    <DeleteForeverOutlinedIcon fontSize="small" />
                  </IconButton>
                </Stack>
                {nextLabel ? (
                  <TextField
                    label={`Days until next (${nextLabel})`}
                    type="number"
                    value={step.gapDays}
                    fullWidth
                    sx={{ mt: 1.25 }}
                    helperText={`After finishing ${step.label || 'this step'}, wait this many days, then remind for ${nextLabel}.`}
                    slotProps={{ htmlInput: { min: 1, max: 365 } }}
                    onChange={(event) => {
                      const next = [...steps]
                      next[index] = { ...step, gapDays: Math.min(365, Math.max(1, Math.round(Number(event.target.value)) || 1)) }
                      setSteps(next)
                    }}
                  />
                ) : (
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
                    Last step — no next reminder after this one is completed.
                  </Typography>
                )}
              </Box>
            )
          })}
        </Stack>
        {error ? (
          <Typography color="error" variant="body2" sx={{ mt: 1.5 }}>
            {error}
          </Typography>
        ) : null}
        <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
          <Button
            startIcon={<AddOutlinedIcon />}
            disabled={steps.length >= 12}
            onClick={() =>
              setSteps([
                ...steps,
                {
                  label: `Day ${steps.length + 1}`,
                  gapDays: 7,
                },
              ])
            }
          >
            Add step
          </Button>
          <Button onClick={() => setSteps(DEFAULT_FOLLOWUP_PLAN.map((item) => ({ ...item })))}>
            Reset defaults
          </Button>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button variant="contained" onClick={() => void save()} disabled={saving}>
          Save plan
        </Button>
      </DialogActions>
    </Dialog>
  )
}
