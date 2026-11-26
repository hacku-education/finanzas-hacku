/* eslint-disable @typescript-eslint/no-explicit-any */
'use server'

/**
 * Configuración de Documentos Soporte: reglas por proveedor y tarjetas.
 * Todas las acciones exigen el permiso `puede_documentos_soporte` (ADR-10).
 * Spec: specs/004-automatizacion-facturas-compra (US7, T010).
 */

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { requireDocumentosSoportePermission } from '@/lib/auth/permissions'
import {
  lastSupportDocument,
  listBankAccounts,
  listCategories,
  listItems,
  listProviders,
  listTaxes,
  type AlegraOption,
  type AlegraTaxOption,
} from '@/lib/alegra-client'
import { conceptFromLastBill } from '@/lib/purchase-docs/payload'
import { isReviewError } from '@/lib/purchase-docs/errors'
import { norm } from '@/lib/purchase-docs/matching'
import type { ConceptLine } from '@/lib/purchase-docs/types'
import {
  paymentCardSchema,
  vendorRuleSchema,
  type PaymentCardInput,
  type VendorRuleInput,
} from '@/lib/validations/purchase-config.schema'
import type { Database } from '@/types/database.types'

export type VendorRule = Database['public']['Tables']['vendor_billing_rules']['Row']
export type PaymentCardRow = Database['public']['Tables']['payment_cards']['Row']

export interface AlegraProviderOption {
  id: string
  name: string
  identification: string | null
}

export interface AlegraAccountOption {
  id: string
  name: string
  type: string | null
  status: string | null
}

const PATH = '/compras-alegra'

function firstIssue(error: { issues: Array<{ message: string }> }): string {
  return error.issues[0]?.message ?? 'Datos inválidos'
}

/** Normaliza aliases: sin vacíos ni duplicados (sin distinguir mayúsculas). */
function cleanAliases(aliases: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const a of aliases.map((s) => s.trim()).filter(Boolean)) {
    const key = a.toLowerCase()
    if (!seen.has(key)) {
      seen.add(key)
      out.push(a)
    }
  }
  return out
}

// ---------------------------------------------------------------------------
// Opciones desde Alegra
// ---------------------------------------------------------------------------

export async function getAlegraProviderOptions(): Promise<AlegraProviderOption[]> {
  await requireDocumentosSoportePermission()
  const providers = await listProviders()
  return providers
    .map((p) => ({
      id: String(p.id),
      name: String(p.name ?? ''),
      identification: p.identification ? String(p.identification) : null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'))
}

export async function getAlegraAccountOptions(): Promise<AlegraAccountOption[]> {
  await requireDocumentosSoportePermission()
  const accounts = await listBankAccounts()
  return accounts
    .map((a) => ({
      id: String(a.id),
      name: String(a.name ?? ''),
      type: a.type ?? null,
      status: a.status ?? null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'))
}

/**
 * Concepto del último DS del proveedor en Alegra, para guardarlo en la regla.
 * Devuelve { error } en vez de lanzar cuando el proveedor no tiene DS previos.
 */
export async function getConceptFromLastSupportDocument(
  providerId: string,
  providerName: string
): Promise<{ concept: ConceptLine } | { error: string }> {
  await requireDocumentosSoportePermission()
  if (!providerId) return { error: 'Selecciona primero el proveedor de Alegra' }
  try {
    const bill = await lastSupportDocument(providerId)
    return { concept: conceptFromLastBill(bill, providerName || 'El proveedor') }
  } catch (e) {
    if (isReviewError(e)) return { error: e.message }
    throw e
  }
}

/** Catálogo para elegir el concepto de un proveedor sin DS previos (categorías contables o items). */
export async function getAlegraConceptOptions(kind: 'items' | 'categories'): Promise<AlegraOption[]> {
  await requireDocumentosSoportePermission()
  const options = kind === 'items' ? await listItems() : await listCategories()
  return options.sort((a, b) => a.name.localeCompare(b.name, 'es'))
}

export async function getAlegraTaxOptions(): Promise<AlegraTaxOption[]> {
  await requireDocumentosSoportePermission()
  return listTaxes()
}

// ---------------------------------------------------------------------------
// Reglas por proveedor
// ---------------------------------------------------------------------------

export async function getVendorRules(): Promise<VendorRule[]> {
  await requireDocumentosSoportePermission()
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('vendor_billing_rules')
    .select('*')
    .order('nombre', { ascending: true })
  if (error) throw new Error(`No se pudieron cargar las reglas: ${error.message}`)
  return data ?? []
}

export async function saveVendorRule(
  input: VendorRuleInput,
  id?: string
): Promise<{ ok: true; rule: VendorRule } | { ok: false; error: string }> {
  await requireDocumentosSoportePermission()
  const parsed = vendorRuleSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) }

  const values = {
    ...parsed.data,
    aliases: cleanAliases(parsed.data.aliases),
    identificacion_fiscal: parsed.data.identificacion_fiscal || null,
    pais: parsed.data.pais || null,
    concepto: (parsed.data.concepto ?? null) as any,
    tipo_gasto: (parsed.data.tipo_gasto ?? null) as any,
    area_gasto: (parsed.data.area_gasto ?? null) as any,
    categoria_gasto: (parsed.data.categoria_gasto ?? null) as any,
  }

  const supabase = await createClient()

  // Un mismo alias no puede apuntar a proveedores distintos (el matching no sabría cuál elegir).
  const { data: others, error: othersErr } = await supabase
    .from('vendor_billing_rules')
    .select('id, nombre, aliases, alegra_proveedor_id')
  if (othersErr) return { ok: false, error: `No se pudieron validar los aliases: ${othersErr.message}` }
  for (const alias of values.aliases) {
    const key = norm(alias)
    const conflict = (others ?? []).find(
      (r) =>
        r.id !== id &&
        String(r.alegra_proveedor_id) !== values.alegra_proveedor_id &&
        r.aliases.some((a) => norm(a) === key)
    )
    if (conflict) {
      return { ok: false, error: `El alias "${alias}" ya pertenece a la regla "${conflict.nombre}" de otro proveedor` }
    }
  }

  const query = id
    ? supabase.from('vendor_billing_rules').update(values).eq('id', id)
    : supabase.from('vendor_billing_rules').insert(values)
  const { data, error } = await query.select('*').single()
  if (error) return { ok: false, error: `No se pudo guardar la regla: ${error.message}` }

  revalidatePath(PATH)
  return { ok: true, rule: data }
}

export async function setVendorRuleActive(id: string, activo: boolean): Promise<void> {
  await requireDocumentosSoportePermission()
  const supabase = await createClient()
  const { error } = await supabase.from('vendor_billing_rules').update({ activo }).eq('id', id)
  if (error) throw new Error(`No se pudo actualizar la regla: ${error.message}`)
  revalidatePath(PATH)
}

export async function deleteVendorRule(id: string): Promise<void> {
  await requireDocumentosSoportePermission()
  const supabase = await createClient()
  const { error } = await supabase.from('vendor_billing_rules').delete().eq('id', id)
  if (error) throw new Error(`No se pudo eliminar la regla: ${error.message}`)
  revalidatePath(PATH)
}

// ---------------------------------------------------------------------------
// Tarjetas
// ---------------------------------------------------------------------------

export async function getPaymentCards(): Promise<PaymentCardRow[]> {
  await requireDocumentosSoportePermission()
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('payment_cards')
    .select('*')
    .order('ultimos4', { ascending: true })
  if (error) throw new Error(`No se pudieron cargar las tarjetas: ${error.message}`)
  return data ?? []
}

export async function savePaymentCard(
  input: PaymentCardInput,
  id?: string
): Promise<{ ok: true; card: PaymentCardRow } | { ok: false; error: string }> {
  await requireDocumentosSoportePermission()
  const parsed = paymentCardSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) }

  const values = {
    ...parsed.data,
    tipo: parsed.data.tipo ?? null,
    descripcion: parsed.data.descripcion || null,
  }

  const supabase = await createClient()
  const query = id
    ? supabase.from('payment_cards').update(values).eq('id', id)
    : supabase.from('payment_cards').insert(values)
  const { data, error } = await query.select('*').single()
  if (error) {
    const duplicated = error.code === '23505'
    return {
      ok: false,
      error: duplicated
        ? `La tarjeta ****${values.ultimos4} ya está registrada`
        : `No se pudo guardar la tarjeta: ${error.message}`,
    }
  }

  revalidatePath(PATH)
  return { ok: true, card: data }
}

export async function setPaymentCardActive(id: string, activo: boolean): Promise<void> {
  await requireDocumentosSoportePermission()
  const supabase = await createClient()
  const { error } = await supabase.from('payment_cards').update({ activo }).eq('id', id)
  if (error) throw new Error(`No se pudo actualizar la tarjeta: ${error.message}`)
  revalidatePath(PATH)
}

export async function deletePaymentCard(id: string): Promise<void> {
  await requireDocumentosSoportePermission()
  const supabase = await createClient()
  const { error } = await supabase.from('payment_cards').delete().eq('id', id)
  if (error) throw new Error(`No se pudo eliminar la tarjeta: ${error.message}`)
  revalidatePath(PATH)
}
