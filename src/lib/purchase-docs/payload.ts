import { ReviewError } from './errors'
import { cardLast4 } from './validate'
import type { ConceptLine, ExtractedReceipt, ResolvedPayment, TrmResolution } from './types'

const OBSERVATIONS_MAX = 500

const round2 = (n: number) => Math.round(n * 100) / 100

/** Marcador que identifica el documento de la app dentro de las observaciones del DS (ADR-3). */
export function documentMarker(documentId: string): string {
  return `[hk:${documentId}]`
}

export function hasDocumentMarker(observations: string | null | undefined, documentId: string): boolean {
  return (observations ?? '').includes(documentMarker(documentId))
}

interface BillLineLike {
  id: string | number
  name?: string | null
  tax?: Array<{ id: string | number; percentage?: string | number }>
}

interface BillLike {
  purchases?: {
    items?: BillLineLike[]
    categories?: BillLineLike[]
  }
}

/**
 * Concepto contable copiado del último DS del proveedor (comportamiento del Worker):
 * se toma la ÚLTIMA línea de [...items, ...categories].
 */
export function conceptFromLastBill(bill: BillLike | null, providerName: string): ConceptLine {
  if (!bill) {
    throw new ReviewError(`${providerName} no tiene documentos soporte previos de los cuales copiar la categorización`)
  }
  const lines: Array<[ConceptLine['kind'], NonNullable<BillLike['purchases']>['items']]> = [
    ['items', bill.purchases?.items ?? []],
    ['categories', bill.purchases?.categories ?? []],
  ]
  const flat = lines.flatMap(([kind, ls]) => (ls ?? []).map((l) => ({ kind, l })))
  const last = flat[flat.length - 1]
  if (!last) throw new ReviewError(`el último DS de ${providerName} no tiene conceptos`)
  return {
    kind: last.kind,
    id: String(last.l.id),
    tax: (last.l.tax ?? []).map((t) => ({ id: String(t.id), percentage: Number(t.percentage ?? 0) })),
    ...(last.l.name ? { nombre: String(last.l.name) } : {}),
  }
}

export interface BuildBillParams {
  documentId: string
  data: ExtractedReceipt
  providerId: string
  concept: ConceptLine
  payment: ResolvedPayment
  trm: TrmResolution
  numberTemplateId: string
  /** DS_PAYMENT_METHOD / DS_PAYMENT_TYPE (valores por defecto del Worker). */
  defaults: { paymentMethod: string | undefined; paymentType: string | undefined }
}

export interface BuiltBill {
  payload: Record<string, unknown>
  subtotal: number
  impuestos: number
  total: number
  totalCop: number
}

/**
 * Payload de `POST /bills` para un Documento Soporte, idéntico al del Worker (sin extracto),
 * más el marcador `[hk:<id>]` en las observaciones.
 */
export function buildBillPayload(p: BuildBillParams): BuiltBill {
  const { data, concept, payment, trm } = p
  const total = Number(data.total)
  const subtotal = data.subtotal ?? total - (data.tax_total ?? 0)
  const moneda = (data.currency ?? '').trim().toUpperCase()
  if (!moneda) throw new ReviewError('el recibo no indica la moneda: corrígela antes de generar')
  const rate = trm.rate
  const toCop = (n: number) => round2(n * rate)

  const taxPct = concept.tax.reduce((acc, t) => acc + Number(t.percentage ?? 0), 0)
  if (taxPct > 0) {
    const expected = subtotal * (1 + taxPct / 100)
    if (Math.abs(expected - total) > Math.max(0.05, total * 0.01)) {
      throw new ReviewError(
        `con el impuesto del concepto (${taxPct}%) el DS sumaría ${expected.toFixed(2)} y el recibo cobra ${total}`
      )
    }
  }

  const base = taxPct > 0 ? subtotal : total
  const totalCop = taxPct > 0 ? round2(toCop(subtotal) * (1 + taxPct / 100)) : toCop(base)

  const marker = documentMarker(p.documentId)
  const trail = moneda !== 'COP' ? ` | ${moneda} ${total} x TRM ${rate}${trm.fuente === 'manual' ? ' (manual)' : ''}` : ''
  const suffix = `${trail} ${marker}`
  const description = (data.description ?? '').trim()
  const observations = (description.slice(0, Math.max(0, OBSERVATIONS_MAX - suffix.length)) + suffix)
    .trim()
    .slice(0, OBSERVATIONS_MAX)

  const last4 = cardLast4(data.card_last4)
  const paymentObservations =
    payment.method === 'transfer' ? `Tarjeta ****${last4} no registrada: transferencia` : `Tarjeta ****${last4}`

  const paymentType =
    payment.method === 'transfer'
      ? 'DEBIT_TRANSFER'
      : payment.method === 'debit-card'
        ? 'DEBIT_CARD'
        : p.defaults.paymentType

  const payload: Record<string, unknown> = {
    date: data.receipt_date,
    dueDate: data.receipt_date,
    provider: String(p.providerId),
    numberTemplate: { id: p.numberTemplateId },
    purchases: {
      [concept.kind]: [
        {
          id: String(concept.id),
          price: toCop(base),
          quantity: 1,
          tax: concept.tax.map((t) => ({ id: String(t.id) })),
        },
      ],
    },
    paymentMethod: p.defaults.paymentMethod,
    paymentType,
    billOperationType: 'INDIVIDUAL',
    observations,
    payments: [
      {
        date: data.receipt_date,
        account: { id: payment.accountId },
        amount: totalCop,
        paymentMethod: payment.method,
        observations: paymentObservations,
      },
    ],
  }

  return {
    payload,
    subtotal: round2(subtotal),
    impuestos: round2(total - subtotal),
    total: round2(total),
    totalCop,
  }
}

/** Payload para sellar ante la DIAN: el guardado sin `payments` + `stamp.generateStamp`. */
export function buildStampPayload(saved: Record<string, unknown>): Record<string, unknown> {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { payments, ...rest } = saved
  return { ...rest, stamp: { generateStamp: true } }
}
