import { expect, it } from 'vitest'

import { timeAgo } from './time-ago'

it('says how long ago in words, and the date after a day', () => {
  const now = Date.parse('2026-12-26T12:00:00Z')
  const before = (minutes: number) => new Date(now - minutes * 60_000).toISOString()
  expect(timeAgo(before(0), now)).toBe('Just now')
  // The clock of this computer may be a little behind the server.
  expect(timeAgo(before(-2), now)).toBe('Just now')
  expect(timeAgo(before(59), now)).toBe('59 min ago')
  expect(timeAgo(before(125), now)).toBe('2 h ago')
  expect(timeAgo(before(60 * 48), now)).toContain('24 Dec')
})
