import CheckRoundedIcon from '@mui/icons-material/CheckRounded'
import CloseOutlinedIcon from '@mui/icons-material/CloseOutlined'
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined'
import OpenInNewOutlinedIcon from '@mui/icons-material/OpenInNewOutlined'
import {
  Box,
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  IconButton,
  LinearProgress,
  Stack,
  Switch,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material'
import { useEffect, useState } from 'react'

import { ConfirmDialog } from '../../components/common/ConfirmDialog'
import { ErrorAlert } from '../../components/common/ErrorAlert'
import { ApiError } from '../../services/api/errors'
import { api } from '../../services/api/client'

type ProjectForm = { is_on: boolean; key: string | null }

export function WebsiteFormDialog({ project, onClose }: { project: { id: string; name: string }; onClose: () => void }) {
  const path = `/api/v1/projects/${project.id}/form`
  const [form, setForm] = useState<ProjectForm | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [askNewLink, setAskNewLink] = useState(false)

  useEffect(() => {
    let current = true
    api
      .get<ProjectForm>(path)
      .then(({ data }) => {
        if (current) setForm(data)
      })
      .catch((requestError) => {
        if (current) setError(requestError instanceof ApiError ? requestError.message : 'Could not load the form.')
      })
    return () => {
      current = false
    }
  }, [path])

  async function save(body: { is_on: boolean; new_link?: boolean }) {
    setSaving(true)
    setError('')
    try {
      setForm((await api.put<ProjectForm>(path, body)).data)
    } catch (requestError) {
      setError(requestError instanceof ApiError ? requestError.message : 'Could not save. Please try again.')
    } finally {
      setSaving(false)
      setAskNewLink(false)
    }
  }

  const link = form?.key ? `${window.location.origin}/form/${form.key}` : ''
  const code = `<iframe src="${link}" title="Enquiry form" style="width:100%;height:560px;border:0"></iframe>`

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs" aria-labelledby="website-form-title">
      <DialogTitle id="website-form-title" sx={{ display: 'flex', alignItems: 'center', gap: 1, pr: 1, py: 1.5 }}>
        <Box component="span" sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
          Website form
        </Box>
        <IconButton aria-label="Close" onClick={onClose} edge="end" size="small">
          <CloseOutlinedIcon fontSize="small" />
        </IconButton>
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          <Typography variant="body2" color="text.secondary">
            People who fill it in become leads on {project.name}, and go to the salesperson whose turn it is.
          </Typography>
          {error ? <ErrorAlert message={error} /> : null}
          {!form && !error ? <LinearProgress aria-label="Loading" /> : null}
          {form ? (
            <FormControlLabel
              control={
                <Switch
                  checked={form.is_on}
                  disabled={saving}
                  onChange={(event) => void save({ is_on: event.target.checked })}
                />
              }
              label={form.is_on ? 'The form is open' : 'The form is closed'}
            />
          ) : null}
          {form?.is_on && link ? (
            <>
              <CopyField label="Link" value={link} openable />
              <CopyField label="Code for your website" value={code} />
              <Box>
                <Button size="small" color="inherit" disabled={saving} onClick={() => setAskNewLink(true)}>
                  Make a new link
                </Button>
              </Box>
            </>
          ) : null}
        </Stack>
      </DialogContent>
      <ConfirmDialog
        open={askNewLink}
        title="Make a new link?"
        description="The old link and code stop working at once. Do this when the form gets a lot of spam."
        confirmLabel="New link"
        loading={saving}
        onCancel={() => setAskNewLink(false)}
        onConfirm={() => void save({ is_on: true, new_link: true })}
      />
    </Dialog>
  )
}

function CopyField({ label, value, openable }: { label: string; value: string; openable?: boolean }) {
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      // No access to the clipboard. The text can still be selected.
    }
  }

  return (
    <TextField
      label={label}
      value={value}
      size="small"
      fullWidth
      slotProps={{
        htmlInput: { readOnly: true, onFocus: (event: { target: HTMLInputElement }) => event.target.select() },
        input: {
          endAdornment: (
            <>
              {openable ? (
                <Tooltip title="Open the form">
                  <IconButton size="small" aria-label="Open the form" href={value} target="_blank" rel="noreferrer">
                    <OpenInNewOutlinedIcon sx={{ fontSize: 17 }} />
                  </IconButton>
                </Tooltip>
              ) : null}
              <Tooltip title={copied ? 'Copied' : 'Copy'}>
                <IconButton size="small" aria-label={`Copy ${label.toLowerCase()}`} onClick={() => void copy()}>
                  {copied ? (
                    <CheckRoundedIcon sx={{ fontSize: 17, color: 'success.main' }} />
                  ) : (
                    <ContentCopyOutlinedIcon sx={{ fontSize: 17 }} />
                  )}
                </IconButton>
              </Tooltip>
            </>
          ),
        },
      }}
    />
  )
}
