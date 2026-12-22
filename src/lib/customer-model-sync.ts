
/**
 * Orchestrates syncing a customer into the "Customer List" tab of the
 * financial model Google Sheet (spec 005). Reads the sheet, computes the
 * writes with the pure planner, applies them, and never throws past the
 * caller: failures come back as `{ status: 'error' }` so saving a customer
 * is never blocked by this (FR-012).
 *
 * SERVER ONLY and intentionally NOT a 'use server' module: exporting this from
 * a server-action file would let anyone call it and write to the sheet.
 */

import { getSheetValues, batchUpdateSheetValues, appendSheetRow, type GoogleServiceAccountCredentials } from '@/lib/google-sheets'
import { planCustomerListWrite, splitNewRowForAppend, SHEET_NAME, type CustomerForSync, type EditSyncedField } from '@/lib/customer-list-sync'

const SYNC_TIMEOUT_MS = 5000
const SHEET_RANGE = `'${SHEET_NAME}'`
const SYNC_TIMEOUT_MESSAGE = 'La hoja tardó demasiado en responder (más de 5 s)'
const NOT_CONFIGURED_MESSAGE = 'Sincronización con el modelo no configurada'

export type ModelSyncResult = { status: 'synced' } | { status: 'error'; error: string }

function getCredentials(): (GoogleServiceAccountCredentials & { spreadsheetId: string }) | null {
  const clientEmail = process.env.GOOGLE_SA_CLIENT_EMAIL
  const privateKeyRaw = process.env.GOOGLE_SA_PRIVATE_KEY
  const spreadsheetId = process.env.CUSTOMER_LIST_SPREADSHEET_ID
  if (!clientEmail || !privateKeyRaw || !spreadsheetId) return null
  return { clientEmail, privateKey: privateKeyRaw.replace(/\\n/g, '\n'), spreadsheetId }
}

/** Never includes credentials — only the HTTP code / Google message, truncated. */
function sanitizeSyncError(e: unknown): string {
  const msg = e instanceof Error ? e.message : 'Error desconocido al sincronizar con el modelo'
  return msg.slice(0, 500)
}

/**
 * Syncs one customer into the sheet. Never throws: a failure (no
 * credentials, no access, quota, timeout) comes back as `{ status: 'error' }`
 * with a message safe to store/show (no secrets).
 */
export async function syncCustomerToModel(
  customer: CustomerForSync,
  previousName?: string | null,
  editedFields: readonly EditSyncedField[] = []
): Promise<ModelSyncResult> {
  const creds = getCredentials()
  if (!creds) return { status: 'error', error: NOT_CONFIGURED_MESSAGE }

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), SYNC_TIMEOUT_MS)
  try {
    const values = await getSheetValues(creds.spreadsheetId, SHEET_RANGE, creds, controller.signal)
    const writes = planCustomerListWrite(values, customer, previousName, editedFields)
    const { updates, appendRow } = splitNewRowForAppend(writes, values.length + 1)
    // Header and in-place cell writes first, then the new row (if any).
    await batchUpdateSheetValues(creds.spreadsheetId, updates, creds, controller.signal)
    if (appendRow) {
      await appendSheetRow(creds.spreadsheetId, `${SHEET_RANGE}!A1`, appendRow, creds, controller.signal)
    }
    return { status: 'synced' }
  } catch (e) {
    const isAbort = e instanceof Error && e.name === 'AbortError'
    return { status: 'error', error: isAbort ? SYNC_TIMEOUT_MESSAGE : sanitizeSyncError(e) }
  } finally {
    clearTimeout(timeout)
  }
}

