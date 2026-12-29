/**
 * Pure validators for the customer collections contact (nombre, correo,
 * celular de cobranza) and for billing emails (customer / invoice request).
 *
 * Shared between UI (immediate feedback) and server actions (final
 * validation) — spec 005-contacto-cobranza-clientes.
 */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
// Phone: 7-15 digits; only digits, +, space, -, ., ( and ) allowed as non-digits.
const PHONE_ALLOWED_RE = /^[\d+\-.\s()]+$/

export function isValidEmail(email: string | null | undefined): boolean {
  const trimmed = email?.trim() ?? ''
  if (!trimmed) return false
  return EMAIL_RE.test(trimmed)
}

/**
 * Splits a list of emails typed in one field. Accepts commas, semicolons,
 * spaces or line breaks between them (people paste lists from Outlook/Gmail).
 */
export function parseEmailList(value: string | null | undefined): string[] {
  return (value ?? '').split(/[\s,;]+/).map((e) => e.trim()).filter(Boolean)
}

/** Canonical form stored in the DB and the Customer List: "a@x.co, b@y.co". */
export function formatEmailList(value: string | null | undefined): string {
  return parseEmailList(value).join(', ')
}

export function isValidPhone(phone: string | null | undefined): boolean {
  const trimmed = phone?.trim() ?? ''
  if (!trimmed) return false
  if (!PHONE_ALLOWED_RE.test(trimmed)) return false
  const digits = trimmed.replace(/\D/g, '')
  return digits.length >= 7 && digits.length <= 15
}

export interface CollectionsContact {
  contacto_cobranza_nombre?: string | null
  contacto_cobranza_email?: string | null
  contacto_cobranza_celular?: string | null
}

/**
 * { field: message } for missing/invalid collections contact data.
 * Empty object = all 3 fields are present and valid.
 */
export function validateCollectionsContact(c: CollectionsContact): Record<string, string> {
  const errors: Record<string, string> = {}
  const nombre = c.contacto_cobranza_nombre?.trim() ?? ''
  const emails = parseEmailList(c.contacto_cobranza_email)
  const invalidEmails = emails.filter((e) => !isValidEmail(e))
  const celular = c.contacto_cobranza_celular?.trim() ?? ''

  if (!nombre) errors.contacto_cobranza_nombre = 'Requerido'
  if (emails.length === 0) errors.contacto_cobranza_email = 'Requerido'
  else if (invalidEmails.length > 0) errors.contacto_cobranza_email = `Correo inválido: ${invalidEmails.join(', ')}`
  if (!celular) errors.contacto_cobranza_celular = 'Requerido'
  else if (!isValidPhone(celular)) errors.contacto_cobranza_celular = 'Celular inválido'

  return errors
}

/**
 * Trims the 3 collections contact fields before persisting; the email field
 * may hold several addresses and is stored as "a@x.co, b@y.co".
 */
export function trimCollectionsContact<T extends CollectionsContact>(c: T): T {
  const patch: CollectionsContact = {}
  if (typeof c.contacto_cobranza_nombre === 'string') patch.contacto_cobranza_nombre = c.contacto_cobranza_nombre.trim()
  if (typeof c.contacto_cobranza_email === 'string') patch.contacto_cobranza_email = formatEmailList(c.contacto_cobranza_email)
  if (typeof c.contacto_cobranza_celular === 'string') patch.contacto_cobranza_celular = c.contacto_cobranza_celular.trim()
  return { ...c, ...patch }
}

/**
 * Billing email (customer fiscal data or invoice request).
 * `required` = mandatory in this context (hackÜ SAS / request going to Alegra).
 * Returns the error message, or null when valid.
 */
export function validateBillingEmail(email: string | null | undefined, required: boolean): string | null {
  const trimmed = email?.trim() ?? ''
  if (!trimmed) return required ? 'Requerido' : null
  return isValidEmail(trimmed) ? null : 'Correo inválido'
}
