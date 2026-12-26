import CheckRoundedIcon from '@mui/icons-material/CheckRounded'
import { Box, Button, Stack, TextField, ThemeProvider, Typography } from '@mui/material'
import { FormEvent, useCallback, useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'

import { ErrorAlert } from '../../components/common/ErrorAlert'
import { LoadingScreen } from '../../components/common/LoadingScreen'
import { ApiError } from '../../services/api/errors'
import { api } from '../../services/api/client'
import { themes } from '../../theme/theme'
import { cssVars } from '../../theme/tokens'

type PublicForm = { project_name: string; company_name: string; token: string }

// The server drops a form that is sent faster than a person can type.
const SHORTEST_MS = 3500
const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, Math.max(0, ms)))

/** The enquiry form a business puts on its website. Nobody is signed in here. */
export function PublicFormPage() {
  const { key = '' } = useParams()
  const path = `/api/v1/public/forms/${encodeURIComponent(key)}`
  const [form, setForm] = useState<PublicForm | null>(null)
  const [problem, setProblem] = useState('')
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [sending, setSending] = useState(false)
  const [thanks, setThanks] = useState('')
  const [values, setValues] = useState({ full_name: '', mobile: '', email: '', requirement: '', website: '' })
  const openedAt = useRef(0)

  const open = useCallback(async () => {
    const { data } = await api.get<PublicForm>(path)
    openedAt.current = Date.now()
    return data
  }, [path])

  useEffect(() => {
    let current = true
    open()
      .then((data) => {
        if (!current) return
        setForm(data)
        document.title = `${data.project_name} · ${data.company_name}`
      })
      .catch((requestError) => {
        if (!current) return
        const closed = requestError instanceof ApiError && [404, 422].includes(requestError.status)
        setProblem(closed ? 'This form is not open any more.' : 'The form could not be opened. Load the page again.')
      })
    return () => {
      current = false
    }
  }, [open])

  const set = (name: keyof typeof values) => (event: { target: { value: string } }) => {
    setValues((current) => ({ ...current, [name]: event.target.value }))
    setFieldErrors((current) => ({ ...current, [name]: '' }))
  }

  async function send(token: string) {
    await wait(openedAt.current + SHORTEST_MS - Date.now())
    const { message } = await api.post(path, { ...values, token })
    setThanks(message)
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    if (!form) return
    const next: Record<string, string> = {}
    if (values.full_name.trim().length < 2) next.full_name = 'Enter your name.'
    if (![10, 12].includes(values.mobile.replace(/\D/g, '').length)) next.mobile = 'Enter a 10 digit mobile number.'
    setFieldErrors(next)
    setError('')
    if (Object.keys(next).length > 0) return
    setSending(true)
    try {
      try {
        await send(form.token)
      } catch (requestError) {
        // The page was open for more than a day.
        if (!(requestError instanceof ApiError) || requestError.code !== 'INVALID_OR_EXPIRED_TOKEN') throw requestError
        const fresh = await open()
        setForm(fresh)
        await send(fresh.token)
      }
    } catch (requestError) {
      if (requestError instanceof ApiError && requestError.details.length > 0) {
        setFieldErrors(Object.fromEntries(requestError.details.map((item) => [item.field, item.message])))
      }
      setError(requestError instanceof ApiError ? requestError.message : 'Could not send. Please try again.')
    } finally {
      setSending(false)
    }
  }

  if (!form && !problem) return <LoadingScreen fullPage />

  return (
    // Always light: it stands inside the website of the business, not in the app.
    <ThemeProvider theme={themes.light}>
    <Box
      component="main"
      sx={{ ...cssVars('light'), color: 'text.primary', minHeight: '100dvh', display: 'grid', placeItems: { xs: 'start center', sm: 'center' }, p: { xs: 2, sm: 3 }, bgcolor: 'var(--c-paper)' }}
    >
      <Box sx={{ width: '100%', maxWidth: 420 }}>
        {problem ? <Typography>{problem}</Typography> : null}
        {thanks ? (
          <Stack direction="row" spacing={1.5} role="status">
            <CheckRoundedIcon sx={{ color: 'success.main', mt: '3px' }} />
            <Box>
              <Typography sx={{ fontWeight: 600, fontSize: 18 }}>Sent</Typography>
              <Typography color="text.secondary">{thanks}</Typography>
            </Box>
          </Stack>
        ) : null}
        {form && !thanks ? (
          <Stack component="form" noValidate spacing={2} onSubmit={(event) => void onSubmit(event)}>
            <Box>
              <Typography component="h1" sx={{ fontWeight: 650, fontSize: 22, lineHeight: 1.25, overflowWrap: 'anywhere' }}>
                {form.project_name}
              </Typography>
              <Typography color="text.secondary">{form.company_name}</Typography>
            </Box>
            <TextField
              label="Your name"
              required
              autoComplete="name"
              value={values.full_name}
              onChange={set('full_name')}
              error={Boolean(fieldErrors.full_name)}
              helperText={fieldErrors.full_name}
              slotProps={{ htmlInput: { maxLength: 120 } }}
            />
            <TextField
              label="Mobile number"
              required
              autoComplete="tel"
              value={values.mobile}
              onChange={set('mobile')}
              error={Boolean(fieldErrors.mobile)}
              helperText={fieldErrors.mobile}
              slotProps={{ htmlInput: { inputMode: 'tel', maxLength: 20 } }}
            />
            <TextField
              label="Email"
              type="email"
              autoComplete="email"
              value={values.email}
              onChange={set('email')}
              error={Boolean(fieldErrors.email)}
              helperText={fieldErrors.email}
              slotProps={{ htmlInput: { maxLength: 150 } }}
            />
            <TextField
              label="What are you looking for?"
              multiline
              minRows={3}
              value={values.requirement}
              onChange={set('requirement')}
              error={Boolean(fieldErrors.requirement)}
              helperText={fieldErrors.requirement}
              slotProps={{ htmlInput: { maxLength: 1000 } }}
            />
            {/* Out of sight for people. Programs that fill every box give themselves away. */}
            <Box aria-hidden sx={{ position: 'absolute', left: -9999, width: 1, height: 1, overflow: 'hidden' }}>
              <input name="website" tabIndex={-1} autoComplete="off" value={values.website} onChange={set('website')} />
            </Box>
            {error ? <ErrorAlert message={error} /> : null}
            <Button type="submit" variant="contained" size="large" disabled={sending}>
              {sending ? 'Sending…' : 'Send'}
            </Button>
          </Stack>
        ) : null}
      </Box>
    </Box>
    </ThemeProvider>
  )
}
