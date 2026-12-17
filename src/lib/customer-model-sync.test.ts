import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { CustomerForSync } from '@/lib/customer-list-sync'

const mockGetSheetValues = vi.fn()
const mockBatchUpdateSheetValues = vi.fn()

vi.mock('@/lib/google-sheets', () => ({
  getSheetValues: (...args: unknown[]) => mockGetSheetValues(...args),
  batchUpdateSheetValues: (...args: unknown[]) => mockBatchUpdateSheetValues(...args),
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(),
}))

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}))

import { syncCustomerToModel } from './customer-model-sync'

function baseCustomer(): CustomerForSync {
  return {
    nombre_cliente: 'Acme Corp',
    contacto_cobranza_nombre: 'Ana Pérez',
    contacto_cobranza_email: 'ana@acme.com',
    contacto_cobranza_celular: '+57 300 123 4567',
  }
}

const ORIGINAL_ENV = { ...process.env }

function setEnv(vars: Record<string, string | undefined>) {
  for (const [k, v] of Object.entries(vars)) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
}

describe('syncCustomerToModel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env = { ...ORIGINAL_ENV }
    setEnv({
      GOOGLE_SA_CLIENT_EMAIL: 'sa@example.com',
      GOOGLE_SA_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----\\nabc\\n-----END PRIVATE KEY-----',
      CUSTOMER_LIST_SPREADSHEET_ID: 'sheet-id',
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    process.env = { ...ORIGINAL_ENV }
  })

  // TC-064
  it('reports an error without throwing when the sheet denies access', async () => {
    mockGetSheetValues.mockRejectedValue(new Error('Error leyendo la hoja (403): forbidden'))
    const result = await syncCustomerToModel(baseCustomer())
    expect(result.status).toBe('error')
    expect(result).toMatchObject({ status: 'error' })
    if (result.status === 'error') expect(result.error).toContain('403')
  })

  // TC-065
  it('reports a clear error when credentials are not configured, never a crash', async () => {
    setEnv({ GOOGLE_SA_CLIENT_EMAIL: undefined, GOOGLE_SA_PRIVATE_KEY: undefined, CUSTOMER_LIST_SPREADSHEET_ID: undefined })
    const result = await syncCustomerToModel(baseCustomer())
    expect(result).toEqual({ status: 'error', error: 'Sincronización con el modelo no configurada' })
    expect(mockGetSheetValues).not.toHaveBeenCalled()
  })

  // TC-066
  it('reports an error on a quota error from Google', async () => {
    mockGetSheetValues.mockRejectedValue(new Error('Error leyendo la hoja (429): quota exceeded'))
    const result = await syncCustomerToModel(baseCustomer())
    expect(result.status).toBe('error')
    if (result.status === 'error') expect(result.error).toContain('429')
  })

  // TC-073
  it('gives up after the 5s hard timeout instead of hanging the save', async () => {
    vi.useFakeTimers()
    mockGetSheetValues.mockImplementation(
      (_id: string, _range: string, _creds: unknown, signal?: AbortSignal) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener('abort', () => {
            const err = new Error('aborted')
            err.name = 'AbortError'
            reject(err)
          })
        })
    )
    const promise = syncCustomerToModel(baseCustomer())
    await vi.advanceTimersByTimeAsync(5000)
    const result = await promise
    expect(result).toEqual({ status: 'error', error: 'La hoja tardó demasiado en responder (más de 5 s)' })
  })

  // TC-074
  it('never leaks the service account credentials in the result or in logs', async () => {
    const secret = 'SENTINEL-PRIVATE-KEY-xyz123'
    setEnv({ GOOGLE_SA_PRIVATE_KEY: secret })
    mockGetSheetValues.mockRejectedValue(new Error('Error leyendo la hoja (403): forbidden'))
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const result = await syncCustomerToModel(baseCustomer())

    expect(JSON.stringify(result)).not.toContain(secret)
    const loggedText = errorSpy.mock.calls.map((call) => call.join(' ')).join(' ')
    expect(loggedText).not.toContain(secret)
    errorSpy.mockRestore()
  })
})
