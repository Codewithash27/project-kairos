import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'

import { subscribeReminderRefresh } from '../../reminders/reminder-badge'
import { api } from '../../services/api/client'

/**
 * Reminders that need work now: late ones and today's. Coming days are not counted.
 * Shared by the sidebar badge and the top bar bell so both always show the same number.
 */
export function useReminderCount(enabled: boolean): number {
  const { pathname } = useLocation()
  const [count, setCount] = useState(0)
  const [refresh, setRefresh] = useState(0)

  useEffect(() => subscribeReminderRefresh(() => setRefresh((current) => current + 1)), [])

  useEffect(() => {
    if (!enabled) {
      setCount(0)
      return
    }
    let cancelled = false
    void (async () => {
      try {
        const result = await api.get<{ late: number; today: number }>('/api/v1/leads/due-counts')
        if (!cancelled) setCount(result.data.late + result.data.today)
      } catch {
        if (!cancelled) setCount(0)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [pathname, enabled, refresh])

  return enabled ? count : 0
}
