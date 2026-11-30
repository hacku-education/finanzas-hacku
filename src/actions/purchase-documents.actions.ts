'use server'

/**
 * Lotes y documentos de Documentos Soporte: carga, extracción con IA y resolución.
 * Un documento por llamada (ADR-2): el cliente orquesta la cola con concurrencia limitada.
 * Todas las acciones exigen el permiso `puede_documentos_soporte` (ADR-10).
 * Spec: specs/004-automatizacion-facturas-compra (US1–US3, T012–T014).
 */

import { createHash } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/server'
import { requireDocumentosSoportePermission } from '@/lib/auth/permissions'
import { EDITABLE, EXCLUDABLE, EXTRACTABLE, RESOLVABLE } from '@/lib/purchase-docs/estados'
import { extractForeignReceipt, UnsupportedFileError } from '@/lib/purchase-docs/extract'
import {
  CLEARED_RESOLUTION,
  displayFields,
  invalidateProvidersCache,
} from '@/lib/purchase-docs/pipeline'
import { diffCorrections } from '@/lib/purchase-docs/corrections'
import {
  applyResolution,
  claimDocument,
  ConcurrentChangeError,
  DbError,
  findBySha,
  guardedUpdate,
  isClaimStale,
  loadDoc,
  logEvent,
  pendingCreationBlock,
  transition,
} from '@/lib/purchase-docs/doc-store'
import { norm } from '@/lib/purchase-docs/matching'
import { createForeignProvider } from '@/lib/alegra-client'
import {
  foreignProviderSchema,
  receiptCorrectionsSchema,
  type ForeignProviderFormInput,
  type ReceiptCorrectionsInput,
} from '@/lib/validations/purchase-document.schema'
import { MAX_FILE_BYTES } from '@/lib/purchase-docs/validate'
import type { ExtractedReceipt, PurchaseDocEstado, ReceiptCorrections } from '@/lib/purchase-docs/types'
import type { Database, Json } from '@/types/database.types'

type DB = SupabaseClient<Database>
export type PurchaseBatch = Database['public']['Tables']['purchase_batches']['Row']
export type PurchaseDocument = Database['public']['Tables']['purchase_documents']['Row']

export type PurchaseDocumentEvent = Database['public']['Tables']['purchase_document_events']['Row']

export type BatchSummary = PurchaseBatch & { total: number; counts: Partial<Record<PurchaseDocEstado, number>> }

const BUCKET = 'purchase-documents'
const STALE_EXTRACTING_MS = 5 * 60 * 1000

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

// ---------------------------------------------------------------------------
// Lotes
// ---------------------------------------------------------------------------

export async function getBatches(): Promise<BatchSummary[]> {
  await requireDocumentosSoportePermission()
  const supabase = await createClient()
  const [batchesRes, docsRes] = await Promise.all([
    supabase.from('purchase_batches').select('*').order('periodo', { ascending: false }),
    supabase.from('purchase_documents').select('lote_id, estado'),
  ])
  if (batchesRes.error) throw new Error(`No se pudieron cargar los lotes: ${batchesRes.error.message}`)
  if (docsRes.error) throw new Error(`No se pudieron cargar los documentos: ${docsRes.error.message}`)

  const byBatch = new Map<string, Partial<Record<PurchaseDocEstado, number>>>()
  for (const d of docsRes.data ?? []) {
    const counts = byBatch.get(d.lote_id) ?? {}
    counts[d.estado] = (counts[d.estado] ?? 0) + 1
    byBatch.set(d.lote_id, counts)
  }
  return (batchesRes.data ?? []).map((b) => {
    const counts = byBatch.get(b.id) ?? {}
    const total = Object.values(counts).reduce((a, n) => a + (n ?? 0), 0)
    return { ...b, counts, total }
  })
}

/** Crea el lote de un mes (`YYYY-MM`). */
export async function createBatch(
  periodo: string,
  nombre?: string
): Promise<{ ok: true; batch: PurchaseBatch } | { ok: false; error: string }> {
  await requireDocumentosSoportePermission()
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(periodo)) return { ok: false, error: 'Periodo inválido (usa AAAA-MM)' }

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('purchase_batches')
    .insert({ periodo: `${periodo}-01`, nombre: nombre?.trim() || null })
    .select('*')
    .single()
  if (error) {
    return {
      ok: false,
      error: error.code === '23505' ? `Ya existe un lote para ${periodo}` : `No se pudo crear el lote: ${error.message}`,
    }
  }
  revalidatePath('/compras-alegra')
  return { ok: true, batch: data }
}

export async function getBatch(id: string): Promise<PurchaseBatch | null> {
  await requireDocumentosSoportePermission()
  const supabase = await createClient()
  const { data, error } = await supabase.from('purchase_batches').select('*').eq('id', id).maybeSingle()
  if (error) throw new Error(`No se pudo cargar el lote: ${error.message}`)
  return data
}

export async function getBatchDocuments(loteId: string): Promise<PurchaseDocument[]> {
  await requireDocumentosSoportePermission()
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('purchase_documents')
    .select('*')
    .eq('lote_id', loteId)
    .order('created_at', { ascending: true })
  if (error) throw new Error(`No se pudieron cargar los documentos: ${error.message}`)
  return data ?? []
}

// ---------------------------------------------------------------------------
// Carga
// ---------------------------------------------------------------------------

/**
 * Registra un archivo ya subido a Storage por el navegador.
 * Si el contenido (sha256) ya existe, la fila queda `duplicate` y no se extrae.
 */
export async function registerUploadedFile(input: {
  loteId: string
  ruta: string
  nombre: string
  tipo: string
  tamano: number
  sha256: string
}): Promise<PurchaseDocument> {
  await requireDocumentosSoportePermission()
  if (!input.ruta.startsWith(`${input.loteId}/`)) throw new Error('Ruta de archivo inválida para el lote')
  if (!/^[a-f0-9]{64}$/.test(input.sha256)) throw new Error('Hash del archivo inválido')

  const supabase = await createClient()
  const row = {
    lote_id: input.loteId,
    archivo_ruta: input.ruta,
    archivo_nombre: input.nombre,
    archivo_tipo: input.tipo || null,
    archivo_tamano_bytes: input.tamano,
    sha256: input.sha256,
  }

  const original = await findBySha(supabase, input.sha256)
  if (!original) {
    const { data, error } = await supabase.from('purchase_documents').insert(row).select('*').single()
    if (!error) {
      await logEvent(supabase, data.id, null, 'uploaded', null)
      return data
    }
    if (error.code !== '23505') throw new Error(`No se pudo registrar el archivo: ${error.message}`)
    // Carrera: otro archivo idéntico se registró entre la consulta y el insert
  }

  const first = original ?? (await findBySha(supabase, input.sha256))
  const mensaje = first
    ? `mismo archivo ya cargado: ${first.archivo_nombre}`
    : 'mismo archivo ya cargado'
  const { data, error } = await supabase
    .from('purchase_documents')
    .insert({ ...row, estado: 'duplicate', duplicado_de: first?.id ?? null, mensaje })
    .select('*')
    .single()
  if (error) throw new Error(`No se pudo registrar el archivo: ${error.message}`)
  await logEvent(supabase, data.id, null, 'duplicate', mensaje)
  return data
}

// ---------------------------------------------------------------------------
// Extracción + resolución
// ---------------------------------------------------------------------------

/** Reclama el documento para extraer (evita dos extracciones simultáneas). */
async function claimForExtraction(supabase: DB, id: string): Promise<PurchaseDocument | null> {
  const current = await loadDoc(supabase, id)
  const freeAndExtractable = EXTRACTABLE.includes(current.estado) && !current.reclamo_id
  const abandoned = current.estado === 'extracting' && isClaimStale(current, STALE_EXTRACTING_MS)
  if (!freeAndExtractable && !abandoned) return null
  if (pendingCreationBlock(current)) return null
  return claimDocument(supabase, current, { estado: 'extracting', countAttempt: true })
}

/**
 * Descarga el archivo, lo extrae con IA y lo resuelve.
 * Devuelve el documento actualizado, o null si no se pudo reclamar (otro proceso lo tiene
 * o su estado no permite extraer).
 */
export async function extractDocument(id: string): Promise<PurchaseDocument | null> {
  await requireDocumentosSoportePermission()
  const supabase = await createClient()
  const doc = await claimForExtraction(supabase, id)
  if (!doc) return null

  try {
    if ((doc.archivo_tamano_bytes ?? 0) > MAX_FILE_BYTES) {
      return await transition(supabase, doc, 'needs_review', {}, 'archivo de más de 10 MB')
    }

    const { data: blob, error } = await supabase.storage.from(BUCKET).download(doc.archivo_ruta)
    if (error || !blob) throw new Error(`No se pudo descargar el archivo: ${error?.message ?? 'vacío'}`)
    const bytes = new Uint8Array(await blob.arrayBuffer())
    if (bytes.byteLength > MAX_FILE_BYTES) {
      return await transition(supabase, doc, 'needs_review', {}, 'archivo de más de 10 MB')
    }

    // El hash lo calcula el navegador; aquí se verifica contra el contenido real.
    const sha = sha256Hex(bytes)
    if (sha !== doc.sha256) {
      try {
        await guardedUpdate(supabase, doc, { sha256: sha })
      } catch (e) {
        if (e instanceof DbError && e.code === '23505') {
          return await transition(supabase, doc, 'duplicate', {}, 'mismo archivo ya cargado')
        }
        throw e
      }
    }

    let extracted
    try {
      extracted = await extractForeignReceipt(bytes, doc.archivo_tipo ?? '', doc.archivo_nombre)
    } catch (e) {
      if (e instanceof UnsupportedFileError) return await transition(supabase, doc, 'needs_review', {}, e.message)
      throw e
    }

    if (!extracted.is_receipt) {
      return await transition(
        supabase,
        doc,
        'not_receipt',
        { datos_extraidos: extracted as unknown as Json, ...CLEARED_RESOLUTION },
        'no es un recibo'
      )
    }

    const saved = await guardedUpdate(supabase, doc, {
      datos_extraidos: extracted as unknown as Json,
      ...displayFields(extracted),
    })
    return await applyResolution(supabase, saved)
  } catch (e) {
    if (e instanceof ConcurrentChangeError) return null
    return transition(supabase, doc, 'error', {}, (e as Error).message.slice(0, 500)).catch(() => null)
  }
}

/** Vuelve a resolver (proveedor, pago, concepto, TRM) sin llamar a la IA. */
export async function resolveDocumentAgain(id: string): Promise<PurchaseDocument | null> {
  await requireDocumentosSoportePermission()
  const supabase = await createClient()
  const doc = await loadDoc(supabase, id)
  if (!RESOLVABLE.includes(doc.estado) || !doc.datos_extraidos || doc.reclamo_id) return null
  if (pendingCreationBlock(doc)) throw new Error(pendingCreationBlock(doc)!)
  return applyResolution(supabase, doc)
}

// ---------------------------------------------------------------------------
// Revisión (US2)
// ---------------------------------------------------------------------------

type ActionResult = { ok: true; doc: PurchaseDocument } | { ok: false; error: string }

/** Ejecuta una acción de revisión convirtiendo conflictos de concurrencia en un error legible. */
async function asResult(fn: () => Promise<ActionResult>): Promise<ActionResult> {
  try {
    return await fn()
  } catch (e) {
    if (e instanceof ConcurrentChangeError) return { ok: false, error: e.message }
    throw e
  }
}

/** URL temporal (10 min) para ver el archivo original. */
export async function getDocumentFileUrl(id: string): Promise<string> {
  await requireDocumentosSoportePermission()
  const supabase = await createClient()
  const doc = await loadDoc(supabase, id)
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(doc.archivo_ruta, 600)
  if (error || !data) throw new Error(`No se pudo abrir el archivo: ${error?.message ?? 'sin URL'}`)
  return data.signedUrl
}

export async function getDocumentEvents(id: string): Promise<PurchaseDocumentEvent[]> {
  await requireDocumentosSoportePermission()
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('purchase_document_events')
    .select('*')
    .eq('documento_id', id)
    .order('created_at', { ascending: false })
    .limit(50)
  if (error) throw new Error(`No se pudo cargar el historial: ${error.message}`)
  return data ?? []
}

/**
 * Guarda las correcciones del usuario (solo lo que difiere de lo extraído) y
 * vuelve a resolver el documento sin llamar a la IA.
 */
export async function updateDocumentCorrections(id: string, input: ReceiptCorrectionsInput): Promise<ActionResult> {
  await requireDocumentosSoportePermission()
  const parsed = receiptCorrectionsSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Datos inválidos' }

  const supabase = await createClient()
  const doc = await loadDoc(supabase, id)
  if (!EDITABLE.includes(doc.estado) || doc.reclamo_id) {
    return { ok: false, error: 'El documento no se puede editar en su estado actual' }
  }
  const blocked = pendingCreationBlock(doc)
  if (blocked) return { ok: false, error: blocked }
  if (!doc.datos_extraidos) return { ok: false, error: 'El documento no tiene datos extraídos' }

  const corrections = diffCorrections(doc.datos_extraidos as unknown as ExtractedReceipt, parsed.data as ReceiptCorrections)
  return asResult(async () => {
    const saved = await guardedUpdate(supabase, doc, { datos_corregidos: (corrections ?? null) as unknown as Json })
    await logEvent(supabase, id, doc.estado, doc.estado, corrections ? 'datos corregidos manualmente' : 'correcciones eliminadas')
    return { ok: true, doc: await applyResolution(supabase, saved) }
  })
}

/** Excluye el documento del lote (no se generará). */
export async function excludeDocument(id: string, motivo: string): Promise<ActionResult> {
  await requireDocumentosSoportePermission()
  const reason = motivo.trim()
  if (!reason) return { ok: false, error: 'Indica el motivo de la exclusión' }

  const supabase = await createClient()
  const doc = await loadDoc(supabase, id)
  if (!EXCLUDABLE.includes(doc.estado) || doc.reclamo_id) {
    return { ok: false, error: 'El documento no se puede excluir en su estado actual' }
  }
  const blocked = pendingCreationBlock(doc)
  if (blocked) return { ok: false, error: blocked }
  return asResult(async () => ({
    ok: true,
    doc: await transition(supabase, doc, 'excluded', { motivo_exclusion: reason }, `excluido: ${reason}`),
  }))
}

/** Devuelve al lote un documento excluido. */
export async function restoreDocument(id: string): Promise<ActionResult> {
  await requireDocumentosSoportePermission()
  const supabase = await createClient()
  const doc = await loadDoc(supabase, id)
  if (doc.estado !== 'excluded') return { ok: false, error: 'El documento no está excluido' }
  return asResult(() => restoreExcluded(supabase, doc))
}

async function restoreExcluded(supabase: DB, doc: PurchaseDocument): Promise<ActionResult> {
  // Si mientras estuvo excluido se cargó el mismo archivo, este queda como duplicado.
  const other = await findBySha(supabase, doc.sha256)
  if (other && other.id !== doc.id) {
    const updated = await transition(
      supabase,
      doc,
      'duplicate',
      { motivo_exclusion: null, duplicado_de: other.id },
      `mismo archivo ya cargado: ${other.archivo_nombre}`
    )
    return { ok: true, doc: updated }
  }

  if (!doc.datos_extraidos) {
    const updated = await transition(supabase, doc, 'uploaded', { motivo_exclusion: null }, 'restaurado')
    return { ok: true, doc: updated }
  }
  const restored = await transition(supabase, doc, 'needs_review', { motivo_exclusion: null }, 'restaurado')
  return { ok: true, doc: await applyResolution(supabase, restored) }
}

/**
 * Crea el proveedor del exterior en Alegra (o enlaza el existente con la misma
 * identificación) y vuelve a resolver el documento.
 */
export async function createProviderForDocument(id: string, input: ForeignProviderFormInput): Promise<ActionResult> {
  await requireDocumentosSoportePermission()
  const parsed = foreignProviderSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Datos inválidos' }

  const supabase = await createClient()
  const doc = await loadDoc(supabase, id)
  if (!EDITABLE.includes(doc.estado) || doc.reclamo_id) {
    return { ok: false, error: 'El documento no se puede modificar en su estado actual' }
  }
  const blocked = pendingCreationBlock(doc)
  if (blocked) return { ok: false, error: blocked }

  let provider
  try {
    provider = await createForeignProvider(parsed.data)
  } catch (e) {
    return { ok: false, error: `Alegra no creó el proveedor: ${(e as Error).message}` }
  }
  invalidateProvidersCache()

  // Para que la resolución lo encuentre aunque el nombre del recibo difiera, se
  // corrige el nombre e identificación del proveedor del documento.
  const extracted = doc.datos_extraidos as unknown as ExtractedReceipt | null
  const created = provider
  return asResult(async () => {
    let current = doc
    if (extracted) {
      const previous = (doc.datos_corregidos ?? {}) as ReceiptCorrections
      const corrections = diffCorrections(extracted, {
        ...previous,
        vendor_name: created.name,
        vendor_tax_id: parsed.data.identificationNumber,
      })
      current = await guardedUpdate(supabase, doc, { datos_corregidos: (corrections ?? null) as unknown as Json })
    }
    await logEvent(
      supabase,
      id,
      doc.estado,
      doc.estado,
      created.existing ? `proveedor existente enlazado: ${created.name}` : `proveedor creado en Alegra: ${created.name}`
    )
    return { ok: true, doc: await applyResolution(supabase, current) }
  })
}

/**
 * Guarda el nombre del proveedor que trae el recibo como alias del proveedor de
 * Alegra resuelto (crea la regla o agrega el alias a la existente).
 */
export async function saveAliasFromDocument(id: string): Promise<{ ok: true; mensaje: string } | { ok: false; error: string }> {
  await requireDocumentosSoportePermission()
  const supabase = await createClient()
  const doc = await loadDoc(supabase, id)
  const extracted = doc.datos_extraidos as unknown as ExtractedReceipt | null
  const alias = extracted?.vendor_name?.trim()
  if (!doc.alegra_proveedor_id || !alias) {
    return { ok: false, error: 'El documento necesita un proveedor resuelto y un nombre de proveedor en el recibo' }
  }

  const { data: rules, error } = await supabase
    .from('vendor_billing_rules')
    .select('id, nombre, aliases, alegra_proveedor_id')
  if (error) return { ok: false, error: `No se pudo leer la regla: ${error.message}` }

  const key = norm(alias)
  const conflict = (rules ?? []).find(
    (r) => String(r.alegra_proveedor_id) !== doc.alegra_proveedor_id && r.aliases.some((a) => norm(a) === key)
  )
  if (conflict) {
    return { ok: false, error: `"${alias}" ya es alias de la regla "${conflict.nombre}" de otro proveedor` }
  }
  const rule = (rules ?? []).find((r) => String(r.alegra_proveedor_id) === doc.alegra_proveedor_id)

  if (rule) {
    if (rule.aliases.some((a) => norm(a) === key)) {
      return { ok: true, mensaje: `"${alias}" ya era alias de la regla` }
    }
    const { error: upErr } = await supabase
      .from('vendor_billing_rules')
      .update({ aliases: [...rule.aliases, alias] })
      .eq('id', rule.id)
    if (upErr) return { ok: false, error: `No se pudo guardar el alias: ${upErr.message}` }
    return { ok: true, mensaje: `Alias "${alias}" agregado a la regla existente` }
  }

  const { error: insErr } = await supabase.from('vendor_billing_rules').insert({
    nombre: doc.alegra_proveedor_nombre ?? alias,
    aliases: [alias],
    alegra_proveedor_id: doc.alegra_proveedor_id,
  })
  if (insErr) return { ok: false, error: `No se pudo crear la regla: ${insErr.message}` }
  return { ok: true, mensaje: `Regla creada con el alias "${alias}"` }
}
