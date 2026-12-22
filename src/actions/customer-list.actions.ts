/* eslint-disable @typescript-eslint/no-explicit-any */
'use server'

import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import { syncCustomerToModel, type ModelSyncResult } from '@/lib/customer-model-sync'
import { withDerivedSheetFields } from '@/lib/customer-sheet-fields'

/**
 * Retries the model sync for one customer (menu action "Sincronizar con
 * modelo") and persists/clears `modelo_sync_error`. Requires an authenticated
 * session (createClient() + RLS), same as create/update.
 */
export async function retryCustomerModelSync(id: string): Promise<ModelSyncResult> {
  const supabase = await createClient()
  const { data: customer, error } = await (supabase as any).from('customers').select('*').eq('id', id).single()
  if (error) throw new Error(error.message)

  const result = await syncCustomerToModel(await withDerivedSheetFields(supabase, customer))
  const { error: updateError } = await (supabase as any)
    .from('customers')
    .update({ modelo_sync_error: result.status === 'error' ? result.error : null })
    .eq('id', id)
  if (updateError) console.error('[CustomerList] Failed to persist modelo_sync_error for', id, updateError.message)

  revalidatePath('/customers')
  revalidatePath('/settings/master-lists')
  return result
}
