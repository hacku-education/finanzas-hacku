/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const updates: any[] = []
let currentStatus = 'borrador'
const mockCreateIncome = vi.fn(async () => ({ id: 'inc-1' }))

vi.mock('@/lib/api-auth', () => ({ verifyAlegraWebhook: () => true }))
vi.mock('@/actions/alegra.actions', () => ({
  createIncomeInvoiceFromRequest: (...args: unknown[]) => mockCreateIncome(...(args as [])),
}))
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => ({
    from: () => {
      const b: any = {}
      b.select = () => b
      b.eq = () => b
      b.single = () => Promise.resolve({ data: { id: 'req-1', status: currentStatus }, error: null })
      b.update = (payload: any) => {
        updates.push(payload)
        return { eq: () => Promise.resolve({ error: null }) }
      }
      return b
    },
  }),
}))

import { POST } from './route'

const RESOLUTION = 'Autorización de numeración de facturación N° 18764111126657 … Desde N° FVE2715 hasta FVE10000'

function post(body: any) {
  return POST(new Request('http://x/api/alegra-webhook', { method: 'POST', body: JSON.stringify(body) }) as any)
}

describe('Alegra webhook — invoice stamped (open)', () => {
  beforeEach(() => {
    updates.length = 0
    mockCreateIncome.mockClear()
    currentStatus = 'borrador'
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ pdf: 'https://pdf' }), { status: 200 })))
  })

  it('stores the real invoice number, not the DIAN resolution text', async () => {
    await post({ id: 2146, status: 'open', numberTemplate: { fullNumber: 'FVE3470', prefix: 'FVE', number: '3470', text: RESOLUTION } })
    expect(updates[0].status).toBe('facturada')
    expect(updates[0].alegra_numero_factura).toBe('FVE3470')
  })

  it('creates the income invoice when the request becomes facturada', async () => {
    await post({ id: 2146, status: 'open', numberTemplate: { fullNumber: 'FVE3470' } })
    expect(mockCreateIncome).toHaveBeenCalledWith('req-1')
  })

  it('does not create it again for a request that was already facturada', async () => {
    currentStatus = 'facturada'
    await post({ id: 2146, status: 'closed', numberTemplate: { fullNumber: 'FVE3470' } })
    expect(mockCreateIncome).not.toHaveBeenCalled()
  })

  it('still answers 200 if creating the income invoice fails', async () => {
    mockCreateIncome.mockRejectedValueOnce(new Error('db down'))
    const res = await post({ id: 2146, status: 'open', numberTemplate: { fullNumber: 'FVE3470' } })
    expect(res.status).toBe(200)
  })
})
