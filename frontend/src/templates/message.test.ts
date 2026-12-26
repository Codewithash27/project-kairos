import { describe, expect, it } from 'vitest'

import { renderWhatsAppMessage, waNumber } from './message'

describe('WhatsApp message', () => {
  it('puts the lead name in the text', () => {
    expect(renderWhatsAppMessage('Hi {name}, thank you.', 'Asha Kale')).toBe('Hi Asha Kale, thank you.')
    expect(renderWhatsAppMessage('Hi {name}, thank you.')).toBe('Hi, thank you.')
  })
  it('adds the country code to a 10 digit number only', () => {
    expect(waNumber('55501 00001')).toBe('915550100001')
    expect(waNumber('+91 5550100001')).toBe('915550100001')
  })
})
