import { describe, it, expect } from 'vitest'
import { formatPhoneWithDialCode, splitPhone, normalizeCollectionsPhone, formatFechaInicio } from './customer-billing-terms'

describe('collections phone with dial code (spec 007)', () => {
  // TC-012/TC-013: dial code, one space, digits only — what the WhatsApp bot needs.
  it.each([
    ['+57', '300 123 4567', '+57 3001234567'],
    ['+52', '(55) 1234-5678', '+52 5512345678'],
    ['+52', ' 55 1234 5678 ', '+52 5512345678'],
  ])('%s + %s → %s', (dial, number, expected) => {
    expect(formatPhoneWithDialCode(dial, number)).toBe(expected)
  })

  // TC-015/TC-016: stored values split back for the form; legacy ones get the sociedad's code.
  it('splits stored phones and falls back for legacy values without a dial code', () => {
    expect(splitPhone('+57 3004816843', '+52')).toEqual({ dialCode: '+57', number: '3004816843' })
    expect(splitPhone('+1809 5551234', '+57')).toEqual({ dialCode: '+1809', number: '5551234' })
    expect(splitPhone('3193613965', '+57')).toEqual({ dialCode: '+57', number: '3193613965' })
    expect(normalizeCollectionsPhone('3193613965')).toBe('3193613965')
  })

  // TC-018/TC-019: "Mmm/AA" in English, from a calendar date (no timezone shift).
  it('formats the Customer List start date', () => {
    expect(formatFechaInicio('2026-12-05')).toBe('Dec/26')
    expect(formatFechaInicio('2027-01-15')).toBe('Jan/27')
  })
})
