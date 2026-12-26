import { Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from '@mui/material'
import { FormEvent, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ErrorAlert } from '../../components/common/ErrorAlert'
import { api } from '../../services/api/client'
import { ApiError } from '../../services/api/errors'
import { usePasswordPolicy } from '../hooks/usePasswordPolicy'
import { fieldMessages, messageForError } from '../validation/errors'
import { validatePassword } from '../validation/password'
import { PasswordField } from './PasswordField'

type Props = { onClose: () => void; onChanged: () => void }

/** Mounted only while open, so typed passwords never stay in memory after closing. */
export function ChangePasswordDialog({ onClose, onChanged }: Props) {
  const { t } = useTranslation(['auth', 'validation', 'common'])
  const { policy, error: policyError } = usePasswordPolicy()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (policyError) setFormError(t('common:unexpectedError'))
  }, [policyError, t])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!policy) return
    const found: Record<string, string> = {}
    if (!current) found.current_password = t('auth:currentPasswordRequired')
    const code = validatePassword(next, policy)
    if (code) found.new_password = t(`validation:${code}`, { count: policy.min_length })
    if (next !== confirm) found.confirm_password = t('validation:passwordMismatch')
    setErrors(found)
    setFormError('')
    if (Object.keys(found).length) return
    setSaving(true)
    try {
      await api.post('/api/v1/auth/change-password', {
        current_password: current,
        new_password: next,
        confirm_password: confirm,
      })
      onChanged()
    } catch (error) {
      if (error instanceof ApiError && error.details.length) setErrors(fieldMessages(error, t, policy))
      else setFormError(messageForError(error, t))
    } finally {
      setSaving(false)
    }
  }

  const disabled = saving || !policy
  return (
    <Dialog open onClose={saving ? undefined : onClose} fullWidth maxWidth="xs">
      <form onSubmit={(event) => void submit(event)} noValidate>
        <DialogTitle>{t('auth:changePassword')}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 0.5 }}>
            <Typography variant="body2" color="text.secondary">
              {t('auth:changePasswordHint')}
            </Typography>
            {formError ? <ErrorAlert message={formError} /> : null}
            <PasswordField
              id="current_password"
              label={t('auth:currentPassword')}
              autoComplete="current-password"
              value={current}
              error={errors.current_password}
              disabled={disabled}
              onChange={setCurrent}
            />
            <PasswordField
              id="new_password"
              label={t('auth:newPassword')}
              autoComplete="new-password"
              value={next}
              error={errors.new_password}
              disabled={disabled}
              onChange={setNext}
            />
            <PasswordField
              id="confirm_password"
              label={t('auth:confirmPassword')}
              autoComplete="new-password"
              value={confirm}
              error={errors.confirm_password}
              disabled={disabled}
              onChange={setConfirm}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={saving}>
            {t('common:cancel')}
          </Button>
          <Button type="submit" variant="contained" disabled={disabled}>
            {t('auth:changePassword')}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  )
}
