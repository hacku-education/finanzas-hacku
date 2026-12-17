import { describe, it, expect } from 'vitest'
import { alegraInvoiceNumber, isResolutionText, incomeDocRef } from './alegra-invoice-number'

const RESOLUTION =
  'Autorización de numeración de facturación N° 18764111126657 de 2026-06-12 Modalidad Factura Electrónica Desde N° FVE2715 hasta FVE10000 con vigencia hasta 2027-06-12'

describe('alegraInvoiceNumber', () => {
  it('uses fullNumber, never the resolution text', () => {
    expect(alegraInvoiceNumber({ fullNumber: 'FVE3470', prefix: 'FVE', number: '3470', text: RESOLUTION })).toBe('FVE3470')
  })
  it('falls back to prefix + number', () => {
    expect(alegraInvoiceNumber({ prefix: 'FVE', number: 3470, text: RESOLUTION })).toBe('FVE3470')
  })
  it('returns null when Alegra sends only the resolution text', () => {
    expect(alegraInvoiceNumber({ text: RESOLUTION })).toBeNull()
    expect(alegraInvoiceNumber(null)).toBeNull()
  })
})

describe('incomeDocRef', () => {
  it('uses the real invoice number', () => {
    expect(incomeDocRef({ alegra_numero_factura: 'FVE3470', alegra_invoice_id: '2146' })).toBe('FVE3470')
  })
  it('ignores the resolution text stored by older rows and uses the Alegra id', () => {
    expect(isResolutionText(RESOLUTION)).toBe(true)
    expect(incomeDocRef({ alegra_numero_factura: RESOLUTION, alegra_invoice_id: '2146' })).toBe('Alegra-2146')
  })
  it('two different invoices of the same resolution never share a reference', () => {
    const a = incomeDocRef({ alegra_numero_factura: RESOLUTION, alegra_invoice_id: '2146' })
    const b = incomeDocRef({ alegra_numero_factura: RESOLUTION, alegra_invoice_id: '2147' })
    expect(a).not.toBe(b)
  })
  it('returns null for requests with no Alegra invoice (MEX/LLC/BRA)', () => {
    expect(incomeDocRef({ alegra_numero_factura: null, alegra_invoice_id: null })).toBeNull()
  })
})
