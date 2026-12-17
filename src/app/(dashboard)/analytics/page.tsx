// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any */
import { createClient } from '@/lib/supabase/server'
import { AnalyticsClient } from '@/components/analytics/analytics-client'
import { fetchAllRows } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'

export default async function AnalyticsPage() {
  const supabase = await createClient()
  const { data } = await fetchAllRows(() =>
    (supabase as any)
      .from('alegra_invoice_requests')
      .select('id, items, sociedad, vendedor_nombre, fecha_emision, moneda, total, total_usd, alegra_client_name, status')
      .not('status', 'in', '("anulada","rechazada")')
  )

  return <AnalyticsClient requests={data || []} />
}
