/**
 * Pure planning of the writes needed to sync a customer into the "Customer
 * List" tab of the financial model Google Sheet (spec 005).
 *
 * Takes the current sheet values (row 1 = headers) and a customer, and
 * returns the list of single-cell writes to apply (values.batchUpdate,
 * valueInputOption=RAW). Columns are located by header text, never by fixed
 * index, so moving columns in the sheet does not break the sync.
 *
 * No I/O here — this is the unit tested with an in-memory matrix
 * (src/lib/customer-list-sync.test.ts). The orchestrator that reads/writes
 * the real sheet lives in src/lib/customer-model-sync.ts.
 */

import type { SheetCellValue } from '@/lib/google-sheets'

export const SHEET_NAME = 'Customer List'
const QUOTED_SHEET_NAME = `'${SHEET_NAME}'`

export interface CustomerForSync {
  nombre_cliente: string
  razones_sociales?: string[] | null
  pais?: string | null
  ciudad?: string | null
  industria?: string | null
  kam_responsable?: string | null
  plan_actual?: string | null
  tiene_factoraje?: boolean | null
  pronto_pago?: boolean | null
  comentarios_factoraje?: string | null
  sociedad_cliente?: string | null
  contacto_cobranza_nombre?: string | null
  contacto_cobranza_email?: string | null
  contacto_cobranza_celular?: string | null
  tipo_identificacion?: string | null
  numero_identificacion?: string | null
  dv?: string | null
  /** Customer's billing email. */
  email?: string | null
  // Billing terms (spec 007).
  hunter_responsable?: string | null
  dias_pago?: number | null
  /** Usual currency code (COP, USD…). */
  moneda_habitual?: string | null
  /** Start date already formatted for the sheet ("Dec/26"). */
  fecha_inicio?: string | null
}

/** App fields that, when edited, are also updated on a customer's existing sheet row. */
export const EDIT_SYNCED_FIELDS = ['kam_responsable', 'pais', 'ciudad'] as const
export type EditSyncedField = (typeof EDIT_SYNCED_FIELDS)[number]

export interface SheetCellWrite {
  range: string
  values: SheetCellValue[][]
}

/** Lowercase, strip diacritics, collapse whitespace/newlines, trim. */
function normalizeText(s: string | null | undefined): string {
  return (s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/** 0-based column index -> A1 column letter(s). */
export function colLetter(index: number): string {
  let n = index + 1
  let s = ''
  while (n > 0) {
    const rem = (n - 1) % 26
    s = String.fromCharCode(65 + rem) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}

function findHeaderIndex(headers: string[], normalizedTarget: string, opts?: { prefix?: boolean }): number {
  return headers.findIndex((h) =>
    opts?.prefix ? normalizeText(h).startsWith(normalizedTarget) : normalizeText(h) === normalizedTarget
  )
}

/** Required headers must already exist in the sheet — an unexpected rename errors out loudly. */
function requireHeaderIndex(headers: string[], label: string, normalizedTarget: string, opts?: { prefix?: boolean }): number {
  const idx = findHeaderIndex(headers, normalizedTarget, opts)
  if (idx < 0) {
    throw new Error(`No se encontró la columna "${label}" en la hoja ${SHEET_NAME}`)
  }
  return idx
}

function cellWrite(colIndex: number, rowNumber: number, value: SheetCellValue): SheetCellWrite {
  return { range: `${QUOTED_SHEET_NAME}!${colLetter(colIndex)}${rowNumber}`, values: [[value]] }
}

/** "Factoraje" / "Pronto Pago" / "No" — same list as the Config sheet. */
export function computeFactorajeValue(c: Pick<CustomerForSync, 'tiene_factoraje' | 'pronto_pago'>): string {
  if (c.tiene_factoraje) return 'Factoraje'
  if (c.pronto_pago) return 'Pronto Pago'
  return 'No'
}

function computeIdentificacionFiscal(c: CustomerForSync): string {
  const numero = c.numero_identificacion?.trim() ?? ''
  if (!numero) return ''
  const dv = c.dv?.trim()
  return c.tipo_identificacion === 'NIT' && dv ? `${numero}-${dv}` : numero
}

function computeSociedadDelCliente(c: CustomerForSync): string {
  const primeraRazonSocial = (c.razones_sociales ?? []).find((r) => r?.trim())
  return primeraRazonSocial?.trim() || c.nombre_cliente
}

/**
 * Builds the list of cell writes for syncing `customer` into the sheet
 * `values` (row 1 = headers). `previousName` is passed when the customer was
 * renamed: the row is looked up by the previous name first, so it's updated
 * in place instead of creating a duplicate row. `editedFields` are the KAM,
 * país and ciudad the user changed in this edit: only those are written on an
 * existing row, so values finance typed in the sheet are not overwritten.
 */
export function planCustomerListWrite(
  values: string[][],
  customer: CustomerForSync,
  previousName?: string | null,
  editedFields: readonly EditSyncedField[] = []
): SheetCellWrite[] {
  const headers = values[0] ?? []
  const writes: SheetCellWrite[] = []

  const colNombreHackU = requireHeaderIndex(headers, 'Nombre hackU', 'nombre hacku')
  const colWhatsapp = requireHeaderIndex(headers, 'WhatsApp', 'whatsapp')
  const colContactoNombre = requireHeaderIndex(
    headers,
    'Nombre del contacto que coordina pagos',
    'nombre del contacto que coordina pagos'
  )
  const colContactoCorreo = requireHeaderIndex(
    headers,
    'Correo electronico del contacto que coordina pagos',
    'correo electronico del contacto',
    { prefix: true }
  )
  // Columns only written when appending a new row. The finance team edits
  // this tab by hand (e.g. blanked "Industria del cliente" and "Plan actual"
  // on 2026-12-17), so a missing one is skipped instead of failing the sync.
  const colSociedadCliente = findHeaderIndex(headers, 'sociedad del cliente')
  const colPais = findHeaderIndex(headers, 'pais')
  const colCiudad = findHeaderIndex(headers, 'ciudad')
  const colIndustria = findHeaderIndex(headers, 'industria del cliente')
  const colKam = findHeaderIndex(headers, 'kam responsable')
  const colPlan = findHeaderIndex(headers, 'plan actual')
  const colFactoraje = findHeaderIndex(headers, 'factoraje')
  const colComentariosFactoraje = findHeaderIndex(headers, 'comentarios factoraje o pronto pago')
  const colSociedadHackuFactura = findHeaderIndex(headers, 'sociedad hacku (factura)')
  // Billing terms (spec 007): optional like the columns above.
  const colHunter = findHeaderIndex(headers, 'hunter responsable')
  const colDiasPago = findHeaderIndex(headers, 'dias de pago', { prefix: true })
  const colMoneda = findHeaderIndex(headers, 'moneda habitual')
  const colFechaInicio = findHeaderIndex(headers, 'fecha de inicio')

  // The 2 billing columns may not exist yet: create them at the end of row 1
  // (US4-AC4). The tax ID column is "NIT" in the sheet (older layouts may use
  // "Identificación fiscal"); a missing one is created as "NIT".
  let workingHeadersLength = headers.length
  function ensureOptionalHeader(label: string, normalizedTargets: string[]): number {
    for (const target of normalizedTargets) {
      const idx = findHeaderIndex(headers, target)
      if (idx >= 0) return idx
    }
    const newIdx = workingHeadersLength
    workingHeadersLength += 1
    writes.push({ range: `${QUOTED_SHEET_NAME}!${colLetter(newIdx)}1`, values: [[label]] })
    return newIdx
  }
  const colIdentificacionFiscal = ensureOptionalHeader('NIT', ['nit', 'identificacion fiscal'])
  const colCorreoFactura = ensureOptionalHeader('Correo factura electrónica', ['correo factura electronica'])

  const celular = customer.contacto_cobranza_celular?.trim() ?? ''
  const contactoNombre = customer.contacto_cobranza_nombre?.trim() ?? ''
  const contactoCorreo = customer.contacto_cobranza_email?.trim() ?? ''
  const identificacionFiscal = computeIdentificacionFiscal(customer)
  const correoFactura = customer.email?.trim() ?? ''
  const hunter = customer.hunter_responsable?.trim() ?? ''
  // Number, not text: the model computes with the payment days.
  const diasPago: SheetCellValue = customer.dias_pago === null || customer.dias_pago === undefined ? '' : customer.dias_pago
  const moneda = customer.moneda_habitual?.trim() ?? ''
  const fechaInicio = customer.fecha_inicio?.trim() ?? ''

  function findRowIndex(name: string): number {
    const target = normalizeText(name)
    if (!target) return -1
    for (let i = 1; i < values.length; i++) {
      if (normalizeText(values[i]?.[colNombreHackU]) === target) return i
    }
    return -1
  }

  let rowIndex = previousName ? findRowIndex(previousName) : -1
  let renamed = false
  if (rowIndex < 0) {
    rowIndex = findRowIndex(customer.nombre_cliente)
  } else {
    renamed = normalizeText(previousName) !== normalizeText(customer.nombre_cliente)
  }

  if (rowIndex >= 0) {
    // Existing row (found by previous or current name, whichever hit first):
    // only touch the 5 collections/billing columns (+ the name, when renamed).
    // Empty app values never overwrite the sheet: finance fills NIT and billing
    // emails by hand there, and most legacy app customers don't have them yet.
    const sheetRow = rowIndex + 1
    const pushIfValue = (col: number, value: SheetCellValue) => {
      if (value !== '') writes.push(cellWrite(col, sheetRow, value))
    }
    if (renamed) writes.push(cellWrite(colNombreHackU, sheetRow, customer.nombre_cliente))
    pushIfValue(colWhatsapp, celular)
    pushIfValue(colContactoNombre, contactoNombre)
    pushIfValue(colContactoCorreo, contactoCorreo)
    pushIfValue(colIdentificacionFiscal, identificacionFiscal)
    pushIfValue(colCorreoFactura, correoFactura)
    if (colHunter >= 0) pushIfValue(colHunter, hunter)
    if (colDiasPago >= 0) pushIfValue(colDiasPago, diasPago)
    // Currency and start date are derived, not typed by the user: only fill
    // them when finance hasn't (never overwrite a hand-filled cell).
    const pushIfEmptyCell = (col: number, value: string) => {
      if (col >= 0 && value && !(values[rowIndex]?.[col] ?? '').toString().trim()) {
        writes.push(cellWrite(col, sheetRow, value))
      }
    }
    pushIfEmptyCell(colMoneda, moneda)
    pushIfEmptyCell(colFechaInicio, fechaInicio)
    const editedColumns: Record<EditSyncedField, number> = {
      kam_responsable: colKam,
      pais: colPais,
      ciudad: colCiudad,
    }
    for (const field of editedFields) {
      const col = editedColumns[field]
      if (col >= 0) pushIfValue(col, customer[field]?.trim() ?? '')
    }
    return writes
  }

  // Not found by either name: append a brand-new row.
  const newRowNumber = values.length + 1
  writes.push(cellWrite(colNombreHackU, newRowNumber, customer.nombre_cliente))
  const pushIfPresent = (col: number, value: SheetCellValue) => {
    if (col >= 0) writes.push(cellWrite(col, newRowNumber, value))
  }
  pushIfPresent(colSociedadCliente, computeSociedadDelCliente(customer))
  pushIfPresent(colPais, customer.pais?.trim() ?? '')
  pushIfPresent(colCiudad, customer.ciudad?.trim() ?? '')
  pushIfPresent(colIndustria, customer.industria?.trim() ?? '')
  pushIfPresent(colKam, customer.kam_responsable?.trim() ?? '')
  pushIfPresent(colPlan, customer.plan_actual?.trim() ?? '')
  pushIfPresent(colFactoraje, computeFactorajeValue(customer))
  pushIfPresent(colComentariosFactoraje, customer.comentarios_factoraje?.trim() ?? '')
  pushIfPresent(colSociedadHackuFactura, customer.sociedad_cliente?.trim() ?? '')
  pushIfPresent(colHunter, hunter)
  pushIfPresent(colDiasPago, diasPago)
  pushIfPresent(colMoneda, moneda)
  pushIfPresent(colFechaInicio, fechaInicio)
  writes.push(cellWrite(colWhatsapp, newRowNumber, celular))
  writes.push(cellWrite(colContactoNombre, newRowNumber, contactoNombre))
  writes.push(cellWrite(colContactoCorreo, newRowNumber, contactoCorreo))
  writes.push(cellWrite(colIdentificacionFiscal, newRowNumber, identificacionFiscal))
  writes.push(cellWrite(colCorreoFactura, newRowNumber, correoFactura))
  return writes
}

/** A1 column letter(s) -> 0-based column index (inverse of colLetter). */
function colIndex(letters: string): number {
  let n = 0
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}

/**
 * Splits a plan into in-place writes and the new row (if any). The new row is
 * sent with the Sheets "append" call instead of a fixed row number: two
 * customers created at the same time both read the same row count, and
 * writing both at `values.length + 1` made one overwrite the other.
 */
export function splitNewRowForAppend(
  writes: SheetCellWrite[],
  newRowNumber: number
): { updates: SheetCellWrite[]; appendRow: SheetCellValue[] | null } {
  const updates: SheetCellWrite[] = []
  const cells: Array<[number, SheetCellValue]> = []
  for (const w of writes) {
    const m = w.range.match(/!([A-Z]+)(\d+)$/)
    if (m && Number(m[2]) === newRowNumber) cells.push([colIndex(m[1]), w.values[0][0]])
    else updates.push(w)
  }
  if (cells.length === 0) return { updates, appendRow: null }
  const row: SheetCellValue[] = new Array(Math.max(...cells.map(([i]) => i)) + 1).fill('')
  for (const [i, v] of cells) row[i] = v
  return { updates, appendRow: row }
}
