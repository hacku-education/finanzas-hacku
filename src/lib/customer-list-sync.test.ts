import { describe, it, expect } from 'vitest'
import { planCustomerListWrite, colLetter, computeFactorajeValue, type CustomerForSync } from './customer-list-sync'

// Real header row (A..AD), per spec §7 (verified against the sheet by the Guardian).
const HEADERS = [
  'Nombre hackU', // A
  'Sociedad del cliente', // B
  'País', // C
  'Ciudad', // D
  'Industria del cliente', // E
  'KAM Responsable', // F
  'Hunter\nResponsable', // G
  'Telefono', // H
  'Facturación anual', // I
  'Más de un país', // J
  'Más de una ciudad', // K
  'Cantidad de empleados', // L
  'Años de existencia', // M
  'Origen del Cliente', // N
  'Fecha de inicio', // O
  '¿De quién es el contenido que usa?', // P
  'Tema del contenido', // Q
  'Caso de uso', // R
  'Validación de nombre', // S
  'Plan actual', // T
  'Factoraje', // U
  'Comentarios factoraje o pronto pago', // V
  'Sociedad hackÜ (factura)', // W
  'Moneda habitual', // X
  'Días de pago (condición)', // Y
  'WhatsApp', // Z
  'Nombre del contacto que coordina pagos', // AA
  'Correo electronico del contacto que coord…', // AB
  'observaciones', // AC
  'Verificación', // AD
]

function emptyRow(): string[] {
  return new Array(HEADERS.length).fill('')
}

function baseCustomer(overrides: Partial<CustomerForSync> = {}): CustomerForSync {
  return {
    nombre_cliente: 'Acme Corp',
    contacto_cobranza_nombre: 'Ana Pérez',
    contacto_cobranza_email: 'ana@acme.com',
    contacto_cobranza_celular: '+57 300 123 4567',
    email: 'facturacion@acme.com',
    ...overrides,
  }
}

function cellAt(writes: ReturnType<typeof planCustomerListWrite>, range: string): string | number | undefined {
  return writes.find((w) => w.range === range)?.values[0][0]
}

describe('colLetter', () => {
  it('maps indices to A1 column letters', () => {
    expect(colLetter(0)).toBe('A')
    expect(colLetter(25)).toBe('Z')
    expect(colLetter(26)).toBe('AA')
    expect(colLetter(29)).toBe('AD')
  })
})

describe('computeFactorajeValue', () => {
  it('returns Factoraje / Pronto Pago / No', () => {
    expect(computeFactorajeValue({ tiene_factoraje: true, pronto_pago: false })).toBe('Factoraje')
    expect(computeFactorajeValue({ tiene_factoraje: false, pronto_pago: true })).toBe('Pronto Pago')
    expect(computeFactorajeValue({ tiene_factoraje: false, pronto_pago: false })).toBe('No')
  })
})

describe('planCustomerListWrite — existing row', () => {
  // TC-052
  it('writes the 5 collections/billing columns for a name match ignoring case/extra spaces', () => {
    const values = [HEADERS, (() => { const r = emptyRow(); r[0] = '  ACME   Corp '; return r })()]
    const writes = planCustomerListWrite(values, baseCustomer({ nombre_cliente: 'Acme Corp', numero_identificacion: '900123456', tipo_identificacion: 'NIT', dv: '7' }))

    expect(cellAt(writes, "'Customer List'!Z2")).toBe('+57 300 123 4567') // WhatsApp
    expect(cellAt(writes, "'Customer List'!AA2")).toBe('Ana Pérez') // Nombre contacto
    expect(cellAt(writes, "'Customer List'!AB2")).toBe('ana@acme.com') // Correo contacto
    expect(cellAt(writes, "'Customer List'!AE2")).toBe('900123456-7') // NIT (new col)
    expect(cellAt(writes, "'Customer List'!AF2")).toBe('facturacion@acme.com') // Correo factura (new col)
    // No new row was added.
    expect(writes.some((w) => w.range.endsWith('!A3'))).toBe(false)
  })

  // TC-053
  it('does not touch any other column of the existing row', () => {
    const row = emptyRow()
    row[0] = 'Acme Corp'
    row[5] = 'Mariana' // KAM Responsable
    row[19] = 'PRO' // Plan actual
    const values = [HEADERS, row]
    const writes = planCustomerListWrite(values, baseCustomer())
    const touchedCols = new Set(writes.map((w) => w.range.split('!')[1].replace(/\d+$/, '')))
    expect(touchedCols).toEqual(new Set(['Z', 'AA', 'AB', 'AE', 'AF']))
  })
})

describe('planCustomerListWrite — existing row keeps sheet data', () => {
  it('never blanks NIT or billing email filled by hand in the sheet', () => {
    const row = emptyRow()
    row[0] = 'COMFAMA'
    row[30] = '890900841-9'
    row[31] = 'facturas@comfama.test'
    const headers = [...HEADERS, 'NIT', 'Correo factura electrónica']
    const writes = planCustomerListWrite([headers, row], baseCustomer({ nombre_cliente: 'COMFAMA', numero_identificacion: null, email: null }))
    expect(writes.some((w) => w.range.startsWith("'Customer List'!AE"))).toBe(false)
    expect(writes.some((w) => w.range.startsWith("'Customer List'!AF"))).toBe(false)
    expect(cellAt(writes, "'Customer List'!Z2")).toBe('+57 300 123 4567')
  })
})

describe('planCustomerListWrite — new row (US4-AC2)', () => {
  // TC-055
  it('adds a full new row when the name does not exist', () => {
    const values = [HEADERS]
    const writes = planCustomerListWrite(
      values,
      baseCustomer({
        nombre_cliente: 'Nuevo SA',
        pais: 'Colombia',
        ciudad: 'Bogotá',
        industria: 'Retail',
        kam_responsable: 'Mariana',
        plan_actual: 'PRO',
        sociedad_cliente: 'hackÜ SAS',
        razones_sociales: null,
      })
    )
    expect(cellAt(writes, "'Customer List'!A2")).toBe('Nuevo SA')
    expect(cellAt(writes, "'Customer List'!B2")).toBe('Nuevo SA') // no business name -> falls back to customer name
    expect(cellAt(writes, "'Customer List'!C2")).toBe('Colombia')
    expect(cellAt(writes, "'Customer List'!D2")).toBe('Bogotá')
    expect(cellAt(writes, "'Customer List'!E2")).toBe('Retail')
    expect(cellAt(writes, "'Customer List'!F2")).toBe('Mariana')
    expect(cellAt(writes, "'Customer List'!T2")).toBe('PRO')
    expect(cellAt(writes, "'Customer List'!W2")).toBe('hackÜ SAS')
  })

  it('uses the first razón social as "Sociedad del cliente" when present', () => {
    const values = [HEADERS]
    const writes = planCustomerListWrite(
      values,
      baseCustomer({ nombre_cliente: 'Trophe', razones_sociales: ['TROPHE INGREDIENTES', 'OTRA SA'] })
    )
    expect(cellAt(writes, "'Customer List'!B2")).toBe('TROPHE INGREDIENTES')
  })

  // TC-056
  it('writes Factoraje as Factoraje/Pronto Pago/No', () => {
    const withFactoraje = planCustomerListWrite([HEADERS], baseCustomer({ nombre_cliente: 'A', tiene_factoraje: true }))
    const withProntoPago = planCustomerListWrite([HEADERS], baseCustomer({ nombre_cliente: 'B', pronto_pago: true }))
    const withNeither = planCustomerListWrite([HEADERS], baseCustomer({ nombre_cliente: 'C' }))
    expect(cellAt(withFactoraje, "'Customer List'!U2")).toBe('Factoraje')
    expect(cellAt(withProntoPago, "'Customer List'!U2")).toBe('Pronto Pago')
    expect(cellAt(withNeither, "'Customer List'!U2")).toBe('No')
  })
})

describe('planCustomerListWrite — rename (US4-AC3)', () => {
  // TC-057
  it('looks up by the previous name and updates it in place, no duplicate row', () => {
    const row = emptyRow()
    row[0] = 'Viejo SA'
    const values = [HEADERS, row]
    const writes = planCustomerListWrite(values, baseCustomer({ nombre_cliente: 'Nuevo SA' }), 'Viejo SA')
    expect(cellAt(writes, "'Customer List'!A2")).toBe('Nuevo SA')
    expect(writes.some((w) => w.range.endsWith('!A3'))).toBe(false)
  })

  // TC-058
  it('falls back to the current name when the previous one is not found', () => {
    const row = emptyRow()
    row[0] = 'Nuevo SA'
    const values = [HEADERS, row]
    const writes = planCustomerListWrite(values, baseCustomer({ nombre_cliente: 'Nuevo SA' }), 'Viejo SA')
    // No rename write (row found directly by the current name) and no new row.
    expect(writes.some((w) => w.range.endsWith('!A2'))).toBe(false)
    expect(writes.some((w) => w.range.endsWith('!A3'))).toBe(false)
  })

  // TC-059
  it('adds a new row when neither the previous nor the current name exist', () => {
    const values = [HEADERS]
    const writes = planCustomerListWrite(values, baseCustomer({ nombre_cliente: 'Nuevo SA' }), 'Viejo SA')
    expect(cellAt(writes, "'Customer List'!A2")).toBe('Nuevo SA')
  })
})

describe('planCustomerListWrite — optional headers (US4-AC4)', () => {
  // TC-060
  it('creates the 2 missing headers at the end of row 1, in order', () => {
    const values = [HEADERS, emptyRow()]
    const writes = planCustomerListWrite(values, baseCustomer({ nombre_cliente: 'Acme Corp' }))
    expect(cellAt(writes, "'Customer List'!AE1")).toBe('NIT')
    expect(cellAt(writes, "'Customer List'!AF1")).toBe('Correo factura electrónica')
  })

  // TC-061
  it('does not duplicate headers that already exist', () => {
    const headersWithBoth = [...HEADERS, 'Identificación fiscal', 'Correo factura electrónica']
    const row = emptyRow()
    row.push('', '')
    const values = [headersWithBoth, row]
    const writes = planCustomerListWrite(values, baseCustomer({ nombre_cliente: '' }))
    expect(writes.some((w) => w.range.startsWith("'Customer List'!AE1"))).toBe(false)
    expect(writes.some((w) => w.range.startsWith("'Customer List'!AF1"))).toBe(false)
  })
})

describe('planCustomerListWrite — current sheet layout (2026-12-17)', () => {
  // Real row 1 read from the model on 2026-12-17: "NIT" and "Correo factura
  // electrónica" already exist; "Industria del cliente" and "Plan actual" are blank.
  const CURRENT = ['Nombre hackU', 'Sociedad del cliente', 'País', 'Ciudad', 'NIT', 'KAM Responsable', 'Hunter Responsable', 'Telefono', '', '', '', '', '', '', 'Fecha de inicio', '', '', '', 'Validación de nombre', '', 'Factoraje', 'Comentarios factoraje o pronto pago', 'Sociedad hackÜ (factura)', 'Moneda habitual', 'Días de pago (condición)', 'WhatsApp', 'Nombre del contacto que coordina pagos', 'Correo electronico del contacto que coordina los pagos', 'Correo factura electrónica']

  it('reuses the NIT and billing email columns and skips blank headers on a new row', () => {
    const writes = planCustomerListWrite([CURRENT], baseCustomer({ nombre_cliente: 'Acme Corp', numero_identificacion: '900123456', tipo_identificacion: 'NIT', dv: '7' }))
    expect(writes.some((w) => w.range.endsWith('1'))).toBe(false) // no header created
    expect(cellAt(writes, "'Customer List'!E2")).toBe('900123456-7') // NIT
    expect(cellAt(writes, "'Customer List'!AB2")).toBeDefined() // collections email
    expect(cellAt(writes, "'Customer List'!AC2")).toBeDefined() // billing email
  })
})

describe('planCustomerListWrite — moved columns (US4-AC5)', () => {
  // TC-062
  it('writes under the right header even when columns are reordered', () => {
    const reordered = ['WhatsApp', 'Nombre hackU', 'Nombre del contacto que coordina pagos', 'Correo electronico del contacto que coordina pagos', 'Sociedad del cliente', 'País', 'Ciudad', 'Industria del cliente', 'KAM Responsable', 'Plan actual', 'Factoraje', 'Comentarios factoraje o pronto pago', 'Sociedad hackÜ (factura)']
    const values = [reordered]
    const writes = planCustomerListWrite(values, baseCustomer({ nombre_cliente: 'Acme Corp' }))
    expect(cellAt(writes, "'Customer List'!A2")).toBe('+57 300 123 4567') // WhatsApp is col A here
    expect(cellAt(writes, "'Customer List'!B2")).toBe('Acme Corp') // Nombre hackU is col B here
  })
})

describe('planCustomerListWrite — duplicate rows (edge)', () => {
  // TC-063
  it('updates only the first row with a matching name', () => {
    const row1 = emptyRow()
    row1[0] = 'Acme'
    const row2 = emptyRow()
    row2[0] = 'Acme'
    const values = [HEADERS, row1, row2]
    const writes = planCustomerListWrite(values, baseCustomer({ nombre_cliente: 'Acme' }))
    expect(writes.some((w) => w.range.endsWith('2'))).toBe(true)
    expect(writes.some((w) => /[A-Z]3$/.test(w.range.split('!')[1]))).toBe(false)
  })
})

describe('planCustomerListWrite — required headers missing', () => {
  it('throws a clear error naming the missing column instead of guessing', () => {
    const brokenHeaders = HEADERS.filter((h) => h !== 'WhatsApp')
    expect(() => planCustomerListWrite([brokenHeaders], baseCustomer())).toThrow(/WhatsApp/)
  })
})

// TC-076: sheet id / tab / header row are enforced by the orchestrator
// (src/lib/customer-model-sync.ts), not by this pure module.

describe('planCustomerListWrite — billing terms (spec 007)', () => {
  const terms = { hunter_responsable: 'Melissa', dias_pago: 30, moneda_habitual: 'COP', fecha_inicio: 'Dec/26' }

  // TC-020: a new row carries Hunter, payment days (as a number), currency and start date.
  it('writes the 4 billing-term columns on a new row', () => {
    const writes = planCustomerListWrite([HEADERS], baseCustomer(terms))
    expect(cellAt(writes, "'Customer List'!G2")).toBe('Melissa')
    expect(cellAt(writes, "'Customer List'!Y2")).toBe(30)
    expect(cellAt(writes, "'Customer List'!X2")).toBe('COP')
    expect(cellAt(writes, "'Customer List'!O2")).toBe('Dec/26')
  })

  // TC-021/TC-022: on an existing row Hunter/days follow the app, but currency
  // and start date only fill empty cells (finance's hand-filled values stay).
  it('updates Hunter and days, and fills only empty currency/start date cells', () => {
    const row = emptyRow()
    row[0] = 'Acme Corp'
    row[6] = 'Paola'
    row[24] = '60'
    row[23] = 'USD'
    const writes = planCustomerListWrite([HEADERS, row], baseCustomer(terms))
    expect(cellAt(writes, "'Customer List'!G2")).toBe('Melissa')
    expect(cellAt(writes, "'Customer List'!Y2")).toBe(30)
    expect(cellAt(writes, "'Customer List'!X2")).toBeUndefined()
    expect(cellAt(writes, "'Customer List'!O2")).toBe('Dec/26')
  })

  it('never blanks Hunter or days on an existing row when the app has none', () => {
    const row = emptyRow()
    row[0] = 'Acme Corp'
    row[6] = 'Paola'
    row[24] = '60'
    const writes = planCustomerListWrite([HEADERS, row], baseCustomer())
    expect(cellAt(writes, "'Customer List'!G2")).toBeUndefined()
    expect(cellAt(writes, "'Customer List'!Y2")).toBeUndefined()
  })
})

describe('planCustomerListWrite — fields edited in the app', () => {
  function existingRow() {
    const row = emptyRow()
    row[0] = 'Acme Corp'
    row[2] = 'Colombia'
    row[3] = 'Bogotá'
    row[5] = 'Pilar'
    return row
  }

  it('updates KAM, país and ciudad on an existing row when they were edited', () => {
    const customer = baseCustomer({ kam_responsable: 'Mateo', pais: 'México', ciudad: 'CDMX' })
    const writes = planCustomerListWrite([HEADERS, existingRow()], customer, null, ['kam_responsable', 'pais', 'ciudad'])
    expect(cellAt(writes, "'Customer List'!F2")).toBe('Mateo')
    expect(cellAt(writes, "'Customer List'!C2")).toBe('México')
    expect(cellAt(writes, "'Customer List'!D2")).toBe('CDMX')
  })

  it('leaves KAM, país and ciudad alone when the edit did not change them', () => {
    const customer = baseCustomer({ kam_responsable: 'Mateo', pais: 'México', ciudad: 'CDMX' })
    const writes = planCustomerListWrite([HEADERS, existingRow()], customer, null, [])
    for (const col of ['C', 'D', 'F']) expect(cellAt(writes, `'Customer List'!${col}2`)).toBeUndefined()
  })

  it('never blanks a cell when the edited value is empty', () => {
    const customer = baseCustomer({ kam_responsable: '' })
    const writes = planCustomerListWrite([HEADERS, existingRow()], customer, null, ['kam_responsable'])
    expect(cellAt(writes, "'Customer List'!F2")).toBeUndefined()
  })
})
