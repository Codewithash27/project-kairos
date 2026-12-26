import { useEffect, useState } from 'react'

import { api } from '../services/api/client'

export type Assignee = { id: string; full_name: string; is_away?: boolean }

/** Salespeople a lead can be given to. Empty for people who may not assign leads. */
export function useAssignees(enabled: boolean): Assignee[] {
  const [people, setPeople] = useState<Assignee[]>([])
  useEffect(() => {
    if (!enabled) return
    let active = true
    api
      .get<{ items: Assignee[] }>('/api/v1/leads/assignees')
      .then((result) => {
        if (active) setPeople(result.data.items)
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [enabled])
  return enabled ? people : []
}
