/**
 * Acceso a `purchase_documents` compartido por las server actions de Documentos
 * Soporte (SOLO SERVIDOR). No es 'use server' a propósito: estas funciones no
 * deben quedar expuestas como acciones invocables desde el navegador.
 *
 * Concurrencia: TODA escritura es condicional.
 *  - Fila sin reclamar: se escribe solo si el estado sigue siendo el leído y nadie la reclamó.
 *  - Fila reclamada (extracción, generación, completar, sellar): se escribe solo con el token
 *    del reclamo (`reclamo_id`). Si otro proceso cambió la fila, se lanza ConcurrentChangeError
 *    en lugar de pisar su trabajo.
 */
import { randomUUID } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database.types'
import { isReviewError } from './errors'
import { RESOLVABLE } from './estados'
import { CLEARED_RESOLUTION, displayFields, resolveDocument } from './pipeline'
import type { PurchaseDocEstado } from './types'

export type DB = SupabaseClient<Database>
export type PurchaseDocument = Database['public']['Tables']['purchase_documents']['Row']
export type DocUpdate = Database['public']['Tables']['purchase_documents']['Update']
type DocRef = Pick<PurchaseDocument, 'id' | 'estado' | 'reclamo_id'>

export class ConcurrentChangeError extends Error {
  constructor() {
    super('El documento cambió mientras se procesaba (otra pestaña o proceso); actualiza la página')
    this.name = 'ConcurrentChangeError'
  }
}

/** Error de base de datos que conserva el código de Postgres (p. ej. 23505). */
export class DbError extends Error {
  readonly code: string | undefined
  constructor(message: string, code?: string) {
    super(message)
    this.name = 'DbError'
    this.code = code
  }
}

export async function logEvent(
  supabase: DB,
  documentoId: string,
  de: PurchaseDocEstado | null,
  a: PurchaseDocEstado | null,
  mensaje: string | null
) {
  const { error } = await supabase.from('purchase_document_events').insert({ documento_id: documentoId, de, a, mensaje })
  if (error) console.error('[DS] no se pudo registrar el evento:', error.message)
}

/** Update condicionado al estado y al reclamo esperados. */
async function conditionalUpdate(supabase: DB, doc: DocRef, values: DocUpdate): Promise<PurchaseDocument> {
  let query = supabase.from('purchase_documents').update(values).eq('id', doc.id).eq('estado', doc.estado)
  query = doc.reclamo_id ? query.eq('reclamo_id', doc.reclamo_id) : query.is('reclamo_id', null)
  const { data, error } = await query.select('*').maybeSingle()
  if (error) throw new DbError(`No se pudo actualizar el documento: ${error.message}`, error.code)
  if (!data) throw new ConcurrentChangeError()
  return data
}

/** Actualiza campos sin cambiar de estado ni soltar el reclamo. */
export function guardedUpdate(supabase: DB, doc: DocRef, patch: DocUpdate): Promise<PurchaseDocument> {
  return conditionalUpdate(supabase, doc, patch)
}

/**
 * Cambia de estado (soltando el reclamo) y registra el evento.
 * Lanza ConcurrentChangeError si la fila ya no está como se leyó.
 */
export async function transition(
  supabase: DB,
  doc: DocRef,
  estado: PurchaseDocEstado,
  patch: DocUpdate,
  mensaje: string | null
): Promise<PurchaseDocument> {
  const data = await conditionalUpdate(supabase, doc, {
    ...patch,
    estado,
    mensaje,
    reclamo_id: null,
    procesando_desde: null,
  })
  if (doc.estado !== estado) await logEvent(supabase, doc.id, doc.estado, estado, mensaje)
  return data
}

/** ¿El reclamo de la fila venció (proceso abandonado)? */
export function isClaimStale(doc: Pick<PurchaseDocument, 'procesando_desde' | 'updated_at'>, ms: number): boolean {
  const since = Date.parse(doc.procesando_desde ?? doc.updated_at)
  return Number.isFinite(since) && Date.now() - since > ms
}

/**
 * Reclama la fila para un proceso: le asigna un token nuevo (y opcionalmente un estado).
 * Solo funciona si la fila sigue exactamente como se leyó (estado + updated_at).
 * Devuelve null si otro proceso se adelantó.
 */
export async function claimDocument(
  supabase: DB,
  current: PurchaseDocument,
  opts: { estado?: PurchaseDocEstado; countAttempt?: boolean } = {}
): Promise<PurchaseDocument | null> {
  const { data, error } = await supabase
    .from('purchase_documents')
    .update({
      reclamo_id: randomUUID(),
      procesando_desde: new Date().toISOString(),
      ...(opts.estado ? { estado: opts.estado, mensaje: null } : {}),
      ...(opts.countAttempt ? { intentos: current.intentos + 1 } : {}),
    })
    .eq('id', current.id)
    .eq('estado', current.estado)
    .eq('updated_at', current.updated_at)
    .select('*')
    .maybeSingle()
  if (error) throw new DbError(`No se pudo reclamar el documento: ${error.message}`, error.code)
  if (data && opts.estado && opts.estado !== current.estado) {
    await logEvent(supabase, current.id, current.estado, opts.estado, current.reclamo_id ? 'retomando proceso abandonado' : null)
  }
  return data
}

/**
 * Aplica la resolución y deja el documento en ready, manual, not_receipt, needs_review,
 * needs_provider o error. Solo desde estados resolubles o durante una extracción reclamada.
 */
export async function applyResolution(supabase: DB, doc: PurchaseDocument): Promise<PurchaseDocument> {
  const allowed = RESOLVABLE.includes(doc.estado) || (doc.estado === 'extracting' && !!doc.reclamo_id)
  if (!allowed) throw new Error('El documento no se puede resolver en su estado actual')
  try {
    const result = await resolveDocument(supabase, doc)
    return await transition(supabase, doc, result.estado, result.fields, result.mensaje)
  } catch (e) {
    if (e instanceof ConcurrentChangeError) throw e
    const base = doc.datos_extraidos ? displayFields(doc.datos_extraidos as never) : {}
    if (isReviewError(e)) {
      return transition(supabase, doc, e.estado, { ...base, ...CLEARED_RESOLUTION }, e.message)
    }
    return transition(supabase, doc, 'error', { ...base, ...CLEARED_RESOLUTION }, (e as Error).message.slice(0, 500))
  }
}

export async function findBySha(supabase: DB, sha: string) {
  const { data } = await supabase
    .from('purchase_documents')
    .select('id, archivo_nombre')
    .eq('sha256', sha)
    .not('estado', 'in', '(duplicate,excluded)')
    .limit(1)
    .maybeSingle()
  return data
}

export async function loadDoc(supabase: DB, id: string): Promise<PurchaseDocument> {
  const { data, error } = await supabase.from('purchase_documents').select('*').eq('id', id).maybeSingle()
  if (error) throw new Error(`No se pudo leer el documento: ${error.message}`)
  if (!data) throw new Error('El documento no existe')
  return data
}

/** Mensaje de bloqueo si hay una creación en Alegra sin confirmar (no se debe editar el documento). */
export function pendingCreationBlock(doc: Pick<PurchaseDocument, 'alegra_creacion_intentada_en' | 'alegra_ds_id'>): string | null {
  return doc.alegra_creacion_intentada_en && !doc.alegra_ds_id
    ? 'Hay una creación en Alegra sin confirmar: reintenta la generación (se verificará si el DS ya existe) antes de modificar el documento'
    : null
}
