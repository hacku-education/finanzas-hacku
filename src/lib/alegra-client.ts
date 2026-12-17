/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Cliente HTTP compartido para la API de Alegra.
 *
 * SOLO SERVIDOR: usa ALEGRA_API_EMAIL / ALEGRA_API_TOKEN. No importar desde
 * componentes cliente.
 *
 * - `alegraFetch` conserva el comportamiento que tenía en alegra.actions.ts
 *   (mismo formato de error) y agrega reintento con backoff para GET ante
 *   429/5xx, como el Worker de Documentos Soporte. POST/PUT nunca se reintentan
 *   automáticamente para no duplicar documentos.
 * - Las funciones de Documentos Soporte replican src/alegra.ts del Worker
 *   (ver specs/004-automatizacion-facturas-compra/plan.md §8).
 * - Las que ESCRIBEN para Documentos Soporte (createBill, updateBill,
 *   attachToBill, createForeignProvider) están bloqueadas salvo que
 *   DS_ALEGRA_MODE=live (ver purchase-docs/mode.ts). `alegraFetch` no se
 *   bloquea porque lo usan otros flujos existentes (solicitud de factura).
 */

import { assertDsAlegraWritesEnabled } from './purchase-docs/mode'

const ALEGRA_API = 'https://api.alegra.com/api/v1'
const PAGE_SIZE = 30
const GET_RETRIES = 2

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/**
 * Error HTTP de Alegra. Conserva el mensaje histórico `Alegra API error (<status>): <body>`
 * y expone `status` para distinguir rechazos (4xx: Alegra no creó nada) de fallos inciertos.
 */
export class AlegraHttpError extends Error {
  readonly status: number

  constructor(status: number, body: string) {
    super(`Alegra API error (${status}): ${body}`)
    this.name = 'AlegraHttpError'
    this.status = status
  }
}

/** true solo si Alegra respondió con un rechazo 4xx (la operación NO se aplicó). */
export function isAlegraRejection(e: unknown): boolean {
  return e instanceof AlegraHttpError && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429
}

function authHeader(): string {
  const email = process.env.ALEGRA_API_EMAIL
  const token = process.env.ALEGRA_API_TOKEN
  if (!email || !token) throw new Error('Alegra API credentials not configured')
  return `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}`
}

/**
 * Llama a la API de Alegra y devuelve el JSON de la respuesta.
 * Lanza `Error('Alegra API error (<status>): <body>')` si la respuesta no es OK.
 */
export async function alegraFetch(endpoint: string, options?: RequestInit): Promise<any> {
  const method = (options?.method ?? 'GET').toUpperCase()
  const isForm = typeof FormData !== 'undefined' && options?.body instanceof FormData
  const headers: Record<string, string> = {
    Authorization: authHeader(),
    Accept: 'application/json',
    // Con FormData el runtime pone el Content-Type con el boundary.
    ...(isForm ? {} : { 'Content-Type': 'application/json' }),
    ...((options?.headers as Record<string, string> | undefined) ?? {}),
  }

  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${ALEGRA_API}${endpoint}`, { ...options, method, headers })

    const retryable = res.status === 429 || res.status >= 500
    if (retryable && method === 'GET' && attempt < GET_RETRIES) {
      await sleep(1000 * (attempt + 1))
      continue
    }

    if (!res.ok) {
      const errorText = await res.text()
      console.error(`[Alegra API] ${res.status} ${endpoint}:`, errorText)
      throw new AlegraHttpError(res.status, errorText)
    }

    return res.json()
  }
}

/** Recorre un listado paginado de Alegra (`start`/`limit`) hasta la última página. */
async function listAll<T>(path: string, query: Record<string, string> = {}): Promise<T[]> {
  const all: T[] = []
  for (let start = 0; ; start += PAGE_SIZE) {
    const params = new URLSearchParams({ ...query, start: String(start), limit: String(PAGE_SIZE) })
    const page = (await alegraFetch(`${path}?${params.toString()}`)) as T[]
    all.push(...page)
    if (page.length < PAGE_SIZE) return all
  }
}

// ---------------------------------------------------------------------------
// Tipos mínimos de Alegra usados por Documentos Soporte
// ---------------------------------------------------------------------------

export interface AlegraContact {
  id: string | number
  name: string
  identification?: string | null
  [key: string]: any
}

export interface AlegraBankAccount {
  id: string | number
  name: string
  number?: string | null
  description?: string | null
  type?: string // 'credit-card', 'bank', ...
  status?: string // 'active' | 'inactive'
  [key: string]: any
}

export interface AlegraTaxRef {
  id: string | number
  percentage?: string | number
  [key: string]: any
}

export interface AlegraPurchaseLine {
  id: string | number
  price?: number
  quantity?: number
  tax?: AlegraTaxRef[]
  [key: string]: any
}

export interface AlegraBill {
  id: string | number
  date?: string
  numberTemplate?: { id?: string | number; fullNumber?: string; [key: string]: any }
  purchases?: { items?: AlegraPurchaseLine[]; categories?: AlegraPurchaseLine[] }
  payments?: Array<{ id?: string | number; number?: string | number; [key: string]: any }>
  stamp?: { legalStatus?: string; [key: string]: any }
  observations?: string
  [key: string]: any
}

// ---------------------------------------------------------------------------
// Documentos Soporte
// ---------------------------------------------------------------------------

/** Todos los contactos de tipo proveedor. */
export function listProviders(): Promise<AlegraContact[]> {
  return listAll<AlegraContact>('/contacts', { type: 'provider' })
}

/** Todas las cuentas bancarias (incluye tarjetas de crédito). */
export function listBankAccounts(): Promise<AlegraBankAccount[]> {
  return listAll<AlegraBankAccount>('/bank-accounts')
}

/** Último Documento Soporte del proveedor (o null si no tiene). */
export async function lastSupportDocument(providerId: string): Promise<AlegraBill | null> {
  const params = new URLSearchParams({
    type: 'supportDocument',
    client_id: providerId,
    order_field: 'date',
    order_direction: 'DESC',
    limit: '1',
  })
  const docs = (await alegraFetch(`/bills?${params.toString()}`)) as AlegraBill[]
  return docs[0] ?? null
}

const MARKER_SEARCH_MAX_PAGES = 40

/**
 * Busca, entre los DS del proveedor con la fecha indicada, uno cuyas observaciones cumplan
 * `matches` (p. ej. el marcador [hk:<id>]). Recorre las páginas ordenadas por fecha DESC y se
 * detiene al pasar a fechas anteriores, así que la búsqueda es completa para esa fecha.
 *
 * Devuelve null solo cuando está SEGURO de que no existe. Si no puede concluir (demasiadas
 * páginas o error de red), lanza: quien llama no debe crear otro DS en ese caso.
 */
export async function findSupportDocumentByMarker(
  providerId: string,
  fecha: string,
  matches: (observations: string | null | undefined) => boolean
): Promise<AlegraBill | null> {
  for (let page = 0; page < MARKER_SEARCH_MAX_PAGES; page++) {
    const params = new URLSearchParams({
      type: 'supportDocument',
      client_id: providerId,
      order_field: 'date',
      order_direction: 'DESC',
      start: String(page * PAGE_SIZE),
      limit: String(PAGE_SIZE),
    })
    const bills = (await alegraFetch(`/bills?${params.toString()}`)) as AlegraBill[]
    for (const bill of bills) {
      const date = (bill.date ?? '').slice(0, 10)
      if (date && date < fecha) return null // orden DESC: ya no hay candidatos
      if (date && date > fecha) continue
      const observations = bill.observations ?? (await getBill(String(bill.id))).observations
      if (matches(observations)) return bill
    }
    if (bills.length < PAGE_SIZE) return null
  }
  throw new Error(
    `No se pudo verificar en Alegra si el DS ya existe (más de ${MARKER_SEARCH_MAX_PAGES * PAGE_SIZE} DS del proveedor desde ${fecha})`
  )
}

const NUMBERING_TYPES = [
  'supportDocument',
  'bill',
  'transactionIn',
  'invoice',
  'transactionOut',
  'estimate',
  'creditNote',
  'debitNote',
  'incomeDebitNote',
]

/** Busca una numeración activa por nombre exacto (sin distinguir mayúsculas). */
export async function findNumberTemplateId(name: string): Promise<string | null> {
  const want = name.trim().toLowerCase()
  for (const documentType of NUMBERING_TYPES) {
    let templates: Array<{ id: string | number; name: string; status?: string }>
    try {
      templates = await listAll('/number-templates', { documentType })
    } catch {
      continue // algunos tipos no están habilitados en la cuenta
    }
    const hit = templates.find((t) => t.name.trim().toLowerCase() === want && t.status !== 'inactive')
    if (hit) return String(hit.id)
  }
  return null
}

let cachedDsTemplateId: string | null = null

/**
 * ID de la numeración de Documento Soporte: ALEGRA_DS_NUMBER_TEMPLATE_ID o,
 * si no está, búsqueda por DS_NUMBERING_NAME (cacheada en memoria).
 */
export async function resolveDsNumberTemplateId(): Promise<string> {
  const fromEnv = process.env.ALEGRA_DS_NUMBER_TEMPLATE_ID
  if (fromEnv) return fromEnv
  if (cachedDsTemplateId) return cachedDsTemplateId

  const name = process.env.DS_NUMBERING_NAME
  if (!name) {
    throw new Error('Falta configurar ALEGRA_DS_NUMBER_TEMPLATE_ID o DS_NUMBERING_NAME')
  }
  const id = await findNumberTemplateId(name)
  if (!id) {
    throw new Error(`No encontré la numeración '${name}' en Alegra; definir ALEGRA_DS_NUMBER_TEMPLATE_ID`)
  }
  cachedDsTemplateId = id
  return id
}

export function getBill(id: string): Promise<AlegraBill> {
  return alegraFetch(`/bills/${id}`)
}

export async function createBill(payload: Record<string, any>): Promise<AlegraBill> {
  assertDsAlegraWritesEnabled('crea el documento soporte')
  return alegraFetch('/bills', { method: 'POST', body: JSON.stringify(payload) })
}

export async function updateBill(id: string, payload: Record<string, any>): Promise<AlegraBill> {
  assertDsAlegraWritesEnabled('actualiza el documento soporte')
  return alegraFetch(`/bills/${id}`, { method: 'PUT', body: JSON.stringify(payload) })
}

/** Adjunta un archivo a un DS (`POST /bills/:id/attachment`, multipart, campo `file`). */
export async function attachToBill(
  billId: string,
  fileName: string,
  content: ArrayBuffer | Uint8Array,
  mimeType: string
): Promise<any> {
  assertDsAlegraWritesEnabled('adjunta el archivo')
  const form = new FormData()
  // Copia a un ArrayBuffer propio (Blob no acepta vistas sobre SharedArrayBuffer).
  const bytes = new Uint8Array(content instanceof Uint8Array ? content : new Uint8Array(content))
  form.append('file', new Blob([bytes], { type: mimeType }), fileName)
  return alegraFetch(`/bills/${billId}/attachment`, { method: 'POST', body: form })
}

// ---------------------------------------------------------------------------
// Proveedores del exterior
// ---------------------------------------------------------------------------

const alnum = (s: unknown) => String(s ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase()

function contactIdentification(c: AlegraContact): string {
  const obj = (c as { identificationObject?: { number?: string } }).identificationObject
  return alnum(obj?.number ?? c.identification)
}

/** Busca un contacto por número de identificación (comparación alfanumérica exacta). */
export async function findContactByIdentification(number: string): Promise<AlegraContact | null> {
  const target = alnum(number)
  if (!target) return null
  const params = new URLSearchParams({ start: '0', limit: '30', query: number.trim() })
  const result = await alegraFetch(`/contacts?${params.toString()}`)
  const data: AlegraContact[] = Array.isArray(result) ? result : (result?.data ?? [])
  return data.find((c) => contactIdentification(c) === target) ?? null
}

export interface ForeignProviderInput {
  name: string
  identificationType: 'FOREIGN_NIT' | 'DIE' | 'PP'
  identificationNumber: string
  country: string
  city?: string | null
  address?: string | null
  email?: string | null
}

/**
 * Crea un proveedor del exterior (persona jurídica) en Alegra.
 * Si ya existe un contacto con esa identificación, lo devuelve sin crear otro.
 */
export async function createForeignProvider(
  input: ForeignProviderInput
): Promise<{ id: string; name: string; existing: boolean }> {
  assertDsAlegraWritesEnabled('crea el proveedor')
  const existing = await findContactByIdentification(input.identificationNumber)
  if (existing) return { id: String(existing.id), name: existing.name, existing: true }

  const body: Record<string, unknown> = {
    type: ['provider'],
    name: input.name.trim(),
    kindOfPerson: 'LEGAL_ENTITY',
    regime: 'SIMPLIFIED_REGIME',
    identificationObject: { type: input.identificationType, number: input.identificationNumber.trim() },
    address: {
      country: input.country.trim(),
      ...(input.city?.trim() ? { city: input.city.trim() } : {}),
      ...(input.address?.trim() ? { address: input.address.trim() } : {}),
    },
    ...(input.email?.trim() ? { email: input.email.trim() } : {}),
  }
  const created = (await alegraFetch('/contacts', { method: 'POST', body: JSON.stringify(body) })) as AlegraContact
  return { id: String(created.id), name: created.name ?? input.name.trim(), existing: false }
}

// ---------------------------------------------------------------------------
// Catálogos para elegir el concepto de un proveedor nuevo
// ---------------------------------------------------------------------------

export interface AlegraOption {
  id: string
  name: string
  detail?: string | null
}

export interface AlegraTaxOption {
  id: string
  name: string
  percentage: number
}

/** Impuestos activos de la cuenta. */
export async function listTaxes(): Promise<AlegraTaxOption[]> {
  const result = await alegraFetch('/taxes')
  const data: any[] = Array.isArray(result) ? result : (result?.data ?? [])
  return data
    .filter((t) => t.status !== 'inactive')
    .map((t) => ({ id: String(t.id), name: String(t.name ?? ''), percentage: Number(t.percentage ?? 0) }))
}

/** Items (productos/servicios) activos. */
export async function listItems(): Promise<AlegraOption[]> {
  const items = await listAll<any>('/items')
  return items
    .filter((i) => i.status !== 'inactive')
    .map((i) => ({ id: String(i.id), name: String(i.name ?? ''), detail: i.reference ? String(i.reference) : null }))
}

/**
 * Categorías contables (catálogo de cuentas). Alegra puede devolverlas como lista plana
 * o como árbol (`children` / `subAccounts`); se aplanan en ambos casos.
 */
export async function listCategories(): Promise<AlegraOption[]> {
  const result = await alegraFetch('/categories?format=plain')
  const roots: any[] = Array.isArray(result) ? result : (result?.data ?? [])
  const out: AlegraOption[] = []
  const walk = (nodes: any[]) => {
    for (const n of nodes ?? []) {
      if (n?.id != null && n.status !== 'inactive') {
        out.push({ id: String(n.id), name: String(n.name ?? ''), detail: n.code ? String(n.code) : null })
      }
      walk(n?.children ?? n?.subAccounts ?? [])
    }
  }
  walk(roots)
  return out
}

/**
 * Updates the email of an existing Alegra contact (billing email change on an
 * invoice request, spec 005). Lives here, not in a 'use server' module, so it
 * is not exposed as a callable server action: callers must check the session.
 * Risk accepted in plan.md §8: if PUT /contacts/{id} requires more fields than
 * `email`, switch to GET + merge.
 */
export async function updateAlegraContactEmail(contactId: string, email: string): Promise<void> {
  await alegraFetch(`/contacts/${encodeURIComponent(contactId)}`, {
    method: 'PUT',
    body: JSON.stringify({ email: email.trim() }),
  })
}
