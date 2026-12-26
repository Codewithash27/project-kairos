import { describe, expect, it } from 'vitest'

import { importSummary } from './import-summary'

const none = { created: 0, skipped: 0, errors: [], repeat_enquiries: [] }

describe('importSummary', () => {
  it('says how many leads were added', () => {
    expect(importSummary({ ...none, created: 1 }, 'Career Coaching')).toBe('**1 lead** added to Career Coaching.')
  })

  it('names the rows left out and the people who asked again', () => {
    const text = importSummary(
      {
        created: 5,
        skipped: 1,
        errors: [{ row: 8, name: 'Nandini R', message: 'Same number as row 4.' }],
        repeat_enquiries: [{ row: 3, lead_number: 'COACH-0018', owner_name: 'Kabir Anand', is_closed: false }],
      },
      'Career Coaching',
    )
    expect(text).toContain('**5 leads** added to Career Coaching.')
    expect(text).toContain('1 person asked again.')
    expect(text).toContain('1 row was left out:\n- Row 8, Nandini R: Same number as row 4.')
  })

  it('cuts a long list', () => {
    const errors = Array.from({ length: 14 }, (_, index) => ({ row: index + 2, message: 'No mobile number.' }))
    const text = importSummary({ ...none, errors }, 'Rooftop Solar')
    expect(text).toContain('No new leads were added to Rooftop Solar.')
    expect(text.match(/^- Row/gm)).toHaveLength(10)
    expect(text).toContain('And 4 more.')
  })
})
