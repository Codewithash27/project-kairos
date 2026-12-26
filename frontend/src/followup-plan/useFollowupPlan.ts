import { useCallback, useEffect, useState } from 'react'

import { api } from '../services/api/client'
import { DEFAULT_FOLLOWUP_PLAN, FollowupPlanStep } from './plan'

type PlanData = { steps: { label: string; gap_days: number }[]; is_default: boolean; can_edit: boolean }

function fromApi(data: PlanData): FollowupPlanStep[] {
  return data.steps.map((step) => ({ label: step.label, gapDays: step.gap_days }))
}

/** The business's follow-up plan. It is saved on the server, so the whole team works with the same days. */
export function useFollowupPlan() {
  const [plan, setPlan] = useState<FollowupPlanStep[]>(DEFAULT_FOLLOWUP_PLAN)
  const [canEdit, setCanEdit] = useState(false)

  useEffect(() => {
    let active = true
    api
      .get<PlanData>('/api/v1/followup-plan')
      .then((result) => {
        if (!active) return
        setPlan(fromApi(result.data))
        setCanEdit(result.data.can_edit)
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [])

  const save = useCallback(async (steps: FollowupPlanStep[]) => {
    const result = await api.put<PlanData>('/api/v1/followup-plan', {
      steps: steps.map((step) => ({ label: step.label.trim(), gap_days: step.gapDays })),
    })
    setPlan(fromApi(result.data))
  }, [])

  return { plan, canEdit, save }
}
