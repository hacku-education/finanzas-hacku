/**
 * Extracción de datos de recibos con OpenAI (visión + JSON estricto).
 *
 * Prompt y esquema replicados del Worker (src/gemini.ts), traducidos a
 * Structured Outputs de OpenAI. Se agrega `vendor_country` para detectar
 * proveedores colombianos (fuera de alcance en esta etapa).
 *
 * SOLO SERVIDOR (usa OPENAI_API_KEY). Sin alias `@/` para poder testearlo.
 */
import type { CardType, ExtractedReceipt } from './types'

const OPENAI_URL = 'https://api.openai.com/v1/chat/completions'
const DEFAULT_MODEL = 'gpt-4o'

/** Tipos que OpenAI acepta como imagen. HEIC no está soportado. */
const IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp'])

export const EXTRACTION_PROMPT =
  'Extrae los datos de este recibo/comprobante de compra pagado con tarjeta de crédito. ' +
  'Si el archivo no es un recibo o factura de compra, pon is_receipt=false. ' +
  'vendor_name es la entidad legal que EMITE el recibo y COBRA (p. ej. Meta Platforms Ireland Limited, ' +
  'Google Ireland Limited, OpenAI). NO es el nombre de la cuenta, campaña, proyecto o negocio del cliente, ' +
  'ni el titular de la tarjeta: eso va en description. ' +
  'vendor_country es el país del emisor como código ISO 3166-1 alfa-2 (p. ej. IE, US, CO); vacío si no aparece. ' +
  'Usa la fecha de la compra en YYYY-MM-DD, la moneda ISO del cobro y los importes como números sin símbolos. ' +
  'card_shown=true solo si el recibo muestra explícitamente que se pagó con una tarjeta (marca como ' +
  'Visa/Mastercard/Amex, últimos dígitos o la palabra card); si no aparece ninguna tarjeta, card_shown=false. ' +
  'card_type=credit o debit solo si el recibo lo dice de forma explícita; si no, unknown. ' +
  'reference es el código o número de referencia de la transacción que aparece en el recibo (en Meta, un ' +
  'código alfanumérico corto como AU4BQ3SU74), copiado tal cual; si no aparece, vacío. ' +
  'No inventes valores: si un dato no aparece, déjalo vacío (null).'

const nullable = (type: 'string' | 'number', description?: string) => ({
  type: [type, 'null'],
  ...(description ? { description } : {}),
})

/** JSON Schema estricto (todas las propiedades requeridas; opcionales = nullable). */
export const EXTRACTION_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    is_receipt: { type: 'boolean' },
    vendor_name: { type: 'string' },
    vendor_tax_id: nullable('string'),
    vendor_country: nullable('string', 'ISO 3166-1 alfa-2 del emisor'),
    card_shown: { type: 'boolean', description: 'El recibo muestra el pago con una tarjeta' },
    card_type: {
      type: 'string',
      enum: ['credit', 'debit', 'unknown'],
      description: 'credit/debit solo si el recibo lo dice explícitamente',
    },
    card_last4: nullable('string', 'Últimos 4 dígitos de la tarjeta'),
    receipt_date: { type: 'string', description: 'YYYY-MM-DD' },
    currency: { type: 'string', description: 'ISO 4217, ej. USD' },
    subtotal: nullable('number', 'Antes de impuestos'),
    tax_total: nullable('number'),
    total: { type: 'number', description: 'Total cobrado' },
    description: { type: 'string' },
    reference: nullable('string', 'Código/referencia de la transacción, tal cual'),
  },
  required: [
    'is_receipt',
    'vendor_name',
    'vendor_tax_id',
    'vendor_country',
    'card_shown',
    'card_type',
    'card_last4',
    'receipt_date',
    'currency',
    'subtotal',
    'tax_total',
    'total',
    'description',
    'reference',
  ],
} as const

const emptyToNull = (v: unknown): string | null => {
  if (v === null || v === undefined) return null
  const s = String(v).trim()
  return s ? s : null
}

const toNumber = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/** Normaliza la salida del modelo a `ExtractedReceipt`. */
export function normalizeExtraction(raw: Record<string, unknown>): ExtractedReceipt {
  const cardType = String(raw.card_type ?? 'unknown') as CardType
  return {
    is_receipt: raw.is_receipt === true,
    vendor_name: String(raw.vendor_name ?? '').trim(),
    vendor_tax_id: emptyToNull(raw.vendor_tax_id),
    vendor_country: emptyToNull(raw.vendor_country)?.toUpperCase() ?? null,
    card_shown: raw.card_shown === true,
    card_type: ['credit', 'debit', 'unknown'].includes(cardType) ? cardType : 'unknown',
    card_last4: emptyToNull(raw.card_last4),
    receipt_date: String(raw.receipt_date ?? '').trim(),
    currency: String(raw.currency ?? '').trim().toUpperCase(),
    subtotal: toNumber(raw.subtotal),
    tax_total: toNumber(raw.tax_total),
    total: toNumber(raw.total) ?? 0,
    description: emptyToNull(raw.description),
    reference: emptyToNull(raw.reference),
  }
}

/** Error de negocio de extracción (p. ej. formato no soportado) → needs_review. */
export class UnsupportedFileError extends Error {}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

/**
 * Llama a OpenAI con el archivo inline (PDF como `file`, imágenes como `image_url`).
 * Lanza Error técnico si la API falla; UnsupportedFileError si el tipo no se puede leer.
 */
export async function extractForeignReceipt(
  content: Uint8Array,
  mimeType: string,
  fileName: string,
  opts: { apiKey?: string; model?: string; fetchImpl?: FetchLike } = {}
): Promise<ExtractedReceipt> {
  const apiKey = opts.apiKey ?? process.env.OPENAI_API_KEY
  if (!apiKey) throw new Error('Falta configurar OPENAI_API_KEY')
  const model = opts.model ?? process.env.OPENAI_MODEL ?? DEFAULT_MODEL
  const fetchImpl = opts.fetchImpl ?? fetch

  const base64 = Buffer.from(content).toString('base64')
  let filePart: Record<string, unknown>
  if (mimeType === 'application/pdf') {
    filePart = { type: 'file', file: { filename: fileName || 'recibo.pdf', file_data: `data:application/pdf;base64,${base64}` } }
  } else if (IMAGE_MIME.has(mimeType)) {
    filePart = { type: 'image_url', image_url: { url: `data:${mimeType};base64,${base64}` } }
  } else {
    throw new UnsupportedFileError(
      `formato ${mimeType || 'desconocido'} no soportado para extracción; convertir a PDF, JPG o PNG`
    )
  }

  const res = await fetchImpl(OPENAI_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model,
      temperature: 0,
      messages: [{ role: 'user', content: [{ type: 'text', text: EXTRACTION_PROMPT }, filePart] }],
      response_format: {
        type: 'json_schema',
        json_schema: { name: 'receipt', strict: true, schema: EXTRACTION_SCHEMA },
      },
    }),
  })

  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new Error(`OpenAI -> ${res.status}: ${body.slice(0, 300)}`)
  }

  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string | null; refusal?: string | null } }>
  }
  const message = json.choices?.[0]?.message
  if (message?.refusal) throw new Error(`OpenAI rechazó el documento: ${message.refusal}`)
  if (!message?.content) throw new Error('OpenAI no devolvió contenido')

  let parsed: Record<string, unknown>
  try {
    parsed = JSON.parse(message.content)
  } catch {
    throw new Error('OpenAI devolvió un JSON inválido')
  }
  return normalizeExtraction(parsed)
}
