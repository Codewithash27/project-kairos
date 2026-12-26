export type FollowupPlanStep = {
  /** Display name, e.g. "Day 3" */
  label: string
  /** Days to wait AFTER completing this step before the next reminder */
  gapDays: number
}

export const CUSTOM_STEP = 'Custom'
/** Wait after a call that was not part of the plan. */
const CUSTOM_GAP_DAYS = 7

/** Used until the business's own plan is loaded: after Day 1 wait 2 days → Day 3, then 4 → Day 7, etc. */
export const DEFAULT_FOLLOWUP_PLAN: FollowupPlanStep[] = [
  { label: 'Day 1', gapDays: 2 },
  { label: 'Day 3', gapDays: 4 },
  { label: 'Day 7', gapDays: 14 },
  { label: 'Day 21', gapDays: 69 },
  { label: '3-month review', gapDays: 90 },
]

/** What the plan says after a finished call: how long to wait and which step comes then. Null after the last step. */
export function nextCall(steps: FollowupPlanStep[], current: string): { days: number; step: string } | null {
  const index = steps.findIndex((step) => step.label === current)
  if (index < 0) return { days: CUSTOM_GAP_DAYS, step: CUSTOM_STEP }
  const next = steps[index + 1]
  return next ? { days: steps[index].gapDays, step: next.label } : null
}
