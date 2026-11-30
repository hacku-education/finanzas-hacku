/**
 * Registro en `expense_invoices` (Facturas Gasto) para un DS creado (US6).
 * El esquema real está en supabase/baseline (los tipos generados están desactualizados).
 */

const MONEDAS_GASTO = ['COP', 'USD', 'MXN', 'BRL', 'EUR', 'PEN']

const METODO_PAGO_LABEL: Record<string, string> = {
  'credit-card': 'Tarjeta de crédito',
  'debit-card': 'Tarjeta débito',
  transfer: 'Transferencia',
}

export interface ExpenseSourceDoc {
  id: string
  fecha: string | null
  moneda: string | null
  subtotal: number | null
  total: number | null
  total_cop: number | null
  trm: number | null
  metodo_pago: string | null
  tarjeta_ultimos4: string | null
  alegra_proveedor_nombre: string | null
  alegra_ds_numero: string | null
}

export interface ExpenseRule {
  tipo_gasto: string | null
  area_gasto: string | null
  categoria_gasto: string | null
}

export type ExpenseBuildResult =
  | { ok: true; row: Record<string, unknown> }
  | { ok: false; reason: string }

export function buildExpenseInvoice(doc: ExpenseSourceDoc, rule: ExpenseRule | null): ExpenseBuildResult {
  if (!rule?.tipo_gasto || !rule.area_gasto || !rule.categoria_gasto) {
    return {
      ok: false,
      reason: 'no se creó en Facturas Gasto: la regla del proveedor no tiene tipo, área y categoría de gasto',
    }
  }
  if (!doc.fecha || doc.total_cop == null) {
    return { ok: false, reason: 'no se creó en Facturas Gasto: faltan fecha o total' }
  }

  const monedaOriginal = (doc.moneda ?? 'COP').toUpperCase()
  const moneda = MONEDAS_GASTO.includes(monedaOriginal) ? monedaOriginal : 'COP'
  const montoSinImpuestos = moneda === monedaOriginal ? (doc.subtotal ?? doc.total ?? 0) : doc.total_cop
  const metodo = doc.metodo_pago ? METODO_PAGO_LABEL[doc.metodo_pago] ?? doc.metodo_pago : null
  const proveedor = doc.alegra_proveedor_nombre ?? 'Proveedor del exterior'

  return {
    ok: true,
    row: {
      sociedad: 'hackÜ SAS',
      tipo: rule.tipo_gasto,
      area: rule.area_gasto,
      categoria: rule.categoria_gasto,
      fecha_emision: doc.fecha,
      nombre_proveedor_concepto: doc.alegra_ds_numero ? `${proveedor} - DS ${doc.alegra_ds_numero}` : proveedor,
      moneda,
      monto_sin_impuestos: montoSinImpuestos,
      recurrente: false,
      como_se_pagara: [metodo, doc.tarjeta_ultimos4 ? `****${doc.tarjeta_ultimos4}` : null].filter(Boolean).join(' ') || null,
      fecha_pago_o_cobro: doc.fecha,
      moneda_pago: 'COP',
      monto_pago: doc.total_cop,
      estado: 'Pagada',
      currency_exchange_rate: monedaOriginal === 'COP' ? null : doc.trm,
      local_currency_amount: doc.total_cop,
      monto_usd: monedaOriginal === 'USD' ? doc.total : null,
      tags: { documento_soporte: doc.alegra_ds_numero, purchase_document_id: doc.id },
    },
  }
}
