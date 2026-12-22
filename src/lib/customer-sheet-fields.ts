/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Derived Customer List fields (spec 007): usual currency from the sociedad
 * and the start date ("Dec/26") from the customer's first invoice request,
 * falling back to when the customer was created.
 *
 * SERVER ONLY and intentionally NOT a 'use server' module (same reason as
 * customer-model-sync.ts).
 */

import { currencyForSociedad, formatFechaInicio } from '@/lib/customer-billing-terms'
import type { CustomerForSync } from '@/lib/customer-list-sync'

/** Calendar date (YYYY-MM-DD) in Bogotá: a customer created at 11 pm on the 31st belongs to that month. */
function bogotaDate(timestamp: string | Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date(timestamp))
}

/** Escapes LIKE wildcards so ilike() works as a case-insensitive equals. */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`)
}

async function earliestFechaEmision(query: any): Promise<string | null> {
  const { data, error } = await query
    .not('status', 'in', '(rechazada,anulada)')
    .order('fecha_emision', { ascending: true })
    .limit(1)
  if (error) {
    console.error('[CustomerList] First request lookup failed:', error.message)
    return null
  }
  return data?.[0]?.fecha_emision ?? null
}

/**
 * Earliest fecha_emision of the customer's non-rejected invoice requests
 * (matched by name, and by Alegra contact for hackÜ SAS), or null.
 * Two plain filters instead of .or(): names may contain commas/parentheses.
 */
async function firstRequestDate(
  supabase: any,
  customer: { nombre_cliente: string; alegra_contact_id?: string | null },
): Promise<string | null> {
  const select = () => supabase.from('alegra_invoice_requests').select('fecha_emision')
  const dates = await Promise.all([
    earliestFechaEmision(select().ilike('alegra_client_name', escapeLike(customer.nombre_cliente.trim()))),
    customer.alegra_contact_id ? earliestFechaEmision(select().eq('alegra_client_id', customer.alegra_contact_id)) : null,
  ])
  const found = dates.filter((d): d is string => !!d).sort()
  return found[0] ?? null
}

export async function withDerivedSheetFields(
  supabase: any,
  customer: CustomerForSync & { alegra_contact_id?: string | null; created_at?: string | null },
): Promise<CustomerForSync> {
  const first = await firstRequestDate(supabase, customer)
  const start = first ?? (customer.created_at ? bogotaDate(customer.created_at) : bogotaDate(new Date()))
  return {
    ...customer,
    moneda_habitual: currencyForSociedad(customer.sociedad_cliente),
    fecha_inicio: formatFechaInicio(start),
  }
}
