import { useCallback, useRef, useState } from 'react'

import { api } from '../services/api/client'
import { ApiError } from '../services/api/errors'
import type { Lead } from './types'

/**
 * The lead shown in the side panel. It is kept apart from the list, because a saved change
 * (a new date, a new status) can move the lead to another page of the list.
 */
export function useOpenLead() {
  const [lead, setLead] = useState<Lead | null>(null)
  const openId = useRef<string | null>(null)

  const open = useCallback((next: Lead) => {
    openId.current = next.id
    setLead(next)
  }, [])

  const close = useCallback(() => {
    openId.current = null
    setLead(null)
  }, [])

  const refresh = useCallback(async () => {
    const id = openId.current
    if (!id) return
    try {
      const result = await api.get<Lead>(`/api/v1/leads/${id}`)
      if (openId.current === id) setLead(result.data)
    } catch (error) {
      // Given to someone else or deleted: the panel has nothing to show any more.
      if (openId.current === id && error instanceof ApiError && error.status === 404) close()
    }
  }, [close])

  return { lead, open, close, refresh }
}
