import AccessAlarmOutlinedIcon from '@mui/icons-material/AccessAlarmOutlined'
import AttachFileRoundedIcon from '@mui/icons-material/AttachFileRounded'
import ArrowForwardRoundedIcon from '@mui/icons-material/ArrowForwardRounded'
import ArrowUpwardRoundedIcon from '@mui/icons-material/ArrowUpwardRounded'
import CheckRoundedIcon from '@mui/icons-material/CheckRounded'
import CloseRoundedIcon from '@mui/icons-material/CloseRounded'
import ContentCopyRoundedIcon from '@mui/icons-material/ContentCopyRounded'
import EditNoteRoundedIcon from '@mui/icons-material/EditNoteRounded'
import PhoneInTalkOutlinedIcon from '@mui/icons-material/PhoneInTalkOutlined'
import QueryStatsRoundedIcon from '@mui/icons-material/QueryStatsRounded'
import ReplayRoundedIcon from '@mui/icons-material/ReplayRounded'
import TrendingUpRoundedIcon from '@mui/icons-material/TrendingUpRounded'
import {
  Box,
  Button,
  ButtonBase,
  Fade,
  IconButton,
  InputBase,
  Paper,
  Stack,
  Tooltip,
  Typography,
  useMediaQuery,
} from '@mui/material'
import { keyframes, useTheme } from '@mui/material/styles'
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'

import { api } from '../services/api/client'
import { IMPORT_FILES } from '../leads/import-api'
import { useAuth } from '../store/auth-context'
import { deepShadow, serif } from '../theme/theme'
import { KaiDesk, KaiFigure } from './Kai'
import { KaiBubble, UserBubble } from './KaiBubble'
import { KaiImport, type Turn } from './KaiImport'

type Message = { role: 'user' | 'assistant'; content: string; at: Date; error?: boolean; question?: string }
type Status = { enabled: boolean; online: boolean }

const INK = 'var(--c-ink)'
const MUTED = 'var(--c-soft)'

const SUGGESTIONS = [
  { icon: AccessAlarmOutlinedIcon, text: 'Which follow-ups are overdue?' },
  { icon: TrendingUpRoundedIcon, text: 'Which lead source brings the most value?' },
  { icon: PhoneInTalkOutlinedIcon, text: 'Show the latest calls with leads' },
  { icon: QueryStatsRoundedIcon, text: 'How many leads came in this month, by status?' },
]

const shimmer = keyframes`
  0% { background-position: -200px 0; }
  100% { background-position: 200px 0; }
`

/** Buttons that lie on Kai's picture, which is dark in both themes. */
const onPicture = { color: '#fff', bgcolor: 'rgba(28,16,34,.55)', '&:hover': { bgcolor: 'rgba(28,16,34,.85)' } }

const time = (d: Date) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

/** **bold** inside a line. */
function inline(text: string): ReactNode {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') && part.length > 4 ? (
      <Box component="strong" key={i} sx={{ fontWeight: 600, color: INK }}>
        {part.slice(2, -2)}
      </Box>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  )
}

/** Paragraphs plus "- " and "1. " lists — the only formatting the assistant uses. */
function Rich({ text }: { text: string }) {
  const blocks: ReactNode[] = []
  let list: { ordered: boolean; items: string[] } | null = null
  const flush = () => {
    if (!list) return
    const { ordered, items } = list
    blocks.push(
      <Box
        key={blocks.length}
        component={ordered ? 'ol' : 'ul'}
        sx={{ m: 0, pl: 2.5, display: 'grid', gap: 0.5, '& li::marker': { color: MUTED } }}
      >
        {items.map((item, i) => (
          <li key={i}>{inline(item)}</li>
        ))}
      </Box>,
    )
    list = null
  }
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    const bullet = /^[-*•]\s+(.*)$/.exec(line)
    const numbered = /^\d+[.)]\s+(.*)$/.exec(line)
    if (bullet || numbered) {
      const ordered = Boolean(numbered)
      if (list && list.ordered !== ordered) flush()
      list ??= { ordered, items: [] }
      list.items.push((bullet ?? numbered)![1])
      continue
    }
    flush()
    if (line) blocks.push(<Box key={blocks.length}>{inline(line)}</Box>)
  }
  flush()
  return <Stack spacing={1}>{blocks}</Stack>
}

function AssistantMessage({ message, onRetry }: { message: Message; onRetry: (q: string) => void }) {
  const [copied, setCopied] = useState(false)
  if (message.error) {
    return (
      <Box sx={{ border: 1, borderColor: 'color-mix(in srgb, var(--c-late) 30%, transparent)', bgcolor: 'color-mix(in srgb, var(--c-late) 10%, transparent)', borderRadius: 2, p: 1.5 }}>
        <Typography variant="body2" sx={{ color: 'var(--c-late)' }}>
          {message.content}
        </Typography>
        {message.question && (
          <Button
            size="small"
            startIcon={<ReplayRoundedIcon fontSize="small" />}
            onClick={() => onRetry(message.question!)}
            sx={{ mt: 1, minHeight: 28, color: 'var(--c-late)', px: 1 }}
          >
            Try again
          </Button>
        )}
      </Box>
    )
  }
  return (
    <Box sx={{ '&:hover .msg-actions': { opacity: 1 } }}>
      <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 0.75 }}>
        <Typography sx={{ fontSize: 12, fontWeight: 600, color: INK }}>Kai</Typography>
        <Typography sx={{ fontSize: 12, color: MUTED }}>{time(message.at)}</Typography>
        <Box sx={{ flex: 1 }} />
        <Tooltip title={copied ? 'Copied' : 'Copy answer'}>
          <IconButton
            className="msg-actions"
            size="small"
            aria-label="Copy answer"
            onClick={() => {
              void navigator.clipboard?.writeText(message.content)
              setCopied(true)
              window.setTimeout(() => setCopied(false), 1500)
            }}
            sx={{ opacity: { xs: 1, md: 0 }, transition: 'opacity .15s', color: MUTED, p: 0.5 }}
          >
            {copied ? <CheckRoundedIcon sx={{ fontSize: 16 }} /> : <ContentCopyRoundedIcon sx={{ fontSize: 15 }} />}
          </IconButton>
        </Tooltip>
      </Stack>
      <KaiBubble>
        <Rich text={message.content} />
      </KaiBubble>
    </Box>
  )
}

function Working() {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const id = window.setInterval(() => setSeconds((s) => s + 1), 1000)
    return () => window.clearInterval(id)
  }, [])
  const step = seconds < 4 ? 'Reading the question' : seconds < 12 ? 'Looking through your records' : 'Putting the answer together'
  const bar = {
    height: 10,
    borderRadius: 1,
    background: `linear-gradient(90deg, var(--c-hover) 0px, var(--c-raise) 80px, var(--c-hover) 160px)`,
    backgroundSize: '400px 100%',
    animation: `${shimmer} 1.4s infinite linear`,
  }
  return (
    <Box aria-live="polite">
      <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 1 }}>
        <Typography sx={{ fontSize: 12, fontWeight: 600, color: INK }}>{step}…</Typography>
        <Typography sx={{ fontSize: 12, color: MUTED, fontVariantNumeric: 'tabular-nums' }}>{seconds}s</Typography>
      </Stack>
      <Stack spacing={0.75}>
        <Box sx={{ ...bar, width: '92%' }} />
        <Box sx={{ ...bar, width: '76%' }} />
        <Box sx={{ ...bar, width: '54%' }} />
      </Stack>
    </Box>
  )
}

/** Floating assistant (bottom right). Answers questions from the live CRM records the user may see. */
export function AiAssistant() {
  const { user } = useAuth()
  const theme = useTheme()
  const phone = useMediaQuery(theme.breakpoints.down('sm'))
  const allowed = Boolean(user?.permissions.includes('assistant.use'))
  const [status, setStatus] = useState<Status | null>(null)
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [wide, setWide] = useState(false)
  const canImport = Boolean(user?.permissions.includes('leads.create'))
  const fileRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (!allowed) return
    api
      .get<Status>('/api/v1/assistant/status')
      .then((r) => setStatus(r.data))
      .catch(() => setStatus(null))
  }, [allowed, open])

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' })
  }, [messages, busy])

  useEffect(() => {
    if (open) window.setTimeout(() => inputRef.current?.focus(), 50)
  }, [open])

  // Ctrl+/ (or ⌘/) opens and closes the assistant; Esc closes it.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key === '/') {
        e.preventDefault()
        setOpen((v) => !v)
      } else if (e.key === 'Escape') {
        setOpen(false)
      }
    }
    const openFromPalette = () => setOpen(true)
    window.addEventListener('keydown', onKey)
    window.addEventListener('crm-assistant:open', openFromPalette)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('crm-assistant:open', openFromPalette)
    }
  }, [])

  if (!allowed || !status?.enabled) return null

  function attach(chosen: File) {
    setMessages((prev) => [...prev, { role: 'user', content: chosen.name, at: new Date() }])
    setFile(chosen)
  }

  function endImport(turns: Turn[], content: string, failed?: boolean) {
    const at = new Date()
    setFile(null)
    setWide(false)
    setMessages((prev) => [
      ...prev,
      ...turns.flatMap(({ question, answer }): Message[] => [
        { role: 'assistant', content: question, at },
        { role: 'user', content: answer, at },
      ]),
      { role: 'assistant', content, at, error: failed },
    ])
  }

  function startAgain() {
    setMessages([])
    setFile(null)
    setWide(false)
  }

  const online = status.online
  const started = messages.length > 0
  const firstName = user?.full_name?.split(' ')[0]

  async function send(text: string) {
    const question = text.trim()
    if (!question || busy) return
    const history = messages
      .filter((m) => !m.error)
      .slice(-12)
      .map(({ role, content }) => ({ role, content }))
    setMessages((prev) => [...prev.filter((m) => !(m.error && m.question === question)), { role: 'user', content: question, at: new Date() }])
    setInput('')
    setBusy(true)
    try {
      const r = await api.post<{ answer: string }>('/api/v1/assistant/ask', { question, history })
      setMessages((prev) => [...prev, { role: 'assistant', content: r.data.answer, at: new Date() }])
    } catch (error) {
      const content = error instanceof Error ? error.message : 'Something went wrong. Please try again.'
      setMessages((prev) => [...prev, { role: 'assistant', content, at: new Date(), error: true, question }])
    } finally {
      setBusy(false)
      inputRef.current?.focus()
    }
  }

  return (
    <>
      <Fade in={open} unmountOnExit={!file} timeout={{ enter: 160, exit: 120 }}>
        <Paper
          role="dialog"
          aria-label="Kai, the assistant"
          elevation={0}
          sx={{
            position: 'fixed',
            zIndex: (t) => t.zIndex.drawer - 1,
            right: phone ? 0 : 24,
            left: phone ? 0 : 'auto',
            bottom: phone ? 0 : 24,
            width: phone ? '100%' : wide ? 'min(720px, calc(100vw - 48px))' : 420,
            height: phone ? '88dvh' : `min(${started ? 640 : 570}px, calc(100dvh - 48px))`,
            transition: 'height .28s cubic-bezier(0.22, 1, 0.36, 1), width .28s cubic-bezier(0.22, 1, 0.36, 1)',
            display: 'flex',
            flexDirection: 'column',
            border: '1px solid var(--c-line)',
            borderRadius: phone ? '18px 18px 0 0' : '18px',
            overflow: 'hidden',
            bgcolor: 'var(--c-paper)',
            boxShadow: deepShadow,
            transformOrigin: 'bottom right',
            animation: 'inkPop .22s cubic-bezier(0.22, 1, 0.36, 1) both',
          }}
        >
          {/* Kai at his desk: tall with a greeting at first, a slim bar once the talk has started */}
          <Box
            sx={{
              position: 'relative',
              flexShrink: 0,
              height: started ? 84 : { xs: 184, sm: 204 },
              overflow: 'hidden',
              color: '#fff',
              bgcolor: '#3a2146',
              transition: 'height .28s cubic-bezier(0.22, 1, 0.36, 1)',
              '@media (max-height: 620px)': { height: started ? 84 : 148 },
            }}
          >
            {started ? (
              <Box sx={{ position: 'absolute', left: 14, bottom: 0 }}>
                <KaiFigure height={76} />
              </Box>
            ) : (
              <KaiDesk />
            )}
            <Box
              sx={
                started
                  ? { position: 'absolute', left: 84, top: 0, bottom: 0, display: 'flex', flexDirection: 'column', justifyContent: 'center' }
                  : { position: 'absolute', left: 20, bottom: 34, width: '50%' }
              }
            >
              <Typography component="h2" sx={{ fontFamily: serif, fontWeight: 600, fontSize: started ? 19 : { xs: 22, sm: 25 }, lineHeight: 1.2, color: 'inherit' }}>
                {started ? 'Kai' : firstName ? `Hi ${firstName}, I’m\u00a0Kai` : 'Hi, I’m\u00a0Kai'}
              </Typography>
              {!started && (
                <Typography sx={{ fontSize: 13, lineHeight: 1.45, color: '#e6dbeb', mt: 0.75 }}>
                  I look things up in your CRM so you don’t have to.
                </Typography>
              )}
              <Stack direction="row" alignItems="center" spacing={0.75} sx={{ mt: started ? 0.25 : 1 }}>
                <Box sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: online ? '#8bd0ab' : '#f0b777' }} />
                <Typography sx={{ fontSize: 12, color: '#e6dbeb' }}>{online ? 'Online' : 'Unavailable right now'}</Typography>
              </Stack>
            </Box>
            <Stack direction="row" spacing={0.5} sx={{ position: 'absolute', top: 10, right: 10 }}>
              {started && (
                <Tooltip title="New conversation">
                  <IconButton size="small" aria-label="New conversation" onClick={startAgain} sx={onPicture}>
                    <EditNoteRoundedIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
              )}
              <Tooltip title="Close (Esc)">
                <IconButton size="small" aria-label="Close Kai" onClick={() => setOpen(false)} sx={onPicture}>
                  <CloseRoundedIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            </Stack>
          </Box>

          {/* Conversation */}
          <Stack ref={listRef} spacing={2.5} sx={{ flex: 1, overflowY: 'auto', px: 2, py: 2.5, bgcolor: 'transparent' }}>
            {messages.length === 0 && (
              <Box>
                <Stack spacing={1}>
                  {SUGGESTIONS.map(({ icon: Icon, text }) => (
                    <ButtonBase
                      key={text}
                      onClick={() => void send(text)}
                      disabled={!online}
                      sx={{
                        width: '100%',
                        justifyContent: 'flex-start',
                        gap: 1.5,
                        px: 1.5,
                        py: 1.5,
                        textAlign: 'left',
                        borderRadius: '14px',
                        bgcolor: 'var(--c-raise)',
                        color: INK,
                        fontSize: 13.5,
                        fontFamily: 'inherit',
                        transition: 'background-color .15s',
                        '&:hover': { bgcolor: 'var(--c-tint)' },
                        '&.Mui-disabled': { opacity: 0.55 },
                        '&:hover .go': { opacity: 1, transform: 'translateX(0)' },
                        '&:focus-visible': { outline: '2px solid var(--c-main)', outlineOffset: 2 },
                      }}
                    >
                      <Icon sx={{ fontSize: 19, color: 'var(--c-main)' }} />
                      <Box sx={{ flex: 1 }}>{text}</Box>
                      <ArrowForwardRoundedIcon
                        className="go"
                        sx={{ fontSize: 16, color: 'primary.main', opacity: 0, transform: 'translateX(-4px)', transition: 'all .15s' }}
                      />
                    </ButtonBase>
                  ))}
                </Stack>
              </Box>
            )}
            {messages.map((m, i) =>
              m.role === 'user' ? (
                <UserBubble key={i} time={time(m.at)}>
                  {m.content}
                </UserBubble>
              ) : (
                <AssistantMessage key={i} message={m} onRetry={(q) => void send(q)} />
              ),
            )}
            {busy && <Working />}
            {file ? (
              <KaiImport
                file={file}
                canAssign={Boolean(user?.permissions.includes('leads.assign'))}
                onWide={setWide}
                onEnd={endImport}
              />
            ) : null}
          </Stack>

          {/* Composer */}
          <Box sx={{ p: 1.5, pt: 1, bgcolor: 'var(--c-paper)' }}>
            <Box
              component="form"
              onSubmit={(e) => {
                e.preventDefault()
                void send(input)
              }}
              sx={{
                display: 'flex',
                alignItems: 'flex-end',
                gap: 1,
                border: '1px solid var(--c-line)',
                borderRadius: 2.5,
                pl: canImport ? 0.75 : 1.5,
                pr: 0.75,
                py: 0.75,
                transition: 'border-color .15s, box-shadow .15s',
                '&:focus-within': { borderColor: 'primary.main', boxShadow: '0 0 0 3px color-mix(in srgb, var(--c-main) 25%, transparent)' },
              }}
            >
              {canImport ? (
                <>
                  <input
                    ref={fileRef}
                    type="file"
                    aria-label="Excel or CSV file for Kai"
                    accept={IMPORT_FILES}
                    hidden
                    onChange={(e) => {
                      const chosen = e.target.files?.[0]
                      e.target.value = ''
                      if (chosen) attach(chosen)
                    }}
                  />
                  <Tooltip title="Import leads from Excel">
                    <span>
                      <IconButton
                        aria-label="Import leads from Excel"
                        disabled={busy || Boolean(file)}
                        onClick={() => fileRef.current?.click()}
                        sx={{ width: 32, height: 32, color: MUTED }}
                      >
                        <AttachFileRoundedIcon sx={{ fontSize: 19 }} />
                      </IconButton>
                    </span>
                  </Tooltip>
                </>
              ) : null}
              <InputBase
                inputRef={inputRef}
                multiline
                maxRows={4}
                value={input}
                onChange={(e) => setInput(e.target.value.slice(0, 1000))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    void send(input)
                  }
                }}
                placeholder={file ? 'Finish or cancel the import first' : online ? 'Ask Kai a question' : 'Kai is unavailable right now'}
                disabled={!online || Boolean(file)}
                sx={{ flex: 1, fontSize: 14, py: 0.5 }}
                inputProps={{ 'aria-label': 'Ask Kai' }}
              />
              <IconButton
                type="submit"
                aria-label="Send"
                disabled={busy || !online || !input.trim()}
                sx={{
                  width: 32,
                  height: 32,
                  bgcolor: 'var(--c-main)',
                  color: 'var(--c-onmain)',
                  '&:hover': { bgcolor: 'var(--c-ink)' },
                  '&.Mui-disabled': { bgcolor: 'var(--c-raise)', color: 'var(--c-faint)' },
                }}
              >
                <ArrowUpwardRoundedIcon sx={{ fontSize: 18 }} />
              </IconButton>
            </Box>
            <Typography sx={{ fontSize: 11, color: 'var(--c-faint)', mt: 0.75, px: 0.5 }}>
              {canImport
                ? 'Kai reads only the records you can see. An Excel is saved only after you check it.'
                : 'Kai reads only the records you can see, and changes nothing.'}
            </Typography>
          </Box>
        </Paper>
      </Fade>

      {!open && (
        <Tooltip title="Ask Kai (Ctrl + /)" placement="left">
          <ButtonBase
            onClick={() => setOpen(true)}
            aria-label="Open Kai, the assistant"
            aria-expanded={false}
            sx={{
              position: 'fixed',
              zIndex: (t) => t.zIndex.drawer - 1,
              right: { xs: 14, sm: 24 },
              bottom: { xs: 'calc(72px + env(safe-area-inset-bottom))', sm: 18 },
              height: { xs: 40, sm: 48 },
              pl: { xs: 0, sm: 9 },
              pr: { xs: 0, sm: 2.5 },
              width: { xs: 47, sm: 'auto' },
              borderRadius: '16px',
              color: '#fff',
              background: 'linear-gradient(180deg, #59366a, #3a2146)',
              border: '1px solid #7b568c',
              boxShadow: deepShadow,
              fontFamily: 'inherit',
              '& .kai': { transition: 'transform .22s cubic-bezier(0.22, 1, 0.36, 1)', transformOrigin: '50% 100%' },
              '&:hover .kai': { transform: 'scale(1.06)' },
              '&:focus-visible': { outline: '2px solid var(--c-main)', outlineOffset: 2 },
            }}
          >
            {/* He sits in the button: the body ends at its lower edge, the head rises above it. */}
            <Box className="kai" sx={{ position: 'absolute', left: { xs: 0, sm: 10 }, bottom: 0, borderRadius: '0 0 14px 14px', overflow: 'hidden' }}>
              <KaiFigure height={phone ? 60 : 74} />
            </Box>
            <Box sx={{ display: { xs: 'none', sm: 'block' }, textAlign: 'left' }}>
              <Typography sx={{ fontSize: 14, fontWeight: 600, lineHeight: 1.2, color: 'inherit' }}>Ask Kai</Typography>
              {!online && <Typography sx={{ fontSize: 11, lineHeight: 1.3, color: '#f0c79a' }}>Unavailable</Typography>}
            </Box>
          </ButtonBase>
        </Tooltip>
      )}
    </>
  )
}
