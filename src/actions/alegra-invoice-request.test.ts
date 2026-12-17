import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }))
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/alegra-client', () => ({ alegraFetch: vi.fn() }))

import { createAlegraInvoiceRequest } from './alegra.actions'

const baseRequest = {
  alegra_client_id: '123',
  alegra_client_name: 'Acme',
  sociedad: 'hackÜ SAS',
  moneda: 'COP',
  fecha_emision: '2026-12-17',
  fecha_vencimiento: '2026-12-27',
  items: [],
  subtotal: 0,
  impuestos: 0,
  total: 0,
  solicitante_email: 'user@hacku.co',
  solicitante_nombre: 'User',
}

describe('createAlegraInvoiceRequest — correo_factura validation (TC-051)', () => {
  // TC-051: a request going to Alegra (status 'borrador') with an empty billing email is rejected.
  it('rejects a borrador request with an empty correo_factura, without touching the DB', async () => {
    await expect(
      createAlegraInvoiceRequest({ ...baseRequest, status: 'borrador', correo_factura: '' })
    ).rejects.toThrow(/correo/i)
  })

  it('rejects a borrador request with an invalid correo_factura', async () => {
    await expect(
      createAlegraInvoiceRequest({ ...baseRequest, status: 'borrador', correo_factura: 'ana@' })
    ).rejects.toThrow(/correo inválido/i)
  })

  it('allows a non-borrador request with an empty correo_factura (optional)', async () => {
    const { createClient } = await import('@/lib/supabase/server')
    ;(createClient as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      from: () => ({
        insert: () => ({
          select: () => ({
            single: () => Promise.resolve({ data: { id: 'req-1' }, error: null }),
          }),
        }),
      }),
    })

    const result = await createAlegraInvoiceRequest({
      ...baseRequest,
      status: 'pendiente_aprobacion',
      correo_factura: '',
    })
    expect(result).toEqual({ id: 'req-1' })
  })

  it('lets the recurring-invoices cron save a borrador without sending correo_factura', async () => {
    const { createClient } = await import('@/lib/supabase/server')
    ;(createClient as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      from: () => ({
        insert: () => ({
          select: () => ({
            single: () => Promise.resolve({ data: { id: 'req-cron' }, error: null }),
          }),
        }),
      }),
    })

    const result = await createAlegraInvoiceRequest({ ...baseRequest, status: 'borrador' })
    expect(result).toEqual({ id: 'req-cron' })
  })

  it('rejects a non-borrador request with an invalid (but non-empty) correo_factura', async () => {
    await expect(
      createAlegraInvoiceRequest({ ...baseRequest, status: 'pendiente_aprobacion', correo_factura: 'ana@' })
    ).rejects.toThrow(/correo inválido/i)
  })
})
