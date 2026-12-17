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
}

export interface SheetCellWrite {
  range: string
  values: string[][]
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

function cellWrite(colIndex: number, rowNumber: number, value: string): SheetCellWrite {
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
 * in place instead of creating a duplicate row.
 */
export function planCustomerListWrite(
  values: string[][],
  customer: CustomerForSync,
  previousName?: string | null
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
  const colSociedadCliente = requireHeaderIndex(headers, 'Sociedad del cliente', 'sociedad del cliente')
  const colPais = requireHeaderIndex(headers, 'País', 'pais')
  const colCiudad = requireHeaderIndex(headers, 'Ciudad', 'ciudad')
  const colIndustria = requireHeaderIndex(headers, 'Industria del cliente', 'industria del cliente')
  const colKam = requireHeaderIndex(headers, 'KAM Responsable', 'kam responsable')
  const colPlan = requireHeaderIndex(headers, 'Plan actual', 'plan actual')
  const colFactoraje = requireHeaderIndex(headers, 'Factoraje', 'factoraje')
  const colComentariosFactoraje = requireHeaderIndex(
    headers,
    'Comentarios factoraje o pronto pago',
    'comentarios factoraje o pronto pago'
  )
  const colSociedadHackuFactura = requireHeaderIndex(headers, 'Sociedad hackÜ (factura)', 'sociedad hacku (factura)')

  // The 2 billing columns may not exist yet: create them at the end of row 1
  // (US4-AC4). Order matters: Identificación fiscal first, then Correo
  // factura electrónica, as listed in the spec.
  let workingHeadersLength = headers.length
  function ensureOptionalHeader(label: string, normalizedTarget: string): number {
    const idx = findHeaderIndex(headers, normalizedTarget)
    if (idx >= 0) return idx
    const newIdx = workingHeadersLength
    workingHeadersLength += 1
    writes.push({ range: `${QUOTED_SHEET_NAME}!${colLetter(newIdx)}1`, values: [[label]] })
    return newIdx
  }
  const colIdentificacionFiscal = ensureOptionalHeader('Identificación fiscal', 'identificacion fiscal')
  const colCorreoFactura = ensureOptionalHeader('Correo factura electrónica', 'correo factura electronica')

  const celular = customer.contacto_cobranza_celular?.trim() ?? ''
  const contactoNombre = customer.contacto_cobranza_nombre?.trim() ?? ''
  const contactoCorreo = customer.contacto_cobranza_email?.trim() ?? ''
  const identificacionFiscal = computeIdentificacionFiscal(customer)
  const correoFactura = customer.email?.trim() ?? ''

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
    const sheetRow = rowIndex + 1
    if (renamed) writes.push(cellWrite(colNombreHackU, sheetRow, customer.nombre_cliente))
    writes.push(cellWrite(colWhatsapp, sheetRow, celular))
    writes.push(cellWrite(colContactoNombre, sheetRow, contactoNombre))
    writes.push(cellWrite(colContactoCorreo, sheetRow, contactoCorreo))
    writes.push(cellWrite(colIdentificacionFiscal, sheetRow, identificacionFiscal))
    writes.push(cellWrite(colCorreoFactura, sheetRow, correoFactura))
    return writes
  }

  // Not found by either name: append a brand-new row.
  const newRowNumber = values.length + 1
  writes.push(cellWrite(colNombreHackU, newRowNumber, customer.nombre_cliente))
  writes.push(cellWrite(colSociedadCliente, newRowNumber, computeSociedadDelCliente(customer)))
  writes.push(cellWrite(colPais, newRowNumber, customer.pais?.trim() ?? ''))
  writes.push(cellWrite(colCiudad, newRowNumber, customer.ciudad?.trim() ?? ''))
  writes.push(cellWrite(colIndustria, newRowNumber, customer.industria?.trim() ?? ''))
  writes.push(cellWrite(colKam, newRowNumber, customer.kam_responsable?.trim() ?? ''))
  writes.push(cellWrite(colPlan, newRowNumber, customer.plan_actual?.trim() ?? ''))
  writes.push(cellWrite(colFactoraje, newRowNumber, computeFactorajeValue(customer)))
  writes.push(cellWrite(colComentariosFactoraje, newRowNumber, customer.comentarios_factoraje?.trim() ?? ''))
  writes.push(cellWrite(colSociedadHackuFactura, newRowNumber, customer.sociedad_cliente?.trim() ?? ''))
  writes.push(cellWrite(colWhatsapp, newRowNumber, celular))
  writes.push(cellWrite(colContactoNombre, newRowNumber, contactoNombre))
  writes.push(cellWrite(colContactoCorreo, newRowNumber, contactoCorreo))
  writes.push(cellWrite(colIdentificacionFiscal, newRowNumber, identificacionFiscal))
  writes.push(cellWrite(colCorreoFactura, newRowNumber, correoFactura))
  return writes
}
