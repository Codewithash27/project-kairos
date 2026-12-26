import CheckRoundedIcon from '@mui/icons-material/CheckRounded'
import CloseRoundedIcon from '@mui/icons-material/CloseRounded'
import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined'
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  MenuItem,
  TextField,
  Typography,
  useMediaQuery,
} from '@mui/material'
import { useTheme } from '@mui/material/styles'
import { useEffect, useMemo, useState } from 'react'

import { ApiError } from '../../services/api/errors'
import { api, apiBlob } from '../../services/api/client'
import { renderWhatsAppMessage, waNumber } from '../../templates/message'
import { DEFAULT_TEMPLATE_COLOR, useTemplateImage } from '../../templates/preview'

interface TemplateItem {
  id: string
  title: string
  template_type: string
  message: string
  color: string
  has_image: boolean
}

interface SendLead {
  full_name: string
  mobile: string
}

function TemplateChoice({
  item,
  selected,
  onSelect,
}: {
  item: TemplateItem
  selected: boolean
  onSelect: () => void
}) {
  const imageUrl = useTemplateImage(item.has_image ? item.id : null)
  const accent = item.color || DEFAULT_TEMPLATE_COLOR
  return (
    <Box
      component="button"
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      sx={{
        position: 'relative',
        p: 0,
        overflow: 'hidden',
        textAlign: 'left',
        cursor: 'pointer',
        borderRadius: '16px',
        bgcolor: 'var(--c-raise)',
        opacity: selected ? 1 : 0.55,
        border: `4px solid ${selected ? accent : 'var(--c-ink)'}`,
        boxShadow: selected ? `0 0 0 4px ${accent}` : 'none',
      }}
    >
      <Typography noWrap fontWeight={700} sx={{ px: 1.25, py: 0.9, pr: 5, bgcolor: accent, color: 'var(--c-onmain)', fontSize: 14 }}>
        {item.title}
      </Typography>
      {selected ? (
        <Box
          sx={{
            position: 'absolute',
            top: 8,
            right: 8,
            width: 26,
            height: 26,
            borderRadius: '50%',
            display: 'grid',
            placeItems: 'center',
            bgcolor: 'var(--c-raise)',
            color: accent,
          }}
        >
          <CheckRoundedIcon sx={{ fontSize: 18 }} />
        </Box>
      ) : null}
      {imageUrl ? (
        <Box component="img" src={imageUrl} alt="" sx={{ width: '100%', height: 132, objectFit: 'cover', display: 'block' }} />
      ) : (
        <Box sx={{ height: 132, display: 'grid', placeItems: 'center', color: accent, bgcolor: 'var(--c-hover)' }}>
          <ImageOutlinedIcon />
        </Box>
      )}
    </Box>
  )
}

function imageFilename(blob: Blob, title: string) {
  const safe = title.replace(/[^\w.-]+/g, '-').replace(/^-|-$/g, '') || 'template'
  if (blob.type === 'image/png') return `${safe}.png`
  if (blob.type === 'image/webp') return `${safe}.webp`
  return `${safe}.jpg`
}

export function SendTemplateDialog({
  lead,
  open,
  onClose,
}: {
  lead: SendLead | null
  open: boolean
  onClose: () => void
}) {
  const theme = useTheme()
  const phone = useMediaQuery(theme.breakpoints.down('md'))
  const [items, setItems] = useState<TemplateItem[]>([])
  const [loading, setLoading] = useState(false)
  const [templateType, setTemplateType] = useState('')
  const [templateId, setTemplateId] = useState('')
  const [imageBlob, setImageBlob] = useState<Blob | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setError('')
    setLoading(true)
    void api
      .get<{ items: TemplateItem[] }>('/api/v1/message-templates')
      .then((result) => {
        if (cancelled) return
        setItems(result.data.items)
        setTemplateType('')
        setTemplateId('')
      })
      .catch((requestError: unknown) => {
        if (!cancelled) {
          setError(requestError instanceof ApiError ? requestError.message : 'Could not load templates.')
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open])

  const typeOptions = useMemo(() => {
    const names = items.map((item) => item.template_type).filter(Boolean)
    return Array.from(new Set(names)).sort((a, b) => {
      if (a === 'General') return -1
      if (b === 'General') return 1
      return a.localeCompare(b)
    })
  }, [items])
  const visibleItems = useMemo(
    () => (templateType ? items.filter((item) => item.template_type === templateType) : []),
    [items, templateType],
  )
  const selected = useMemo(
    () => visibleItems.find((item) => item.id === templateId) ?? null,
    [visibleItems, templateId],
  )

  useEffect(() => {
    if (!open || !selected?.has_image) {
      setImageBlob(null)
      return
    }
    let active = true
    void apiBlob(`/api/v1/message-templates/${selected.id}/image`)
      .then((blob) => {
        if (active) setImageBlob(blob)
      })
      .catch(() => {
        if (active) setImageBlob(null)
      })
    return () => {
      active = false
    }
  }, [open, selected])

  const canSharePicture = phone && Boolean(selected?.has_image) && typeof navigator.share === 'function'
  const preview = selected ? renderWhatsAppMessage(selected.message, lead?.full_name) : ''

  /** Straight into this lead's own chat, so the message cannot go to the wrong person. */
  function openLeadChat() {
    if (!selected || !lead) return
    window.open(
      `https://wa.me/${waNumber(lead.mobile)}?text=${encodeURIComponent(preview)}`,
      '_blank',
      'noopener,noreferrer',
    )
    onClose()
  }

  /** For a lead whose saved number is not on WhatsApp, and for sending the picture from a phone. */
  async function chooseChat() {
    if (!selected || !lead) return
    setBusy(true)
    setError('')
    try {
      if (phone && typeof navigator.share === 'function') {
        const payload: ShareData = { title: selected.title, text: preview }
        if (imageBlob && navigator.canShare) {
          const file = new File([imageBlob], imageFilename(imageBlob, selected.title), {
            type: imageBlob.type || 'image/jpeg',
          })
          if (navigator.canShare({ files: [file] })) payload.files = [file]
        }
        await navigator.share(payload)
        onClose()
        return
      }
      window.open(`https://wa.me/?text=${encodeURIComponent(preview)}`, '_blank', 'noopener,noreferrer')
    } catch (shareError) {
      if (shareError instanceof DOMException && shareError.name === 'AbortError') return
      setError('Could not open WhatsApp.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open={open}
      onClose={busy ? undefined : onClose}
      fullScreen={phone}
      fullWidth
      maxWidth="md"
      scroll="paper"
      PaperProps={{ sx: { overflow: 'hidden' } }}
    >
      <DialogTitle
        sx={{
          flexShrink: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          pr: 1.5,
        }}
      >
        Send template
        <IconButton aria-label="Close" onClick={onClose} disabled={busy} edge="end">
          <CloseRoundedIcon />
        </IconButton>
      </DialogTitle>
      {loading || items.length === 0 ? null : (
        <Box sx={{ px: 3, pt: 1, pb: 1, flexShrink: 0 }}>
          <TextField
            select
            label="Type"
            value={templateType}
            onChange={(event) => {
              setTemplateType(event.target.value)
              setTemplateId('')
            }}
            sx={{ width: phone ? '100%' : 360, maxWidth: '100%' }}
          >
            <MenuItem value="">Choose a type</MenuItem>
            {typeOptions.map((item) => (
              <MenuItem key={item} value={item}>
                {item}
              </MenuItem>
            ))}
          </TextField>
        </Box>
      )}
      <DialogContent sx={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto', '&&': { pt: 1.5 } }}>
        {error ? (
          <Typography color="error" variant="body2" sx={{ mb: 1.5 }}>
            {error}
          </Typography>
        ) : null}
        {loading ? null : items.length === 0 ? (
          <Typography color="text.secondary">Add a template first, from the Templates menu.</Typography>
        ) : !templateType ? (
          <Typography color="text.secondary">Choose a type to see its templates.</Typography>
        ) : visibleItems.length === 0 ? (
          <Typography color="text.secondary">No templates of this type yet.</Typography>
        ) : (
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: '1fr 1fr', sm: 'repeat(3, minmax(0, 1fr))' },
              gap: 2.5,
              p: 1,
            }}
          >
            {visibleItems.map((item) => (
              <TemplateChoice
                key={item.id}
                item={item}
                selected={item.id === templateId}
                onSelect={() => setTemplateId(item.id)}
              />
            ))}
          </Box>
        )}
      </DialogContent>
      {selected?.has_image ? (
        <Typography variant="caption" color="text.secondary" sx={{ px: 3, pt: 1 }}>
          {canSharePicture
            ? 'Opening the chat sends only the text. Use “Share with picture” to include the picture.'
            : 'Only the text is filled in. Add the picture inside WhatsApp.'}
        </Typography>
      ) : null}
      <DialogActions sx={{ flexShrink: 0 }}>
        <Button onClick={() => void chooseChat()} disabled={busy || !selected}>
          {canSharePicture ? 'Share with picture' : 'Choose another chat'}
        </Button>
        <Button variant="contained" onClick={openLeadChat} disabled={busy || !selected || !lead?.mobile}>
          Open {lead?.full_name.split(' ')[0]}’s chat
        </Button>
      </DialogActions>
    </Dialog>
  )
}
