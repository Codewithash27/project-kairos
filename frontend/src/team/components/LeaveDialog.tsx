import { Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, Typography } from '@mui/material'
import { useState } from 'react'

import { ErrorAlert } from '../../components/common/ErrorAlert'

type Props = {
  person: { full_name: string; away_until: string | null }
  saving: boolean
  error: string
  onClose: () => void
  onSave: (awayUntil: string | null) => void
}

export function today() {
  const now = new Date()
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
}

export function LeaveDialog({ person, saving, error, onClose, onSave }: Props) {
  const [until, setUntil] = useState(person.away_until ?? today())
  return (
    <Dialog open onClose={saving ? undefined : onClose} fullWidth maxWidth="xs">
      <DialogTitle>Leave for {person.full_name}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 0.5 }}>
          <Typography variant="body2" color="text.secondary">
            New leads go to the others until this day is over. Leads this person already has stay with them.
          </Typography>
          <TextField
            label="Last day of leave"
            type="date"
            value={until}
            disabled={saving}
            onChange={(event) => setUntil(event.target.value)}
            slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: today() } }}
          />
          {error ? <ErrorAlert message={error} /> : null}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        {person.away_until ? (
          <Button onClick={() => onSave(null)} disabled={saving}>
            Back at work
          </Button>
        ) : null}
        <Button variant="contained" disabled={saving || !until || until < today()} onClick={() => onSave(until)}>
          Save
        </Button>
      </DialogActions>
    </Dialog>
  )
}
