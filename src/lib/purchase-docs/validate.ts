import { ReviewError } from './errors'
import type { ExtractedReceipt } from './types'

export const MAX_FILE_BYTES = 10 * 1024 * 1024

export const ALLOWED_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
] as const

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

/** Valida que el string sea una fecha YYYY-MM-DD real (no 2026-02-31). */
export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false
  const d = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value
}

/**
 * Validaciones previas a la resolución (igual que el Worker):
 * - fecha YYYY-MM-DD y total > 0, si no → needs_review
 * - sin tarjeta visible → 'manual' (el DS se hace a mano)
 */
export function checkReceipt(data: ExtractedReceipt): 'ok' | 'manual' {
  if (!isIsoDate(data.receipt_date) || !(Number(data.total) > 0)) {
    throw new ReviewError(`datos extraídos dudosos (fecha '${data.receipt_date}', total ${data.total})`)
  }
  // Sin moneda explícita no se asume COP: un cobro en USD quedaría por valor de pesos.
  if (!/^[A-Z]{3}$/i.test((data.currency ?? '').trim())) {
    throw new ReviewError('el recibo no indica la moneda: corrígela antes de generar')
  }
  return data.card_shown ? 'ok' : 'manual'
}

/**
 * Esta etapa solo cubre proveedores del exterior: un emisor colombiano (vendor_country = CO)
 * requiere revisión (normalmente emite factura electrónica y no aplica DS).
 */
export function checkForeignVendor(data: Pick<ExtractedReceipt, 'vendor_country' | 'vendor_name'>): void {
  if ((data.vendor_country ?? '').toUpperCase() === 'CO') {
    throw new ReviewError(
      `'${data.vendor_name}' parece ser un proveedor colombiano: esta etapa solo genera DS para proveedores del exterior`
    )
  }
}

/** Normaliza los últimos 4 dígitos de una tarjeta ('**** 4613' → '4613'); '' si no hay 4 dígitos. */
export function cardLast4(value: string | null | undefined): string {
  const digits = (value ?? '').replace(/\D/g, '').slice(-4)
  return digits.length === 4 ? digits : ''
}
