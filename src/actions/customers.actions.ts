/* eslint-disable @typescript-eslint/no-explicit-any */
'use server'

import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import { getAllAlegraContacts, createAlegraContact } from './alegra.actions'
import { updateAlegraContactEmail } from '@/lib/alegra-client'
import { requiresAlegra, validateFiscal, mustRequireFiscal, SOCIEDAD_ALEGRA } from '@/lib/alegra-fiscal'
import { sanitizePostgrestValue } from '@/lib/commission-math'
import { fetchAllRows } from '@/lib/supabase/fetch-all'
import { validateCollectionsContact, validateBillingEmail, trimCollectionsContact } from '@/lib/customer-contact'
import { syncCustomerToModel, type ModelSyncResult } from '@/lib/customer-model-sync'
import { EDIT_SYNCED_FIELDS, type CustomerForSync, type EditSyncedField } from '@/lib/customer-list-sync'
import { validateDiasPago, currencyForSociedad, normalizeCollectionsPhone } from '@/lib/customer-billing-terms'
import { withDerivedSheetFields } from '@/lib/customer-sheet-fields'

export async function getCustomers(filters?: {
  sociedadCliente?: string
  kam?: string
  tieneFactoraje?: boolean
  search?: string
}) {
  const supabase = await createClient()

  function buildQuery() {
    let query = (supabase as any)
      .from('customers')
      .select('*')
      .order('nombre_cliente', { ascending: true })

    if (filters?.sociedadCliente) query = query.eq('sociedad_cliente', filters.sociedadCliente)
    if (filters?.kam) query = query.eq('kam_responsable', filters.kam)
    if (filters?.tieneFactoraje !== undefined) query = query.eq('tiene_factoraje', filters.tieneFactoraje)
    if (filters?.search) {
      // Sanitize to prevent PostgREST filter-grammar injection (see commission-math).
      const safeSearch = sanitizePostgrestValue(filters.search)
      query = query.or(
        `nombre_cliente.ilike.%${safeSearch}%,kam_responsable.ilike.%${safeSearch}%,email.ilike.%${safeSearch}%`
      )
    }
    return query
  }

  // Paged: PostgREST caps each response at 1000 rows (see fetch-all).
  const { data, error } = await fetchAllRows(buildQuery)
  if (error) throw new Error(error.message)
  return data
}

export type AlegraSyncResult =
  | { status: 'not_applicable' }
  | { status: 'created' | 'linked'; contactId: string }
  | { status: 'error'; error: string }

// hackÜ SAS customers: fiscal data is mandatory because they're created in
// Alegra (electronic invoicing). Validated here in addition to the UI.
function assertFiscalIfSAS(data: Record<string, any>, previous?: Record<string, any> | null) {
  if (!mustRequireFiscal(data, previous)) return
  const errors = validateFiscal(data)
  const messages = Object.values(errors)
  if (messages.length > 0) {
    throw new Error(`Datos fiscales incompletos para hackÜ SAS: ${messages.join('; ')}`)
  }
}

// Collections contact (name, email, phone): mandatory on create and on any
// edit (FR-002), for every sociedad.
function assertCollectionsContact(data: Record<string, any>) {
  const errors = validateCollectionsContact(data)
  const messages = Object.values(errors)
  if (messages.length > 0) {
    throw new Error(`Datos de cobranza incompletos: ${messages.join('; ')}`)
  }
}

// Payment days: mandatory on create and on any edit (spec 007, FR-002).
function assertDiasPago(data: Record<string, any>) {
  const message = validateDiasPago(data.dias_pago)
  if (message) throw new Error(`Días de pago: ${message}`)
}

/** Trims the collections contact and stores the phone as "+<code> <digits>". */
function preparePayload(data: Record<string, any>): Record<string, any> {
  const payload = trimCollectionsContact(data)
  if ('contacto_cobranza_celular' in payload) {
    payload.contacto_cobranza_celular = normalizeCollectionsPhone(payload.contacto_cobranza_celular)
  }
  if (payload.dias_pago !== undefined && payload.dias_pago !== null && payload.dias_pago !== '') {
    payload.dias_pago = Number(payload.dias_pago)
  }
  return payload
}

// Billing email: if present, must be valid regardless of sociedad (FR-006).
// Requiredness for hackÜ SAS is enforced by `assertFiscalIfSAS`.
function assertBillingEmailFormat(data: Record<string, any>) {
  const message = validateBillingEmail(data.email, false)
  if (message) throw new Error(`Correo de factura electrónica: ${message}`)
}

// Columns added by migrations after the original schema. While they're not
// applied in the DB, writes that include them fail: retried without them
// when they come empty, and if they carry data a clear "missing migration"
// error is raised instead of silently dropping the data.
const MIGRATION_050_COLUMNS = [
  'tipo_identificacion', 'numero_identificacion', 'dv', 'tipo_persona', 'regimen',
  'direccion', 'departamento', 'alegra_contact_id', 'alegra_sync_error',
]
const MIGRATION_050_MSG =
  'Falta aplicar la migración 050 (datos fiscales de clientes) en la base de datos. ' +
  'Pide a quien administra Supabase que ejecute supabase/migrations/050_customers_alegra_fiscal.sql.'

const MIGRATION_052_COLUMNS = [
  'contacto_cobranza_nombre', 'contacto_cobranza_email', 'contacto_cobranza_celular', 'modelo_sync_error',
]
const MIGRATION_052_MSG =
  'Falta aplicar la migración 052 (contacto de cobranza de clientes) en la base de datos. ' +
  'Pide a quien administra Supabase que ejecute supabase/migrations/052_customers_collections_contact.sql.'

const MIGRATION_053_COLUMNS = ['hunter_responsable']
const MIGRATION_053_MSG =
  'Falta aplicar la migración 053 (Hunter del cliente) en la base de datos. ' +
  'Pide a quien administra Supabase que ejecute supabase/migrations/053_customers_hunter_responsable.sql.'

const MIGRATION_TIERS = [
  { columns: MIGRATION_053_COLUMNS, message: MIGRATION_053_MSG },
  { columns: MIGRATION_052_COLUMNS, message: MIGRATION_052_MSG },
  { columns: MIGRATION_050_COLUMNS, message: MIGRATION_050_MSG },
]

function isMissingColumnError(error: any): boolean {
  const msg = String(error?.message ?? '')
  return error?.code === 'PGRST204' || error?.code === '42703' || /column .* does not exist|Could not find the '.*' column/i.test(msg)
}

/** The column name PostgREST/Postgres reported as missing, if extractable. */
function extractMissingColumn(error: any): string | null {
  const msg = String(error?.message ?? '')
  const m = msg.match(/column "?([a-zA-Z0-9_]+)"? of relation/i) || msg.match(/Could not find the '([a-zA-Z0-9_]+)' column/i)
  return m ? m[1] : null
}

function splitColumns(data: Record<string, any>, columns: string[]) {
  const base: Record<string, any> = {}
  let hasNewData = false
  for (const [k, v] of Object.entries(data)) {
    if (columns.includes(k)) {
      if (v !== null && v !== undefined && v !== '') hasNewData = true
    } else {
      base[k] = v
    }
  }
  return { base, hasNewData }
}

/**
 * Runs the write; if the DB is missing a recent migration's columns
 * (052/050), retries without them — unless they carry data, in which case
 * it raises a clear "missing migration" error instead of silently dropping
 * the data.
 */
async function writeWithMigrationFallback<T>(
  data: Record<string, any>,
  write: (payload: Record<string, any>) => Promise<{ data: T; error: any }>,
): Promise<T> {
  let payload: Record<string, any> = { ...data }
  const strippedTiers = new Set<number>()

  while (true) {
    const result = await write(payload)
    if (!result.error) return result.data
    if (!isMissingColumnError(result.error)) throw new Error(result.error.message)

    const missingColumn = extractMissingColumn(result.error)
    const tierIndex = MIGRATION_TIERS.findIndex(
      (tier, i) => !strippedTiers.has(i) && (missingColumn ? tier.columns.includes(missingColumn) : false)
    )
    if (tierIndex < 0) throw new Error(result.error.message)

    const tier = MIGRATION_TIERS[tierIndex]
    const { base, hasNewData } = splitColumns(payload, tier.columns)
    if (hasNewData) throw new Error(tier.message)
    payload = base
    strippedTiers.add(tierIndex)
  }
}

/** Syncs with the model and persists/clears `modelo_sync_error`; never blocks saving the customer. */
async function syncAndPersistModelResult(
  supabase: any,
  id: string,
  customer: CustomerForSync,
  previousName?: string | null,
  editedFields: readonly EditSyncedField[] = [],
): Promise<ModelSyncResult> {
  const result = await syncCustomerToModel(await withDerivedSheetFields(supabase, customer), previousName, editedFields)
  const { error } = await supabase
    .from('customers')
    .update({ modelo_sync_error: result.status === 'error' ? result.error : null })
    .eq('id', id)
  if (error) console.error('[CustomerList] Failed to persist modelo_sync_error for', id, error.message)
  return result
}

export async function createCustomer(
  data: Record<string, any>
): Promise<{ id: string; alegra: AlegraSyncResult; sheet: ModelSyncResult }> {
  assertFiscalIfSAS(data)
  assertCollectionsContact(data)
  assertBillingEmailFormat(data)
  assertDiasPago(data)
  // Usual currency comes from the sociedad (spec 007, FR-003); none without one.
  const payload: Record<string, any> = { ...preparePayload(data), moneda_default: currencyForSociedad(data.sociedad_cliente) }

  const supabase = await createClient()
  const inserted = await writeWithMigrationFallback<{ id: string; created_at: string }>(payload, (p) =>
    (supabase as any).from('customers').insert(p).select('id, created_at').single()
  )

  // The customer stays created in the app even if Alegra fails: the error is
  // saved in alegra_sync_error and can be retried with "Crear en Alegra".
  const alegra = await syncCustomerToAlegra(inserted.id)
  // Same as Alegra: if the sheet sync fails the customer is already saved
  // (FR-012) — the error is kept in modelo_sync_error to retry later.
  const sheet = await syncAndPersistModelResult(supabase, inserted.id, Object.assign({}, payload, {
    created_at: inserted.created_at,
    ...(alegra.status === 'created' || alegra.status === 'linked' ? { alegra_contact_id: alegra.contactId } : {}),
  }) as unknown as CustomerForSync)
  revalidatePath('/customers')
  revalidatePath('/settings/master-lists')
  return { id: inserted.id, alegra, sheet }
}

export async function updateCustomer(
  id: string,
  data: Record<string, any>
): Promise<{ alegra: AlegraSyncResult; sheet: ModelSyncResult }> {
  const supabase = await createClient()
  const { data: current, error: currentError } = await (supabase as any)
    .from('customers')
    .select('*')
    .eq('id', id)
    .single()
  if (currentError) throw new Error(currentError.message)

  const merged = { ...current, ...data }
  assertFiscalIfSAS(merged, current)
  assertCollectionsContact(merged)
  assertBillingEmailFormat(merged)
  assertDiasPago(merged)

  const payload = preparePayload(data)
  await writeWithMigrationFallback(payload, (p) =>
    (supabase as any).from('customers').update(p).eq('id', id)
  )

  // If it's hackÜ SAS, isn't in Alegra yet, and has complete fiscal data,
  // create it there. Without complete data it's not attempted (old SAS customer).
  const alegra = current.alegra_contact_id || !requiresAlegra(merged) || Object.keys(validateFiscal(merged)).length > 0
    ? ({ status: 'not_applicable' } as AlegraSyncResult)
    : await syncCustomerToAlegra(id)

  // Renamed (US4-AC3): look up the sheet row by the previous name so it gets
  // updated in place instead of duplicated.
  const previousName =
    typeof data.nombre_cliente === 'string' &&
    data.nombre_cliente.trim() &&
    data.nombre_cliente.trim() !== current.nombre_cliente
      ? current.nombre_cliente
      : undefined
  // KAM, país and ciudad changed in this edit also reach an existing sheet row.
  const editedFields = EDIT_SYNCED_FIELDS.filter(
    (field) => field in payload && (payload[field] ?? '').toString().trim() !== (current[field] ?? '').toString().trim()
  )
  const sheet = await syncAndPersistModelResult(supabase, id, { ...current, ...payload } as CustomerForSync, previousName, editedFields)

  revalidatePath('/customers')
  revalidatePath('/settings/master-lists')
  return { alegra, sheet }
}

/**
 * Crea (o enlaza, si ya existe con ese número de identificación) el contacto
 * en Alegra para un cliente de hackÜ SAS. Idempotente: si ya tiene
 * alegra_contact_id no hace nada.
 */
export async function syncCustomerToAlegra(id: string): Promise<AlegraSyncResult> {
  const supabase = await createClient()
  const { data: customer, error } = await (supabase as any)
    .from('customers')
    .select('*')
    .eq('id', id)
    .single()
  if (error) throw new Error(error.message)

  if (!requiresAlegra(customer)) return { status: 'not_applicable' }
  if (customer.alegra_contact_id) return { status: 'linked', contactId: customer.alegra_contact_id }

  const missing = Object.values(validateFiscal(customer))
  if (missing.length > 0) {
    const msg = `Datos fiscales incompletos: ${missing.join('; ')}`
    await (supabase as any).from('customers').update({ alegra_sync_error: msg }).eq('id', id)
    revalidatePath('/customers')
    return { status: 'error', error: msg }
  }

  try {
    const result = await createAlegraContact(customer)
    await (supabase as any)
      .from('customers')
      .update({ alegra_contact_id: result.id, alegra_sync_error: null })
      .eq('id', id)
    revalidatePath('/customers')
    return { status: result.existing ? 'linked' : 'created', contactId: result.id }
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Error desconocido al crear en Alegra'
    console.error('[Alegra] createContact failed for customer', id, msg)
    await (supabase as any).from('customers').update({ alegra_sync_error: msg.slice(0, 1000) }).eq('id', id)
    revalidatePath('/customers')
    return { status: 'error', error: msg }
  }
}

function normalizeCustomerName(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ')
}

/**
 * Finds the app customer whose name matches `name` (case/spacing-insensitive).
 * Searches by the longest plain word of the name: razón social names often
 * carry parentheses, commas or dots, which the PostgREST sanitizer strips and
 * then the whole-name pattern never matches.
 */
async function findCustomerByName(supabase: any, name: string, columns: string): Promise<any | null> {
  const target = normalizeCustomerName(name)
  const words = name.split(/[^0-9A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u00FF]+/).filter(Boolean)
  const token = words.reduce((a, b) => (b.length > a.length ? b : a), '')
  if (!token) return null
  const { data } = await supabase
    .from('customers')
    .select(`nombre_cliente, ${columns}`)
    .ilike('nombre_cliente', `%${token}%`)
    .limit(200)
  return (data ?? []).find((c: any) => normalizeCustomerName(c.nombre_cliente ?? '') === target) ?? null
}

/**
 * Preloaded billing email for the invoice request (US3, FR-007): by Alegra
 * contact id (linked customer) or, failing that, by app customer name.
 * Empty string when there's nothing to preload.
 */
export async function getCustomerBillingEmail(params: {
  alegraContactId?: string | null
  name?: string | null
}): Promise<string> {
  const supabase = await createClient()

  if (params.alegraContactId) {
    const { data } = await (supabase as any)
      .from('customers')
      .select('email')
      .eq('alegra_contact_id', params.alegraContactId)
      .maybeSingle()
    if (data?.email) return data.email
  }

  if (params.name?.trim()) {
    const match = await findCustomerByName(supabase, params.name, 'email')
    if (match?.email) return match.email
  }

  return ''
}

/**
 * Applies a billing-email change detected on the invoice request (US3-AC6/7,
 * FR-009), BEFORE the invoice is created in Alegra:
 * 1. For hackÜ SAS with a real Alegra contact (not "manual"/"nuevo"):
 *    updates the contact in Alegra. If this fails, it propagates without
 *    touching anything else — the caller must abort the whole submit (no
 *    invoice, no request, no customer changes).
 * 2. Updates the linked app customer (by alegra_contact_id for SAS, by name
 *    for other sociedades) if one exists. A free-text name or a contact with
 *    no linked customer writes nothing (not an error).
 */
export async function applyBillingEmailChange(params: {
  sociedad: string
  alegraContactId?: string | null
  clientName: string
  email: string
}): Promise<{ updated: boolean }> {
  const email = params.email.trim()
  if (!email) return { updated: false }
  const emailError = validateBillingEmail(email, true)
  if (emailError) throw new Error(`Correo de factura electrónica: ${emailError}`)

  // Exported server actions are callable without the UI: require a session
  // before touching Alegra (RLS only protects the customers update below).
  const supabase = await createClient()
  const { data: auth } = await supabase.auth.getUser()
  if (!auth.user) throw new Error('Sesión expirada: vuelve a iniciar sesión')

  const isSAS = params.sociedad === SOCIEDAD_ALEGRA
  const hasRealAlegraContact =
    !!params.alegraContactId && params.alegraContactId !== 'manual' && params.alegraContactId !== 'nuevo'

  if (isSAS && hasRealAlegraContact) {
    // No catch here on purpose: a failure must abort the whole submit.
    await updateAlegraContactEmail(params.alegraContactId as string, email)
  }

  if (isSAS && hasRealAlegraContact) {
    const { error: updateError } = await (supabase as any)
      .from('customers')
      .update({ email })
      .eq('alegra_contact_id', params.alegraContactId)
    if (updateError) throw new Error(`No se pudo guardar el correo en el cliente: ${updateError.message}`)
  } else if (params.clientName?.trim()) {
    const match = await findCustomerByName(supabase, params.clientName, 'id')
    if (match) {
      const { error: updateError } = await (supabase as any).from('customers').update({ email }).eq('id', match.id)
      if (updateError) throw new Error(`No se pudo guardar el correo en el cliente: ${updateError.message}`)
    }
  }

  revalidatePath('/customers')
  revalidatePath('/settings/master-lists')
  return { updated: true }
}

export async function deleteCustomer(id: string) {
  const supabase = await createClient()
  const { error } = await (supabase as any).from('customers').delete().eq('id', id)
  if (error) throw new Error(error.message)
  revalidatePath('/customers')
  revalidatePath('/settings/master-lists')
}

// Get customer by razón social (for auto-filling in forms)
export async function getCustomerByRazonSocial(razonSocial: string) {
  const supabase = await createClient()
  // Sanitize razonSocial before PostgREST interpolation.
  // includeBraces: quotes/braces are especially dangerous inside the .cs.{...}
  // JSON-contains clause below (filter-grammar injection).
  const safe = sanitizePostgrestValue(razonSocial, true)
  // Search in nombre_cliente or razones_sociales array
  const { data } = await (supabase as any)
    .from('customers')
    .select('*')
    .or(`nombre_cliente.ilike.${safe},razones_sociales.cs.{"${safe}"}`)
    .limit(1)
    .single()
  return data || null
}

// Sync customers from Alegra
export async function syncAlegraCustomers(): Promise<{
  synced: number
  created: number
  updated: number
}> {
  const supabase = await createClient()
  const contacts = await getAllAlegraContacts()

  // Una sola lectura de los clientes existentes. Sin la migración 050 no existe
  // alegra_contact_id: se lee sin esa columna.
  let hasAlegraIdColumn = true
  let { data: existing, error: fetchError } = await (supabase as any)
    .from('customers')
    .select('id, nombre_cliente, sociedad_cliente, alegra_contact_id')
  if (fetchError && isMissingColumnError(fetchError)) {
    hasAlegraIdColumn = false
    ;({ data: existing, error: fetchError } = await (supabase as any)
      .from('customers')
      .select('id, nombre_cliente, sociedad_cliente'))
  }
  if (fetchError) throw new Error(fetchError.message)

  const existingMap = new Map<string, any>(
    (existing ?? []).map((c: any) => [c.nombre_cliente.toLowerCase(), c])
  )

  // Calcular primero qué cambia y escribir solo eso: antes se hacían 1-2 UPDATE
  // en serie por cada contacto de Alegra (aunque no cambiara nada), lo que con
  // cientos de contactos superaba el tiempo límite de la función en Vercel.
  let updated = 0
  const patches: Array<{ id: string; patch: Record<string, any> }> = []
  const newRows = new Map<string, Record<string, any>>()

  for (const contact of contacts) {
    const name: string = contact.name?.trim()
    if (!name) continue
    const key = name.toLowerCase()
    const current = existingMap.get(key)

    if (current) {
      updated++
      const patch: Record<string, any> = {}
      if (!current.sociedad_cliente) patch.sociedad_cliente = 'hackÜ SAS'
      // Enlazar con el contacto de Alegra (evita que se intente crear de nuevo)
      if (hasAlegraIdColumn && !current.alegra_contact_id) {
        patch.alegra_contact_id = String(contact.id)
        patch.alegra_sync_error = null
      }
      if (Object.keys(patch).length > 0) patches.push({ id: current.id, patch })
    } else if (!newRows.has(key)) {
      newRows.set(key, {
        nombre_cliente: name,
        sociedad_cliente: 'hackÜ SAS',
        ...(hasAlegraIdColumn ? { alegra_contact_id: String(contact.id) } : {}),
      })
    }
  }

  // UPDATEs en paralelo, de a 10
  for (let i = 0; i < patches.length; i += 10) {
    await Promise.all(
      patches.slice(i, i + 10).map(({ id, patch }) =>
        (supabase as any).from('customers').update(patch).eq('id', id)
      )
    )
  }

  // INSERTs en lote; si un lote falla, se reintenta fila por fila para no perder el resto
  let created = 0
  const rows = Array.from(newRows.values())
  for (let i = 0; i < rows.length; i += 200) {
    const chunk = rows.slice(i, i + 200)
    const { error } = await (supabase as any).from('customers').insert(chunk)
    if (!error) {
      created += chunk.length
      continue
    }
    for (const row of chunk) {
      const { error: rowError } = await (supabase as any).from('customers').insert(row)
      if (!rowError) created++
    }
  }

  revalidatePath('/customers')
  revalidatePath('/settings/master-lists')
  return { synced: contacts.length, created, updated }
}
