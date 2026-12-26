import { describe, expect, it } from 'vitest'

import { CUSTOM_STEP, DEFAULT_FOLLOWUP_PLAN, nextCall } from './plan'

describe('nextCall', () => {
  it('waits the days of the finished step', () => {
    expect(nextCall(DEFAULT_FOLLOWUP_PLAN, 'Day 1')).toEqual({ days: 2, step: 'Day 3' })
  })
  it('has nothing after the last step', () => {
    expect(nextCall(DEFAULT_FOLLOWUP_PLAN, '3-month review')).toBeNull()
  })
  it('suggests a week for a call outside the plan', () => {
    expect(nextCall(DEFAULT_FOLLOWUP_PLAN, 'Custom')).toEqual({ days: 7, step: CUSTOM_STEP })
  })
})
