import { describe, it, expect } from 'vitest'
import { shouldSendRequestToAlegra, isRealAlegraContactId } from './alegra-request-routing'

describe('shouldSendRequestToAlegra (spec 006, TC-015)', () => {
  // The rule does not depend on whether the customer is new: only on sociedad,
  // payment link and having a real Alegra contact.
  const cases: Array<[string, boolean, string, boolean]> = [
    ['hackÜ SAS', false, '123', true],
    ['hackÜ SAS', true, '123', false],
    ['hackÜ SAS', false, 'nuevo', false],
    ['hackÜ SAS', true, 'nuevo', false],
    ['hackÜ SAS', false, '', false],
    ['hackÜ SAS', false, 'manual', false],
    ['hackÜ LLC', false, '123', false],
    ['hackÜ MEX', false, 'local-3', false],
  ]
  it.each(cases)('%s, payment link=%s, client=%s → %s', (sociedad, generarLinkPago, alegraClientId, expected) => {
    expect(shouldSendRequestToAlegra({ sociedad, generarLinkPago, alegraClientId })).toBe(expected)
  })

  it('treats local search ids and empty values as placeholders', () => {
    expect(isRealAlegraContactId('local-0')).toBe(false)
    expect(isRealAlegraContactId('  ')).toBe(false)
    expect(isRealAlegraContactId(null)).toBe(false)
    expect(isRealAlegraContactId('8812')).toBe(true)
  })
})
