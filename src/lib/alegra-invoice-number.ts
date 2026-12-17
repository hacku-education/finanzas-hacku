/**
 * Alegra invoice numbers (spec: income invoices from Alegra, 2026-12-17 bug).
 *
 * Alegra's `numberTemplate.text` is the DIAN numbering-resolution text
 * ("Autorización de numeración de facturación N° … Desde N° FVE2715 hasta
 * FVE10000 …"), identical for every invoice of a resolution. It was stored as
 * the invoice number, so de-duplicating income invoices by it collapsed all
 * hackÜ SAS invoices into one. The real number is `numberTemplate.fullNumber`
 * (e.g. "FVE3470"), the same field the Alegra import already uses.
 */

export interface AlegraNumberTemplate {
  fullNumber?: string | null
  prefix?: string | null
  number?: string | number | null
  text?: string | null
}

/** Real invoice number ("FVE3470"), or null when Alegra didn't send one. */
export function alegraInvoiceNumber(t: AlegraNumberTemplate | null | undefined): string | null {
  if (!t) return null
  const full = t.fullNumber?.toString().trim()
  if (full) return full
  if (t.number !== null && t.number !== undefined && String(t.number).trim()) {
    return `${t.prefix ?? ''}${String(t.number).trim()}`
  }
  return null
}

/** True for the resolution text that older rows stored instead of the number. */
export function isResolutionText(value: string | null | undefined): boolean {
  return !!value && /^\s*autorizaci/i.test(value)
}

/**
 * Document reference used as `income_invoices.numero_documento` for a
 * request: the real Alegra number when we have it, else `Alegra-<id>`.
 * Never the resolution text.
 */
export function incomeDocRef(request: {
  alegra_numero_factura?: string | null
  alegra_invoice_id?: string | number | null
}): string | null {
  const number = request.alegra_numero_factura?.trim()
  if (number && !isResolutionText(number)) return number
  if (request.alegra_invoice_id !== null && request.alegra_invoice_id !== undefined && String(request.alegra_invoice_id).trim()) {
    return `Alegra-${String(request.alegra_invoice_id).trim()}`
  }
  return null
}
