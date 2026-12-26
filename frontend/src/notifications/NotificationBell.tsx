import AutorenewRoundedIcon from '@mui/icons-material/AutorenewRounded'
import EventOutlinedIcon from '@mui/icons-material/EventOutlined'
import HourglassEmptyRoundedIcon from '@mui/icons-material/HourglassEmptyRounded'
import NotificationsNoneRoundedIcon from '@mui/icons-material/NotificationsNoneRounded'
import PersonAddAltOutlinedIcon from '@mui/icons-material/PersonAddAltOutlined'
import PhoneMissedOutlinedIcon from '@mui/icons-material/PhoneMissedOutlined'
import SwapHorizRoundedIcon from '@mui/icons-material/SwapHorizRounded'
import { Badge, Box, ButtonBase, IconButton, Popover, Tooltip, Typography } from '@mui/material'
import type { SvgIconComponent } from '@mui/icons-material'
import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'

import { api } from '../services/api/client'
import { timeAgo } from './time-ago'

type Notification = {
  id: string
  kind: string
  text: string
  lead_id: string | null
  created_at: string
  is_read: boolean
}
type NotificationList = { unread: number; items: Notification[] }

const EVERY_MS = 60_000
const ICONS: Record<string, SvgIconComponent> = {
  new_lead: PersonAddAltOutlinedIcon,
  moved: SwapHorizRoundedIcon,
  asked_again: AutorenewRoundedIcon,
  waiting: HourglassEmptyRoundedIcon,
  late_call: PhoneMissedOutlinedIcon,
}
const rowSx = {
  display: 'flex',
  width: '100%',
  gap: 1.25,
  px: 2,
  py: 1.25,
  alignItems: 'flex-start',
  justifyContent: 'flex-start',
  textAlign: 'left',
  fontFamily: 'inherit',
  '&:hover': { bgcolor: 'var(--c-hover)' },
  '&:focus-visible': { outline: '2px solid var(--c-main)', outlineOffset: -2 },
} as const

/** The bell in the top bar: messages about leads, and the way to the calls that are due. */
export function NotificationBell({ dueCount, showReminders }: { dueCount: number; showReminders: boolean }) {
  const navigate = useNavigate()
  const [list, setList] = useState<NotificationList>({ unread: 0, items: [] })
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)

  const load = useCallback(async () => {
    try {
      setList((await api.get<NotificationList>('/api/v1/notifications')).data)
    } catch {
      // Keep the last list. The next round tries again.
    }
  }, [])

  useEffect(() => {
    void load()
    const loadIfSeen = () => {
      if (!document.hidden) void load()
    }
    const timer = window.setInterval(loadIfSeen, EVERY_MS)
    document.addEventListener('visibilitychange', loadIfSeen)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', loadIfSeen)
    }
  }, [load])

  function open(target: HTMLElement) {
    setAnchor(target)
    if (list.unread === 0) return
    // The dots stay until the list is loaded again, so it is clear what is new.
    setList((current) => ({ ...current, unread: 0 }))
    api.post('/api/v1/notifications/read').catch(() => undefined)
  }

  function go(path: string) {
    setAnchor(null)
    navigate(path)
  }

  return (
    <>
      <Tooltip title="Notifications">
        <IconButton
          aria-label={list.unread ? `Notifications, ${list.unread} new` : 'Notifications'}
          aria-haspopup="dialog"
          aria-expanded={anchor ? true : undefined}
          onClick={(event) => open(event.currentTarget)}
          sx={{ width: 40, height: 40, border: '1px solid var(--c-line)', borderRadius: '12px', bgcolor: 'var(--c-field)' }}
        >
          <Badge
            badgeContent={list.unread}
            max={99}
            sx={{ '& .MuiBadge-badge': { bgcolor: 'var(--c-late)', color: 'var(--c-onmain)', fontSize: 10, height: 16, minWidth: 16, px: 0.5 } }}
          >
            <NotificationsNoneRoundedIcon sx={{ fontSize: 19 }} />
          </Badge>
        </IconButton>
      </Tooltip>
      <Popover
        open={Boolean(anchor)}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{
          paper: {
            role: 'dialog',
            'aria-label': 'Notifications',
            sx: { width: 360, maxWidth: 'calc(100vw - 24px)', maxHeight: 'min(520px, 75dvh)', mt: 0.75 },
          },
        }}
      >
        <Typography sx={{ px: 2, pt: 1.5, pb: 1, fontWeight: 600, fontSize: 14.5 }}>Notifications</Typography>
        {showReminders && dueCount > 0 ? (
          <ButtonBase sx={{ ...rowSx, borderTop: '1px solid var(--c-line)' }} onClick={() => go('/app/reminders')}>
            <EventOutlinedIcon sx={{ fontSize: 19, mt: '1px', color: 'var(--c-late)' }} />
            <Typography sx={{ fontSize: 13.5 }}>
              {dueCount} {dueCount === 1 ? 'follow-up is' : 'follow-ups are'} late or due today
            </Typography>
          </ButtonBase>
        ) : null}
        {list.items.map((item) => {
          const Icon = ICONS[item.kind] ?? NotificationsNoneRoundedIcon
          const path = item.lead_id
            ? `/app/leads?open=${item.lead_id}`
            : item.kind === 'late_call'
              ? '/app/reminders'
              : '/app/leads'
          return (
            <ButtonBase key={item.id} sx={{ ...rowSx, borderTop: '1px solid var(--c-line)' }} onClick={() => go(path)}>
              <Icon sx={{ fontSize: 19, mt: '1px', color: 'text.secondary' }} />
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Typography sx={{ fontSize: 13.5, fontWeight: item.is_read ? 400 : 600, overflowWrap: 'anywhere' }}>
                  {item.text}
                </Typography>
                <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{timeAgo(item.created_at)}</Typography>
              </Box>
              {item.is_read ? null : (
                <Box
                  role="img"
                  aria-label="New"
                  sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: 'var(--c-main)', mt: 0.75, flexShrink: 0 }}
                />
              )}
            </ButtonBase>
          )
        })}
        {list.items.length === 0 ? (
          <Typography sx={{ px: 2, py: 2, fontSize: 13.5, color: 'text.secondary', borderTop: '1px solid var(--c-line)' }}>
            New leads and leads given to you show up here.
          </Typography>
        ) : null}
      </Popover>
    </>
  )
}
