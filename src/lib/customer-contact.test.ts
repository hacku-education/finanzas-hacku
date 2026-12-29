import { describe, it, expect } from 'vitest'
import {
  isValidEmail,
  isValidPhone,
  validateCollectionsContact,
  trimCollectionsContact,
  validateBillingEmail,
} from './customer-contact'

describe('isValidEmail', () => {
  // TC-008
  it.each(['ana', 'ana@', '@dominio.com', 'ana@dominio', 'ana dominio.com'])(
    'rejects %s',
    (email) => {
      expect(isValidEmail(email)).toBe(false)
    }
  )

  // TC-009
  it.each(['ana@dominio.co', 'ana.perez+cobros@empresa.com.mx'])('accepts %s', (email) => {
    expect(isValidEmail(email)).toBe(true)
  })
})

describe('isValidPhone', () => {
  // TC-010
  it.each(['123456', '+57 12-34'])('rejects %s (< 7 digits)', (phone) => {
    expect(isValidPhone(phone)).toBe(false)
  })

  // TC-011
  it('rejects 16 digits', () => {
    expect(isValidPhone('1234567890123456')).toBe(false)
  })

  // TC-012
  it.each(['1234567', '123456789012345'])('accepts exactly 7/15 digits: %s', (phone) => {
    expect(isValidPhone(phone)).toBe(true)
  })

  // TC-013
  it('accepts +, spaces, dashes and parentheses', () => {
    expect(isValidPhone('+57 (300) 123-4567')).toBe(true)
  })

  // TC-014 (Guardian: dots are accepted; letters are not)
  it('accepts dots', () => {
    expect(isValidPhone('300.123.4567')).toBe(true)
  })
  it.each(['300-ABC-4567', '300_123_4567'])('rejects letters/underscore: %s', (phone) => {
    expect(isValidPhone(phone)).toBe(false)
  })
})

describe('validateCollectionsContact', () => {
  const valid = {
    contacto_cobranza_nombre: 'Ana Pérez',
    contacto_cobranza_email: 'ana@dominio.co',
    contacto_cobranza_celular: '+57 300 123 4567',
  }

  // TC-001, TC-002, TC-003, TC-004
  it('requires all 3 fields independently', () => {
    expect(validateCollectionsContact({ ...valid, contacto_cobranza_nombre: '' })).toEqual({
      contacto_cobranza_nombre: 'Requerido',
    })
    expect(validateCollectionsContact({ ...valid, contacto_cobranza_email: '' })).toEqual({
      contacto_cobranza_email: 'Requerido',
    })
    expect(validateCollectionsContact({ ...valid, contacto_cobranza_celular: '' })).toEqual({
      contacto_cobranza_celular: 'Requerido',
    })
    const allMissing = validateCollectionsContact({
      contacto_cobranza_nombre: '',
      contacto_cobranza_email: '',
      contacto_cobranza_celular: '',
    })
    expect(Object.keys(allMissing).sort()).toEqual(
      ['contacto_cobranza_celular', 'contacto_cobranza_email', 'contacto_cobranza_nombre'].sort()
    )
  })

  // TC-021 — Guardian: whitespace-only counts as empty
  it('treats whitespace-only as empty', () => {
    const errors = validateCollectionsContact({ ...valid, contacto_cobranza_nombre: '   ' })
    expect(errors.contacto_cobranza_nombre).toBe('Requerido')
  })

  it('passes with all 3 valid', () => {
    expect(validateCollectionsContact(valid)).toEqual({})
  })

  it('accepts several collections emails separated by comma, semicolon or space', () => {
    for (const emails of ['a@x.pe, b@x.pe', 'a@x.pe;b@x.pe', 'a@x.pe b@x.pe c@x.pe']) {
      expect(validateCollectionsContact({ ...valid, contacto_cobranza_email: emails })).toEqual({})
    }
  })

  it('names the invalid addresses in a list', () => {
    expect(validateCollectionsContact({ ...valid, contacto_cobranza_email: 'a@x.pe, fidel.berrios, b@x' })).toEqual({
      contacto_cobranza_email: 'Correo inválido: fidel.berrios, b@x',
    })
  })
})

describe('trimCollectionsContact', () => {
  // TC-015
  it('trims only the outer edges, keeps internal content as typed', () => {
    const result = trimCollectionsContact({
      contacto_cobranza_nombre: '  Ana Pérez  ',
      contacto_cobranza_email: '  ana@dominio.co ',
      contacto_cobranza_celular: '  +57 300 123 4567  ',
    })
    expect(result.contacto_cobranza_celular).toBe('+57 300 123 4567')
    expect(result.contacto_cobranza_nombre).toBe('Ana Pérez')
    expect(result.contacto_cobranza_email).toBe('ana@dominio.co')
  })

  it('stores several collections emails as "a, b"', () => {
    const result = trimCollectionsContact({ contacto_cobranza_email: ' a@x.pe  b@x.pe;c@x.pe, ' })
    expect(result.contacto_cobranza_email).toBe('a@x.pe, b@x.pe, c@x.pe')
  })
})

describe('validateBillingEmail', () => {
  // TC-026, TC-027
  it('rejects an invalid email regardless of "required"', () => {
    expect(validateBillingEmail('ana@dominio', true)).toBe('Correo inválido')
    expect(validateBillingEmail('ana@', false)).toBe('Correo inválido')
  })

  // TC-028
  it('allows empty when not required', () => {
    expect(validateBillingEmail('', false)).toBeNull()
    expect(validateBillingEmail(null, false)).toBeNull()
  })

  it('requires a value when required', () => {
    expect(validateBillingEmail('', true)).toBe('Requerido')
  })

  it('accepts a valid email', () => {
    expect(validateBillingEmail('ana@dominio.co', true)).toBeNull()
  })
})
