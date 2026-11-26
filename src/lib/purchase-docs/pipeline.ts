/**
 * Resolución de un documento (SOLO SERVIDOR): combina la lógica pura con Alegra,
 * Supabase y la TRM oficial. No llama a la IA ni crea nada en Alegra.
 *
 * Pasos (spec US3): validaciones → proveedor → pago → concepto → TRM → payload.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database.types'
import {
  lastSupportDocument,
  listBankAccounts,
  listProviders,
  resolveDsNumberTemplateId,
  type AlegraBankAccount,
  type AlegraContact,
} from '@/lib/alegra-client'
import { matchProvider } from './matching'
import { resolvePayment } from './payment'
import { buildBillPayload, conceptFromLastBill } from './payload'
import { resolveTrm } from './trm'
import { getOfficialTrm, type OfficialTrmCache } from './trm-oficial'
import { cardLast4, checkForeignVendor, checkReceipt } from './validate'
import {
  mergeReceiptData,
  type ConceptLine,
  type ExtractedReceipt,
  type OfficialTrm,
  type ReceiptCorrections,
} from './types'

type DB = SupabaseClient<Database>
type DocUpdate = Database['public']['Tables']['purchase_documents']['Update']

// ---------------------------------------------------------------------------
// Caché en memoria para listados de Alegra (se reutiliza dentro de una instancia)
// ---------------------------------------------------------------------------

const TTL_MS = 5 * 60 * 1000
const memo = new Map<string, { at: number; value: Promise<unknown> }>()

function cached<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const hit = memo.get(key)
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value as Promise<T>
  const value = fn().catch((e) => {
    memo.delete(key) // no cachear errores
    throw e
  })
  memo.set(key, { at: Date.now(), value })
  return value
}

export const getProvidersCached = () => cached<AlegraContact[]>('providers', listProviders)
export const getAccountsCached = () => cached<AlegraBankAccount[]>('accounts', listBankAccounts)

/** Invalida la caché de proveedores (p. ej. tras crear uno en Alegra). */
export function invalidateProvidersCache() {
  memo.delete('providers')
}

// ---------------------------------------------------------------------------
// TRM oficial: adaptador de caché sobre `official_trm_rates`
// ---------------------------------------------------------------------------

export function supabaseTrmCache(supabase: DB): OfficialTrmCache {
  return {
    async find(fecha) {
      const { data, error } = await supabase
        .from('official_trm_rates')
        .select('vigencia_desde, vigencia_hasta, valor')
        .lte('vigencia_desde', fecha)
        .gte('vigencia_hasta', fecha)
        .limit(1)
        .maybeSingle()
      if (error) throw new Error(`No se pudo leer la caché de TRM: ${error.message}`)
      return data ? { ...data, valor: Number(data.valor) } : null
    },
    async save(row: OfficialTrm) {
      const { error } = await supabase.from('official_trm_rates').upsert(row, { onConflict: 'vigencia_desde' })
      if (error) throw new Error(error.message)
    },
  }
}

// ---------------------------------------------------------------------------
// Campos derivados directamente del recibo (se guardan aunque falle la resolución)
// ---------------------------------------------------------------------------

export function displayFields(data: ExtractedReceipt): DocUpdate {
  const total = Number(data.total)
  const subtotal = data.subtotal ?? (Number.isFinite(total) ? total - (data.tax_total ?? 0) : null)
  return {
    fecha: /^\d{4}-\d{2}-\d{2}$/.test(data.receipt_date) ? data.receipt_date : null,
    moneda: data.currency ? data.currency.toUpperCase() : null,
    total: Number.isFinite(total) ? total : null,
    subtotal: subtotal != null && Number.isFinite(subtotal) ? subtotal : null,
    impuestos: data.tax_total ?? null,
    tarjeta_ultimos4: cardLast4(data.card_last4) || null,
    referencia: data.reference ?? null,
  }
}

/** Campos resueltos que se limpian cuando la resolución falla (evita datos viejos). */
export const CLEARED_RESOLUTION: DocUpdate = {
  regla_proveedor_id: null,
  alegra_proveedor_id: null,
  alegra_proveedor_nombre: null,
  alegra_cuenta_pago_id: null,
  metodo_pago: null,
  trm: null,
  trm_fuente: null,
  trm_vigencia_desde: null,
  trm_vigencia_hasta: null,
  total_cop: null,
  alegra_payload: null,
}

export interface ResolutionResult {
  estado: 'ready' | 'manual' | 'not_receipt'
  mensaje: string
  fields: DocUpdate
}

/**
 * Resuelve proveedor, pago, concepto, TRM y payload de un documento ya extraído.
 * Lanza ReviewError (needs_review / needs_provider) o Error técnico.
 */
export async function resolveDocument(
  supabase: DB,
  doc: { id: string; datos_extraidos: unknown; datos_corregidos: unknown }
): Promise<ResolutionResult> {
  if (!doc.datos_extraidos) throw new Error('el documento no tiene datos extraídos')
  const corrected = (doc.datos_corregidos ?? null) as ReceiptCorrections | null
  const data = mergeReceiptData(doc.datos_extraidos as ExtractedReceipt, corrected)
  const base = displayFields(data)

  // La clasificación de la IA se respeta siempre (p. ej. al restaurar un documento excluido).
  if (data.is_receipt === false) {
    return { estado: 'not_receipt', mensaje: 'no es un recibo', fields: { ...base, ...CLEARED_RESOLUTION } }
  }

  if (checkReceipt(data) === 'manual') {
    return {
      estado: 'manual',
      mensaje: 'el recibo no muestra tarjeta: generar el DS manualmente',
      fields: { ...base, ...CLEARED_RESOLUTION },
    }
  }
  checkForeignVendor(data)

  // Proveedor
  const [providers, rulesRes] = await Promise.all([
    getProvidersCached(),
    supabase.from('vendor_billing_rules').select('id, nombre, aliases, alegra_proveedor_id, activo, concepto').eq('activo', true),
  ])
  if (rulesRes.error) throw new Error(`No se pudieron leer las reglas: ${rulesRes.error.message}`)
  const rules = (rulesRes.data ?? []).map((r) => ({ ...r, concepto: r.concepto as unknown as ConceptLine | null }))
  const provider = matchProvider(providers, data, rules)

  // Pago
  const [accounts, cardsRes] = await Promise.all([
    getAccountsCached(),
    supabase.from('payment_cards').select('ultimos4, alegra_cuenta_id, tipo, activo'),
  ])
  if (cardsRes.error) throw new Error(`No se pudieron leer las tarjetas: ${cardsRes.error.message}`)
  const payment = resolvePayment({
    cardLast4: data.card_last4,
    cardType: data.card_type,
    cards: cardsRes.data ?? [],
    accounts,
    transferAccountId: process.env.DS_TRANSFER_ACCOUNT_ID,
  })

  // Concepto: regla del proveedor o último DS en Alegra
  const rule = provider.ruleId ? rules.find((r) => r.id === provider.ruleId) : undefined
  const concept = rule?.concepto ?? conceptFromLastBill(await lastSupportDocument(provider.id), provider.name)

  // TRM (solo se consulta la oficial si no hay TRM manual)
  const manual = corrected?.trm_manual ?? null
  const needsOfficial = (data.currency ?? '').trim().toUpperCase() === 'USD' && manual == null
  const official = needsOfficial ? await getOfficialTrm(data.receipt_date, supabaseTrmCache(supabase)) : null
  const trm = resolveTrm({ moneda: data.currency, fecha: data.receipt_date, official, manual })

  // Payload (valida impuestos y arma el DS + CE)
  const built = buildBillPayload({
    documentId: doc.id,
    data,
    providerId: provider.id,
    concept,
    payment,
    trm,
    numberTemplateId: await resolveDsNumberTemplateId(),
    defaults: { paymentMethod: process.env.DS_PAYMENT_METHOD, paymentType: process.env.DS_PAYMENT_TYPE },
  })

  return {
    estado: 'ready',
    mensaje: `OK → ${provider.name}`,
    fields: {
      ...base,
      regla_proveedor_id: provider.ruleId,
      alegra_proveedor_id: provider.id,
      alegra_proveedor_nombre: provider.name,
      alegra_cuenta_pago_id: payment.accountId,
      metodo_pago: payment.method,
      trm: trm.rate,
      trm_fuente: trm.fuente,
      trm_vigencia_desde: trm.vigenciaDesde,
      trm_vigencia_hasta: trm.vigenciaHasta,
      subtotal: built.subtotal,
      impuestos: built.impuestos,
      total: built.total,
      total_cop: built.totalCop,
      alegra_payload: built.payload as Database['public']['Tables']['purchase_documents']['Update']['alegra_payload'],
    },
  }
}
