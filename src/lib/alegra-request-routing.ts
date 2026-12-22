/**
 * Decides whether an invoice request creates a document in Alegra (spec 006,
 * FR-005). Same rule for new and existing customers: only hackÜ SAS, never
 * with a Stripe payment link, and only when the request points to a real
 * Alegra contact (not a placeholder id).
 */

const SOCIEDAD_ALEGRA = 'hackÜ SAS'

/** Placeholder client ids used by the request form that are not Alegra contacts. */
export function isRealAlegraContactId(id: string | null | undefined): boolean {
  const value = (id ?? '').trim()
  if (!value) return false
  if (value === 'nuevo' || value === 'manual') return false
  if (value.startsWith('local-')) return false
  return true
}

export function shouldSendRequestToAlegra(params: {
  sociedad: string
  generarLinkPago: boolean
  alegraClientId: string | null | undefined
}): boolean {
  return (
    params.sociedad === SOCIEDAD_ALEGRA &&
    !params.generarLinkPago &&
    isRealAlegraContactId(params.alegraClientId)
  )
}
