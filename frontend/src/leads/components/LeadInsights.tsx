import { useEffect, useState } from 'react'

import { api } from '../../services/api/client'

/** Real lead counts per status for one project. */
export type StatusCounts = { total: number; byStatus: Record<string, number>; waiting: number }

export function useLeadStatusCounts(projectId: string, refreshKey: unknown): StatusCounts | null {
  const [counts, setCounts] = useState<StatusCounts | null>(null)

  useEffect(() => {
    if (!projectId) {
      setCounts(null)
      return
    }
    let cancelled = false
    api
      .get<{ total: number; by_status: Record<string, number>; waiting: number }>(`/api/v1/leads/status-counts?project_id=${projectId}`)
      .then((result) => {
        if (!cancelled) setCounts({ total: result.data.total, byStatus: result.data.by_status, waiting: result.data.waiting })
      })
      .catch(() => {
        if (!cancelled) setCounts(null)
      })
    return () => {
      cancelled = true
    }
  }, [projectId, refreshKey])

  return counts
}
