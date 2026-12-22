/**
 * Pure helpers for the customer billing terms added in spec 007: payment
 * days, usual currency, start date for the Customer List, and the collections
 * phone with its country dial code (WhatsApp needs it, e.g. "+57 3004816843").
 *
 * Shared between UI (form) and server actions (final validation/normalization).
 */

import { SOCIEDAD_CURRENCY_MAP } from '@/lib/constants'

export const DIAL_CODES: Array<{ code: string; country: string }> = [
  { code: '+57', country: 'Colombia' },
  { code: '+52', country: 'México' },
  { code: '+1', country: 'EE. UU.' },
  { code: '+51', country: 'Perú' },
  { code: '+55', country: 'Brasil' },
  { code: '+593', country: 'Ecuador' },
  { code: '+503', country: 'El Salvador' },
  { code: '+502', country: 'Guatemala' },
  { code: '+56', country: 'Chile' },
  { code: '+54', country: 'Argentina' },
  { code: '+58', country: 'Venezuela' },
  { code: '+506', country: 'Costa Rica' },
  { code: '+507', country: 'Panamá' },
  { code: '+1809', country: 'Rep. Dominicana' },
  { code: '+34', country: 'España' },
]

const SOCIEDAD_DIAL_CODE: Record<string, string> = {
  'hackÜ SAS': '+57',
  'hackÜ MEX': '+52',
  'hackÜ LLC': '+1',
  'hackÜ PER': '+51',
  'hackÜ BRA': '+55',
}

export function defaultDialCodeForSociedad(sociedad: string | null | undefined): string {
  return SOCIEDAD_DIAL_CODE[sociedad ?? ''] ?? '+57'
}

/** "+57 3001234567": dial code, one space, digits only. */
export function formatPhoneWithDialCode(dialCode: string, number: string): string {
  const digits = number.replace(/\D/g, '')
  if (!digits) return ''
  return `${dialCode} ${digits}`
}

/**
 * Splits a stored phone into dial code + number for the form. Values without
 * a known dial code (legacy, e.g. "3193613965") get `fallbackDialCode`.
 * Longest code first so "+1809" wins over "+1".
 */
export function splitPhone(value: string | null | undefined, fallbackDialCode: string): { dialCode: string; number: string } {
  const trimmed = (value ?? '').trim()
  if (trimmed.startsWith('+')) {
    const compact = '+' + trimmed.slice(1).replace(/\D/g, '')
    const match = [...DIAL_CODES]
      .sort((a, b) => b.code.length - a.code.length)
      .find((d) => compact.startsWith(d.code))
    if (match) return { dialCode: match.code, number: compact.slice(match.code.length) }
  }
  return { dialCode: fallbackDialCode, number: trimmed.replace(/\D/g, '') }
}

/**
 * Server-side normalization: a phone that already has a dial code is stored
 * as "+<code> <digits>"; legacy values without "+" are left untouched.
 */
export function normalizeCollectionsPhone(value: string | null | undefined): string | null | undefined {
  if (typeof value !== 'string') return value
  const trimmed = value.trim()
  if (!trimmed.startsWith('+')) return trimmed
  const { dialCode, number } = splitPhone(trimmed, '')
  return dialCode ? formatPhoneWithDialCode(dialCode, number) : trimmed
}

export const MAX_DIAS_PAGO = 365

/** Required whole number of days, 0–365. Returns the error message or null. */
export function validateDiasPago(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return 'Requerido'
  const n = typeof value === 'number' ? value : Number(String(value).trim())
  if (!Number.isInteger(n) || n < 0 || n > MAX_DIAS_PAGO) return `Debe ser un número entero entre 0 y ${MAX_DIAS_PAGO}`
  return null
}

/** Usual currency of a customer from its sociedad; null without a known sociedad. */
export function currencyForSociedad(sociedad: string | null | undefined): string | null {
  return (SOCIEDAD_CURRENCY_MAP as Record<string, string>)[sociedad ?? ''] ?? null
}

const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/**
 * "Dec/26": the format the Customer List uses for "Fecha de inicio".
 * Accepts "YYYY-MM-DD" (read as a calendar date, no timezone shift) or a Date.
 */
export function formatFechaInicio(date: string | Date): string {
  let year: number
  let month: number
  if (typeof date === 'string') {
    const m = date.match(/^(\d{4})-(\d{2})/)
    if (!m) return ''
    year = Number(m[1])
    month = Number(m[2]) - 1
  } else {
    year = date.getUTCFullYear()
    month = date.getUTCMonth()
  }
  return `${MONTHS_EN[month]}/${String(year % 100).padStart(2, '0')}`
}
