import { describe, expect, it } from 'vitest'

import { daysFromToday, followWhen } from './lead-dates'

const now = new Date(2026, 11, 25, 15, 0)

describe('daysFromToday', () => {
  it('moves a very late reminder to tomorrow and keeps its time', () => {
    const late = new Date(2026, 11, 17, 16, 45).toISOString()
    const next = new Date(daysFromToday(1, late, now))
    expect([next.getDate(), next.getHours(), next.getMinutes()]).toEqual([26, 16, 45])
    expect(followWhen(next.toISOString(), now)).toBe('u')
  })
  it('uses 10:30 when there was no reminder', () => {
    const next = new Date(daysFromToday(2, null, now))
    expect([next.getDate(), next.getHours(), next.getMinutes()]).toEqual([27, 10, 30])
  })
})
