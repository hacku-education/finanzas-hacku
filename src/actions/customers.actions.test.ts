/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockCreateAlegraContact = vi.fn()
const mockUpdateAlegraContactEmail = vi.fn()
const mockGetAllAlegraContacts = vi.fn()

vi.mock('./alegra.actions', () => ({
  createAlegraContact: (...args: unknown[]) => mockCreateAlegraContact(...args),
  getAllAlegraContacts: (...args: unknown[]) => mockGetAllAlegraContacts(...args),
}))

const mockSyncCustomerToModel = vi.fn()
vi.mock('@/lib/alegra-client', () => ({
  updateAlegraContactEmail: (...args: unknown[]) => mockUpdateAlegraContactEmail(...args),
}))

vi.mock('@/lib/customer-model-sync', () => ({
  syncCustomerToModel: (...args: unknown[]) => mockSyncCustomerToModel(...args),
}))

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}))

/** Chainable fake query builder — every method but the terminal ones returns
 * itself, and the whole chain is awaitable (thenable), matching how
 * @supabase/supabase-js chains behave in this codebase. */
function makeQueryBuilder(result: { data?: any; error?: any }) {
  const builder: any = {}
  for (const method of ['select', 'insert', 'update', 'delete', 'eq', 'ilike', 'or', 'order', 'not']) {
    builder[method] = vi.fn(() => builder)
  }
  builder.limit = vi.fn(() => Promise.resolve(result))
  builder.single = vi.fn(() => Promise.resolve(result))
  builder.maybeSingle = vi.fn(() => Promise.resolve(result))
  builder.then = (onFulfilled: any, onRejected: any) => Promise.resolve(result).then(onFulfilled, onRejected)
  return builder
}

const mockFrom = vi.fn()
const mockGetUser = vi.fn(async () => ({ data: { user: { id: 'user-1' } } }))
const mockCreateClient = vi.fn(async () => ({ from: mockFrom, auth: { getUser: mockGetUser } }))
vi.mock('@/lib/supabase/server', () => ({
  createClient: () => mockCreateClient(),
}))

import { createCustomer, updateCustomer, applyBillingEmailChange, getCustomerBillingEmail, getCustomers } from './customers.actions'

const VALID_COLLECTIONS = {
  contacto_cobranza_nombre: 'Ana Pérez',
  contacto_cobranza_email: 'ana@dominio.co',
  contacto_cobranza_celular: '+57 300 123 4567',
}

beforeEach(() => {
  vi.clearAllMocks()
  mockSyncCustomerToModel.mockResolvedValue({ status: 'synced' })
  mockUpdateAlegraContactEmail.mockResolvedValue(undefined)
})

describe('createCustomer — collections contact validation (TC-001..004)', () => {
  it('rejects and writes nothing when contacto_cobranza_nombre is missing', async () => {
    await expect(
      createCustomer({ nombre_cliente: 'Acme', ...VALID_COLLECTIONS, contacto_cobranza_nombre: '' })
    ).rejects.toThrow(/cobranza/i)
    expect(mockFrom).not.toHaveBeenCalled()
  })

  it('rejects and writes nothing when contacto_cobranza_email is missing', async () => {
    await expect(
      createCustomer({ nombre_cliente: 'Acme', ...VALID_COLLECTIONS, contacto_cobranza_email: '' })
    ).rejects.toThrow(/cobranza/i)
    expect(mockFrom).not.toHaveBeenCalled()
  })

  it('rejects and writes nothing when contacto_cobranza_celular is missing', async () => {
    await expect(
      createCustomer({ nombre_cliente: 'Acme', ...VALID_COLLECTIONS, contacto_cobranza_celular: '' })
    ).rejects.toThrow(/cobranza/i)
    expect(mockFrom).not.toHaveBeenCalled()
  })

  it('reports all 3 missing fields, writes nothing', async () => {
    await expect(
      createCustomer({
        nombre_cliente: 'Acme',
        contacto_cobranza_nombre: '',
        contacto_cobranza_email: '',
        contacto_cobranza_celular: '',
      })
    ).rejects.toThrow()
    expect(mockFrom).not.toHaveBeenCalled()
  })

  it('creates successfully with all 3 collections fields present', async () => {
    const insertBuilder = makeQueryBuilder({ data: { id: 'new-id' }, error: null })
    const customerRow = { id: 'new-id', nombre_cliente: 'Acme', sociedad_cliente: null, ...VALID_COLLECTIONS }
    mockFrom.mockImplementation(() => makeQueryBuilder({ data: customerRow, error: null }))
    // First .from() call is the insert — override just that one.
    mockFrom.mockImplementationOnce(() => insertBuilder)

    const result = await createCustomer({ nombre_cliente: 'Acme', dias_pago: 30, ...VALID_COLLECTIONS })
    expect(result.id).toBe('new-id')
    expect(insertBuilder.insert).toHaveBeenCalled()
  })
})

describe('createCustomer / updateCustomer — billing terms (spec 007)', () => {
  // TC-003/TC-006: payment days are mandatory, whole and 0-365, on the server too.
  it.each([undefined, '', -1, 1.5, 366, 'abc', '30 días'])('rejects dias_pago=%s and writes nothing', async (dias) => {
    await expect(
      createCustomer({ nombre_cliente: 'Acme', dias_pago: dias, ...VALID_COLLECTIONS })
    ).rejects.toThrow(/días de pago/i)
    expect(mockFrom).not.toHaveBeenCalled()
  })

  // TC-009/TC-012: currency from the sociedad and the phone stored as "+<code> <digits>".
  it('stores the sociedad currency and the normalized phone on create', async () => {
    const insertBuilder = makeQueryBuilder({ data: { id: 'new-id', created_at: '2026-12-22T15:00:00Z' }, error: null })
    mockFrom.mockImplementation(() => makeQueryBuilder({ data: [], error: null }))
    mockFrom.mockImplementationOnce(() => insertBuilder)

    await createCustomer({
      nombre_cliente: 'Acme',
      sociedad_cliente: 'hackÜ LLC',
      dias_pago: '0',
      ...VALID_COLLECTIONS,
      contacto_cobranza_celular: '+1 (305) 555-0100',
    })
    const inserted = insertBuilder.insert.mock.calls[0][0]
    expect(inserted.moneda_default).toBe('USD')
    expect(inserted.dias_pago).toBe(0)
    expect(inserted.contacto_cobranza_celular).toBe('+1 3055550100')
  })

  // TC-007: an old customer without payment days can't be saved until they're filled.
  it('rejects editing a customer that still has no dias_pago', async () => {
    const fetchBuilder = makeQueryBuilder({
      data: { id: 'c1', nombre_cliente: 'Acme', sociedad_cliente: null, dias_pago: null, ...VALID_COLLECTIONS },
      error: null,
    })
    mockFrom.mockReturnValue(fetchBuilder)

    await expect(updateCustomer('c1', { ciudad: 'Bogotá' })).rejects.toThrow(/días de pago/i)
    expect(fetchBuilder.update).not.toHaveBeenCalled()
  })
})

describe('updateCustomer — collections contact validation (TC-006, TC-007)', () => {
  it('rejects an edit that leaves collections contact incomplete, keeps the DB unchanged', async () => {
    const currentCustomer = {
      id: 'c1',
      nombre_cliente: 'Acme',
      sociedad_cliente: null,
      contacto_cobranza_nombre: '',
      contacto_cobranza_email: '',
      contacto_cobranza_celular: '',
    }
    const fetchBuilder = makeQueryBuilder({ data: currentCustomer, error: null })
    mockFrom.mockReturnValue(fetchBuilder)

    await expect(updateCustomer('c1', { ciudad: 'Bogotá' })).rejects.toThrow(/cobranza/i)
    expect(fetchBuilder.update).not.toHaveBeenCalled()
  })
})

describe('applyBillingEmailChange (TC-043, TC-044, TC-047, TC-049)', () => {
  const customerUpdateBuilder = () => makeQueryBuilder({ data: null, error: null })

  it('rejects callers without a session before touching Alegra (TC-075)', async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null } } as any)
    await expect(
      applyBillingEmailChange({ sociedad: 'hackÜ SAS', alegraContactId: '123', clientName: 'Acme', email: 'new@x.co' })
    ).rejects.toThrow('Sesión expirada')
    expect(mockUpdateAlegraContactEmail).not.toHaveBeenCalled()
    expect(mockFrom).not.toHaveBeenCalled()
  })

  it('rejects an invalid email before touching Alegra', async () => {
    await expect(
      applyBillingEmailChange({ sociedad: 'hackÜ SAS', alegraContactId: '123', clientName: 'Acme', email: 'new@x' })
    ).rejects.toThrow('Correo inválido')
    expect(mockUpdateAlegraContactEmail).not.toHaveBeenCalled()
  })

  it('TC-043/080: updates the Alegra contact before touching the local customer', async () => {
    const calls: string[] = []
    mockUpdateAlegraContactEmail.mockImplementation(async () => {
      calls.push('alegra')
    })
    mockFrom.mockImplementation(() => {
      calls.push('customer-update')
      return customerUpdateBuilder()
    })

    await applyBillingEmailChange({
      sociedad: 'hackÜ SAS',
      alegraContactId: '123',
      clientName: 'Acme',
      email: 'new@x.co',
    })

    expect(mockUpdateAlegraContactEmail).toHaveBeenCalledWith('123', 'new@x.co')
    expect(calls).toEqual(['alegra', 'customer-update'])
  })

  // TC-044
  it('propagates the Alegra failure and never touches the local customer', async () => {
    mockUpdateAlegraContactEmail.mockRejectedValue(new Error('Alegra API error (500): boom'))

    await expect(
      applyBillingEmailChange({ sociedad: 'hackÜ SAS', alegraContactId: '123', clientName: 'Acme', email: 'new@x.co' })
    ).rejects.toThrow(/Alegra API error/)
    expect(mockFrom).not.toHaveBeenCalled()
  })

  // TC-047: Alegra contact with no linked app customer -> only Alegra, nothing in customers
  it('does not touch any app customer when the Alegra contact is not linked to one', async () => {
    const builder = makeQueryBuilder({ data: null, error: null })
    mockFrom.mockReturnValue(builder)

    await applyBillingEmailChange({ sociedad: 'hackÜ SAS', alegraContactId: '999', clientName: 'Acme', email: 'new@x.co' })

    expect(mockUpdateAlegraContactEmail).toHaveBeenCalled()
    expect(builder.update).toHaveBeenCalledWith({ email: 'new@x.co' })
    expect(builder.eq).toHaveBeenCalledWith('alegra_contact_id', '999')
  })

  // TC-049: other sociedad -> never calls Alegra, only updates the app customer by name
  it('never calls Alegra for a non-SAS sociedad; updates the matching app customer by name', async () => {
    const builder = makeQueryBuilder({ data: [{ id: 'cust-1', nombre_cliente: 'Acme LLC' }], error: null })
    mockFrom.mockReturnValue(builder)

    await applyBillingEmailChange({ sociedad: 'hackÜ LLC', alegraContactId: 'local-0', clientName: 'Acme LLC', email: 'new@x.co' })

    expect(mockUpdateAlegraContactEmail).not.toHaveBeenCalled()
    expect(builder.update).toHaveBeenCalledWith({ email: 'new@x.co' })
    expect(builder.eq).toHaveBeenCalledWith('id', 'cust-1')
  })

  it('does nothing when the email is empty', async () => {
    const result = await applyBillingEmailChange({ sociedad: 'hackÜ SAS', alegraContactId: '1', clientName: 'Acme', email: '  ' })
    expect(result).toEqual({ updated: false })
    expect(mockUpdateAlegraContactEmail).not.toHaveBeenCalled()
    expect(mockFrom).not.toHaveBeenCalled()
  })
})

describe('getCustomerBillingEmail — names with punctuation', () => {
  it('finds a customer whose name has parentheses (prod bug 2026-12-17)', async () => {
    const builder = makeQueryBuilder({
      data: [{ nombre_cliente: 'ZZ PRUEBA COBRANZA (BORRAR)', email: 'facturas@prueba.test' }],
      error: null,
    })
    mockFrom.mockImplementation(() => builder)
    const email = await getCustomerBillingEmail({ name: 'ZZ PRUEBA COBRANZA (BORRAR)' })
    expect(email).toBe('facturas@prueba.test')
    expect(builder.ilike).toHaveBeenCalledWith('nombre_cliente', '%COBRANZA%')
  })
})

describe('getCustomers — more than 1000 customers', () => {
  it('reads every page instead of stopping at the 1000-row API limit', async () => {
    const rows = Array.from({ length: 1020 }, (_, i) => ({ id: String(i), nombre_cliente: `C${String(i).padStart(4, '0')}` }))
    const ranges: Array<[number, number]> = []
    mockFrom.mockImplementation(() => {
      const builder: any = {}
      for (const m of ['select', 'order', 'eq', 'or']) builder[m] = vi.fn(() => builder)
      builder.range = vi.fn((from: number, to: number) => {
        ranges.push([from, to])
        return Promise.resolve({ data: rows.slice(from, to + 1), error: null })
      })
      return builder
    })
    const result = await getCustomers()
    expect(result).toHaveLength(1020)
    expect(ranges).toEqual([[0, 999], [1000, 1999]])
  })
})

describe('updateCustomer — edited fields reach the Customer List', () => {
  it('passes only the KAM/país/ciudad that changed in this edit to the sheet sync', async () => {
    const current = { id: 'c1', nombre_cliente: 'Acme', sociedad_cliente: null, kam_responsable: 'Pilar', pais: 'Colombia', ciudad: 'Bogotá', dias_pago: 30, ...VALID_COLLECTIONS }
    mockFrom.mockReturnValue(makeQueryBuilder({ data: current, error: null }))

    await updateCustomer('c1', { kam_responsable: 'Mateo', pais: 'Colombia', ciudad: ' Bogotá ' })
    const [, , editedFields] = mockSyncCustomerToModel.mock.calls[0]
    expect(editedFields).toEqual(['kam_responsable'])
  })
})
