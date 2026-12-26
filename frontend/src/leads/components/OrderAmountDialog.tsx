import { Button, Dialog, DialogActions, DialogContent, DialogTitle, InputAdornment, TextField } from '@mui/material'
import { FormEvent, useEffect, useState } from 'react'

type Props = {
  open: boolean
  leadName: string
  /** Filled in first, so a deal that closed as planned is one click. */
  expected: string | null | undefined
  busy: boolean
  error?: string
  onClose: () => void
  onSave: (amount: string | null) => void
}

/** Asked when a lead is won. Reports use this amount, not the first guess. */
export function OrderAmountDialog({ open, leadName, expected, busy, error, onClose, onSave }: Props) {
  const [amount, setAmount] = useState('')

  useEffect(() => {
    if (open) setAmount(expected ? String(Number(expected)) : '')
  }, [open, expected])

  function submit(event: FormEvent) {
    event.preventDefault()
    onSave(amount.trim() || null)
  }

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} fullWidth maxWidth="xs">
      <form onSubmit={submit}>
        <DialogTitle>Mark won · {leadName}</DialogTitle>
        <DialogContent>
          <TextField
            label="Final order amount"
            type="number"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            autoFocus
            fullWidth
            disabled={busy}
            error={Boolean(error)}
            helperText={error || 'The amount the customer agreed to. You can leave it blank and add it later.'}
            sx={{ mt: 1 }}
            slotProps={{
              input: { startAdornment: <InputAdornment position="start">₹</InputAdornment> },
              htmlInput: { min: 0, step: '0.01' },
            }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={busy}>
            Mark won
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  )
}
