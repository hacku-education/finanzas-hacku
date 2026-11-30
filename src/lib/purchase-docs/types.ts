/**
 * Tipos de dominio de Documentos Soporte (DS).
 * Spec: specs/004-automatizacion-facturas-compra
 *
 * Módulo sin dependencias (ni alias `@/`) para poder usarlo en tests y en cliente.
 */

export type PurchaseDocEstado =
  | 'uploaded'
  | 'extracting'
  | 'needs_review'
  | 'needs_provider'
  | 'ready'
  | 'processing'
  | 'error'
  | 'created'
  | 'stamped'
  | 'duplicate'
  | 'not_receipt'
  | 'manual'
  | 'excluded'

/** Estados finales: no se reprocesan. */
export const FINAL_ESTADOS: readonly PurchaseDocEstado[] = [
  'created',
  'stamped',
  'duplicate',
  'not_receipt',
  'manual',
  'excluded',
]

export type CardType = 'credit' | 'debit' | 'unknown'

/** Datos que devuelve la IA (mismo esquema que el Worker, + vendor_country). */
export interface ExtractedReceipt {
  is_receipt: boolean
  vendor_name: string
  vendor_tax_id?: string | null
  vendor_country?: string | null
  card_shown: boolean
  card_type?: CardType | null
  card_last4?: string | null
  receipt_date: string // YYYY-MM-DD
  currency: string // ISO 4217
  subtotal?: number | null
  tax_total?: number | null
  total: number
  description?: string | null
  reference?: string | null
}

/** Campos que el usuario puede corregir (se guardan en `datos_corregidos`). */
export type ReceiptCorrections = Partial<Omit<ExtractedReceipt, 'is_receipt'>> & {
  /** TRM digitada a mano (solo USD); reemplaza a la oficial. */
  trm_manual?: number | null
}

/** Valores efectivos = datos extraídos con las correcciones encima (sin `trm_manual`). */
export function mergeReceiptData(
  extracted: ExtractedReceipt,
  corrected?: ReceiptCorrections | null
): ExtractedReceipt {
  const merged: ExtractedReceipt = { ...extracted }
  if (!corrected) return merged
  for (const [key, value] of Object.entries(corrected)) {
    if (key === 'trm_manual') continue
    if (value !== undefined) (merged as unknown as Record<string, unknown>)[key] = value
  }
  return merged
}

export type PaymentMethod = 'credit-card' | 'debit-card' | 'transfer'

export interface ResolvedPayment {
  accountId: string
  method: PaymentMethod
}

/** Fila de `payment_cards`. */
export interface PaymentCard {
  ultimos4: string
  alegra_cuenta_id: string
  tipo?: 'credit' | 'debit' | null
  activo?: boolean
}

/** Cuenta bancaria de Alegra (subset). */
export interface BankAccountLike {
  id: string | number
  name?: string | null
  number?: string | null
  description?: string | null
  type?: string | null
  status?: string | null
}

/** Contacto proveedor de Alegra (subset). */
export interface ProviderLike {
  id: string | number
  name: string
  identification?: string | number | null
}

/** Fila de `vendor_billing_rules` (subset usado por la lógica). */
export interface VendorRuleLike {
  id: string
  nombre: string
  aliases: string[]
  alegra_proveedor_id: string
  activo?: boolean
  concepto?: ConceptLine | null
}

export interface ConceptTax {
  id: string
  percentage: number
}

/** Concepto contable de una línea de DS (formato Alegra). */
export interface ConceptLine {
  kind: 'items' | 'categories'
  id: string
  tax: ConceptTax[]
  /** Nombre del item/categoría en Alegra (solo para mostrar). */
  nombre?: string
}

export interface MatchedProvider {
  id: string
  name: string
  /** Regla de proveedor aplicable (por alias o por proveedor de Alegra). */
  ruleId: string | null
  via: 'alias' | 'identificacion' | 'nombre'
}

export interface OfficialTrm {
  valor: number
  vigencia_desde: string // YYYY-MM-DD
  vigencia_hasta: string // YYYY-MM-DD
}

export interface TrmResolution {
  rate: number
  /** null para COP (no hay conversión). */
  fuente: 'superfinanciera' | 'manual' | null
  vigenciaDesde: string | null
  vigenciaHasta: string | null
}
