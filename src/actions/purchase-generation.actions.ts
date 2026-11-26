/* eslint-disable @typescript-eslint/no-explicit-any */
'use server'

/**
 * Generación y sellado de Documentos Soporte en Alegra (US4, US5, ADR-3, ADR-7, ADR-9).
 *
 * SEGURIDAD: por defecto todo corre en MODO SIMULACIÓN (DS_ALEGRA_MODE distinto de "live"):
 * se valida y arma el payload, pero no se crea, adjunta, sella ni modifica nada en Alegra,
 * y no se crea el registro en Facturas Gasto. Además, el cliente envía el modo que mostró al
 * usuario y la acción se rechaza si no coincide con el del servidor.
 *
 * Idempotencia (modo live):
 *  - Cada proceso reclama la fila con un token; todas sus escrituras exigen ese token.
 *  - Antes del POST se marca `alegra_creacion_intentada_en` y se guarda el payload. Si un intento
 *    quedó sin `alegra_ds_id` (respuesta perdida, error de red, caída), el siguiente intento
 *    busca el DS por su marcador [hk:<id>] en TODOS los DS del proveedor de esa fecha antes de
 *    crear otro. Si la búsqueda no es concluyente, no se crea nada.
 *  - Si la fila ya tiene `alegra_ds_id`, nunca se vuelve a crear.
 *  - El gasto tiene un vínculo único `documento_soporte_id`: no se puede duplicar.
 */

import { createClient } from '@/lib/supabase/server'
import { requireDocumentosSoportePermission } from '@/lib/auth/permissions'
import {
  attachToBill,
  createBill,
  findSupportDocumentByMarker,
  getBill,
  isAlegraRejection,
  updateBill,
} from '@/lib/alegra-client'
import {
  claimDocument,
  ConcurrentChangeError,
  guardedUpdate,
  isClaimStale,
  loadDoc,
  logEvent,
  transition,
  type DB,
  type PurchaseDocument,
} from '@/lib/purchase-docs/doc-store'
import { isReviewError } from '@/lib/purchase-docs/errors'
import { buildExpenseInvoice } from '@/lib/purchase-docs/expense'
import { dsAlegraMode, type DsAlegraMode } from '@/lib/purchase-docs/mode'
import { buildStampPayload, hasDocumentMarker } from '@/lib/purchase-docs/payload'
import { CLEARED_RESOLUTION, resolveDocument } from '@/lib/purchase-docs/pipeline'
import { interpretStampResponse } from '@/lib/purchase-docs/stamp'

const BUCKET = 'purchase-documents'
/** Tiempo tras el cual un proceso de generación/completar/sellar se considera abandonado. */
const STALE_PROCESSING_MS = 10 * 60 * 1000

const cop = (n: number | null | undefined) =>
  n == null ? '—' : `$ ${Math.round(Number(n)).toLocaleString('es-CO')}`

const MODE_MISMATCH = 'El modo de Alegra del servidor cambió; recarga la página antes de continuar'

export type GenerateResult =
  | { ok: true; doc: PurchaseDocument; simulated: boolean }
  | { ok: false; error: string; doc?: PurchaseDocument }

export async function getDsAlegraMode(): Promise<DsAlegraMode> {
  await requireDocumentosSoportePermission()
  return dsAlegraMode()
}

// ---------------------------------------------------------------------------
// Vista previa
// ---------------------------------------------------------------------------

export interface PreviewResult {
  mode: DsAlegraMode
  payload: Record<string, unknown>
  totalCop: number | null
  proveedor: string | null
  mensaje: string
}

/** Vuelve a resolver y devuelve el payload exacto que se enviaría (no persiste nada). */
export async function previewDocument(
  id: string
): Promise<{ ok: true; preview: PreviewResult } | { ok: false; error: string }> {
  await requireDocumentosSoportePermission()
  const supabase = await createClient()
  const doc = await loadDoc(supabase, id)
  if (doc.estado !== 'ready') return { ok: false, error: 'Solo se pueden previsualizar documentos listos' }
  try {
    const result = await resolveDocument(supabase, doc)
    if (result.estado !== 'ready') return { ok: false, error: result.mensaje }
    return {
      ok: true,
      preview: {
        mode: dsAlegraMode(),
        payload: result.fields.alegra_payload as Record<string, unknown>,
        totalCop: (result.fields.total_cop as number | null) ?? null,
        proveedor: (result.fields.alegra_proveedor_nombre as string | null) ?? null,
        mensaje: result.mensaje,
      },
    }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}

// ---------------------------------------------------------------------------
// Pasos posteriores a la creación del DS
// ---------------------------------------------------------------------------

/** Crea (o enlaza, si ya existe) el gasto del documento. Idempotente por `documento_soporte_id`. */
async function ensureExpense(supabase: DB, doc: PurchaseDocument): Promise<{ id?: string; aviso?: string }> {
  // ¿Ya existe un gasto para este documento? (p. ej. falló guardar el vínculo inverso)
  const { data: existing } = await (supabase as any)
    .from('expense_invoices')
    .select('id')
    .eq('documento_soporte_id', doc.id)
    .maybeSingle()
  if (existing?.id) return { id: existing.id }

  let rule = null
  if (doc.regla_proveedor_id) {
    const { data } = await supabase
      .from('vendor_billing_rules')
      .select('tipo_gasto, area_gasto, categoria_gasto')
      .eq('id', doc.regla_proveedor_id)
      .maybeSingle()
    rule = data
  }
  const expense = buildExpenseInvoice(
    {
      ...doc,
      subtotal: doc.subtotal != null ? Number(doc.subtotal) : null,
      total: doc.total != null ? Number(doc.total) : null,
      total_cop: doc.total_cop != null ? Number(doc.total_cop) : null,
      trm: doc.trm != null ? Number(doc.trm) : null,
    },
    rule
  )
  if (!expense.ok) return { aviso: expense.reason }

  const { data: inserted, error } = await (supabase as any)
    .from('expense_invoices')
    .insert({ ...expense.row, documento_soporte_id: doc.id })
    .select('id')
    .single()
  if (!error) return { id: inserted.id }
  if (error.code === '23505') {
    // Otro proceso lo creó al mismo tiempo: se enlaza el existente.
    const { data: other } = await (supabase as any)
      .from('expense_invoices')
      .select('id')
      .eq('documento_soporte_id', doc.id)
      .maybeSingle()
    if (other?.id) return { id: other.id }
  }
  return { aviso: `no se creó en Facturas Gasto: ${error.message}` }
}

/**
 * Completa un DS ya existente en Alegra: números de DS y CE, adjunto y gasto.
 * Tolerante a fallos (el DS ya existe); cada pendiente queda como aviso para reintentar.
 * `doc` debe estar reclamado por el proceso que llama.
 */
async function finalizeCreated(supabase: DB, doc: PurchaseDocument, mode: DsAlegraMode): Promise<PurchaseDocument> {
  const avisos: string[] = []
  let current = doc

  // Números de DS y CE (igual que annotateStatement del Worker). Solo lectura.
  if (!current.alegra_ds_numero || !current.alegra_ce_numero) {
    try {
      const bill = await getBill(current.alegra_ds_id!)
      const pay = bill.payments?.[0]
      current = await guardedUpdate(supabase, current, {
        alegra_ds_numero: bill.numberTemplate?.fullNumber ?? current.alegra_ds_numero,
        alegra_ce_id: pay?.id != null ? String(pay.id) : current.alegra_ce_id,
        alegra_ce_numero: pay?.number != null ? String(pay.number) : current.alegra_ce_numero,
      })
      if (!current.alegra_ds_numero || !current.alegra_ce_numero) {
        avisos.push('Alegra no devolvió el número del DS o del CE')
      }
    } catch (e) {
      if (e instanceof ConcurrentChangeError) throw e
      avisos.push(`no se pudieron leer los números: ${(e as Error).message.slice(0, 150)}`)
    }
  }

  if (mode === 'live') {
    // Adjunto del recibo
    if (current.adjunto_ok !== true) {
      let ok = false
      try {
        const { data: blob, error } = await supabase.storage.from(BUCKET).download(current.archivo_ruta)
        if (error || !blob) throw new Error(error?.message ?? 'archivo vacío')
        await attachToBill(
          current.alegra_ds_id!,
          current.archivo_nombre,
          new Uint8Array(await blob.arrayBuffer()),
          current.archivo_tipo ?? 'application/pdf'
        )
        ok = true
      } catch (e) {
        avisos.push(`SIN adjunto: ${(e as Error).message.slice(0, 150)}`)
      }
      current = await guardedUpdate(supabase, current, { adjunto_ok: ok })
    }

    // Facturas Gasto (idempotente)
    if (!current.factura_gasto_id) {
      const expense = await ensureExpense(supabase, current)
      if (expense.id) current = await guardedUpdate(supabase, current, { factura_gasto_id: expense.id })
      if (expense.aviso) avisos.push(expense.aviso)
    }
  } else if (current.adjunto_ok !== true || !current.factura_gasto_id) {
    avisos.push('adjunto y gasto pendientes: se completan en modo live')
  }

  const numeros =
    current.alegra_ds_numero && current.alegra_ce_numero
      ? `${current.alegra_ds_numero} - CE${current.alegra_ce_numero}`
      : `DS id ${current.alegra_ds_id}`
  const estadoFinal = doc.estado === 'stamped' ? 'stamped' : 'created'
  return transition(supabase, current, estadoFinal, {}, [numeros, ...avisos].join(' · ').slice(0, 500))
}

/** ¿Al DS le falta algo por completar (números, adjunto o gasto)? */
function hasPendingCompletion(doc: PurchaseDocument): boolean {
  return !doc.alegra_ds_numero || !doc.alegra_ce_numero || doc.adjunto_ok !== true || !doc.factura_gasto_id
}

// ---------------------------------------------------------------------------
// Generación
// ---------------------------------------------------------------------------

/** Reclama la fila para generar (ready/error libres, o una generación abandonada). */
async function claimForGeneration(supabase: DB, id: string): Promise<PurchaseDocument | { error: string }> {
  const current = await loadDoc(supabase, id)
  const abandoned = current.estado === 'processing' && isClaimStale(current, STALE_PROCESSING_MS)

  if (current.estado === 'processing' && !abandoned) return { error: 'El documento ya se está generando' }
  if (!abandoned) {
    if (!['ready', 'error'].includes(current.estado)) {
      return { error: 'Solo se pueden generar documentos listos (o reintentar los que fallaron)' }
    }
    if (current.reclamo_id) return { error: 'El documento está siendo procesado por otra acción' }
    if (current.estado === 'error' && !current.datos_extraidos) {
      return { error: 'El documento no tiene datos extraídos; extráelo de nuevo' }
    }
  }

  const claimed = await claimDocument(supabase, current, { estado: 'processing', countAttempt: true })
  return claimed ?? { error: 'El documento cambió mientras se procesaba; actualiza la página' }
}

/**
 * Busca el DS de un intento anterior sin confirmar. Usa el proveedor y la fecha del payload
 * guardado ANTES de ese POST. Lanza si no puede concluir.
 */
async function reconcilePendingCreation(doc: PurchaseDocument): Promise<string | null> {
  const payload = (doc.alegra_payload ?? {}) as { provider?: string; date?: string }
  if (!payload.provider || !payload.date) {
    throw new Error('Hay un intento de creación sin el payload guardado: verificar manualmente en Alegra')
  }
  const found = await findSupportDocumentByMarker(String(payload.provider), String(payload.date), (obs) =>
    hasDocumentMarker(obs, doc.id)
  )
  return found ? String(found.id) : null
}

/**
 * Genera el DS (+ CE) de un documento. En modo simulación no escribe nada en Alegra:
 * valida, arma el payload y deja el documento en `ready` con el resultado.
 * `expectedMode` es el modo que la UI mostró al usuario al confirmar.
 */
export async function generateDocument(id: string, expectedMode: DsAlegraMode): Promise<GenerateResult> {
  const user = await requireDocumentosSoportePermission()
  const mode = dsAlegraMode()
  if (mode !== expectedMode) return { ok: false, error: MODE_MISMATCH }

  const supabase = await createClient()
  const claim = await claimForGeneration(supabase, id)
  if ('error' in claim) return { ok: false, error: claim.error }
  let doc = claim

  try {
    // 1. Ya existe en Alegra: nunca se vuelve a crear, solo se completa.
    if (doc.alegra_ds_id) {
      return { ok: true, doc: await finalizeCreated(supabase, doc, mode), simulated: false }
    }

    // 2. Intento anterior sin confirmar: reconciliar ANTES de cualquier POST (solo live).
    if (doc.alegra_creacion_intentada_en) {
      if (mode !== 'live') {
        const updated = await transition(
          supabase,
          doc,
          'error',
          {},
          'Hay una creación en Alegra sin confirmar; se verificará al reintentar en modo live'
        )
        return { ok: false, error: updated.mensaje ?? '', doc: updated }
      }
      const existingId = await reconcilePendingCreation(doc)
      if (existingId) {
        doc = await guardedUpdate(supabase, doc, {
          alegra_ds_id: existingId,
          generado_por: user.id,
          generado_en: new Date().toISOString(),
        })
        await logEvent(supabase, doc.id, 'processing', 'processing', `DS existente enlazado por marcador (id ${existingId})`)
        return { ok: true, doc: await finalizeCreated(supabase, doc, mode), simulated: false }
      }
      // Verificado que no existe: se puede crear de nuevo.
    }

    // 3. Revalidar con los datos actuales (tarjetas, reglas, TRM) y rearmar el payload.
    let result
    try {
      result = await resolveDocument(supabase, doc)
    } catch (e) {
      if (isReviewError(e)) {
        const updated = await transition(supabase, doc, e.estado, CLEARED_RESOLUTION, e.message)
        return { ok: false, error: e.message, doc: updated }
      }
      throw e
    }
    if (result.estado !== 'ready') {
      const updated = await transition(supabase, doc, result.estado, result.fields, result.mensaje)
      return { ok: false, error: result.mensaje, doc: updated }
    }

    // 4. Simulación: nada sale hacia Alegra.
    if (mode !== 'live') {
      const updated = await transition(
        supabase,
        doc,
        'ready',
        result.fields,
        `Simulación OK: se crearía el DS por ${cop(result.fields.total_cop as number)} (no se envió nada a Alegra)`
      )
      return { ok: true, doc: updated, simulated: true }
    }

    // 5. Marcar el intento y guardar el payload ANTES del POST.
    doc = await guardedUpdate(supabase, doc, {
      ...result.fields,
      alegra_creacion_intentada_en: new Date().toISOString(),
    })

    let billId: string
    try {
      const bill = await createBill(result.fields.alegra_payload as Record<string, unknown>)
      billId = String(bill.id)
    } catch (e) {
      if (isAlegraRejection(e)) {
        // Alegra rechazó la petición: con certeza no creó nada. Se libera el intento.
        doc = await guardedUpdate(supabase, doc, { alegra_creacion_intentada_en: null })
        const message = `Alegra rechazó el DS: ${(e as Error).message}`.slice(0, 500)
        const updated = await transition(supabase, doc, 'error', {}, message)
        return { ok: false, error: message, doc: updated }
      }
      // Resultado incierto (red, timeout, 5xx): el intento queda marcado para reconciliar.
      const message =
        `No se sabe si Alegra creó el DS (${(e as Error).message.slice(0, 200)}). ` +
        'Al reintentar se verificará por su marcador antes de crear otro.'
      const updated = await transition(supabase, doc, 'error', {}, message)
      return { ok: false, error: message, doc: updated }
    }

    // 6. Guardar el id de inmediato. Si falla, el intento marcado permite enlazarlo después.
    doc = await guardedUpdate(supabase, doc, {
      alegra_ds_id: billId,
      generado_por: user.id,
      generado_en: new Date().toISOString(),
    })
    await logEvent(supabase, doc.id, 'processing', 'processing', `DS creado en Alegra (id ${billId})`)

    return { ok: true, doc: await finalizeCreated(supabase, doc, mode), simulated: false }
  } catch (e) {
    if (e instanceof ConcurrentChangeError) return { ok: false, error: e.message }
    const message = (e as Error).message.slice(0, 500)
    const updated = await transition(supabase, doc, 'error', {}, message).catch(() => undefined)
    return { ok: false, error: message, doc: updated }
  }
}

// ---------------------------------------------------------------------------
// Acciones sobre DS ya creados
// ---------------------------------------------------------------------------

/** Reclama un DS creado/sellado sin cambiar su estado (completar o sellar). */
async function claimCreated(
  supabase: DB,
  id: string,
  estados: Array<'created' | 'stamped'>
): Promise<PurchaseDocument | { error: string }> {
  const current = await loadDoc(supabase, id)
  if (!estados.includes(current.estado as 'created' | 'stamped') || !current.alegra_ds_id) {
    return { error: 'La acción no aplica al estado actual del documento' }
  }
  if (current.reclamo_id && !isClaimStale(current, STALE_PROCESSING_MS)) {
    return { error: 'El documento está siendo procesado por otra acción' }
  }
  const claimed = await claimDocument(supabase, current)
  return claimed ?? { error: 'El documento cambió mientras se procesaba; actualiza la página' }
}

/** Re-consulta números de DS y CE y, en modo live, reintenta adjunto y gasto pendientes. */
export async function completeCreatedDocument(id: string, expectedMode: DsAlegraMode): Promise<GenerateResult> {
  await requireDocumentosSoportePermission()
  const mode = dsAlegraMode()
  if (mode !== expectedMode) return { ok: false, error: MODE_MISMATCH }

  const supabase = await createClient()
  const current = await loadDoc(supabase, id)
  if (!hasPendingCompletion(current)) return { ok: false, error: 'El DS no tiene pendientes por completar' }

  const claim = await claimCreated(supabase, id, ['created', 'stamped'])
  if ('error' in claim) return { ok: false, error: claim.error }
  try {
    return { ok: true, doc: await finalizeCreated(supabase, claim, mode), simulated: mode !== 'live' }
  } catch (e) {
    if (e instanceof ConcurrentChangeError) return { ok: false, error: e.message }
    await transition(supabase, claim, claim.estado, {}, (e as Error).message.slice(0, 500)).catch(() => undefined)
    return { ok: false, error: (e as Error).message }
  }
}

// ---------------------------------------------------------------------------
// Sellado ante la DIAN (US5, T022, ADR-7)
// ---------------------------------------------------------------------------

export type StampResult =
  | { ok: true; doc: PurchaseDocument; simulated: boolean; stamped: boolean }
  | { ok: false; error: string; doc?: PurchaseDocument }

/**
 * Sella un DS creado: PUT /bills/:id con el payload guardado SIN pagos y
 * stamp.generateStamp = true. Irreversible. Nunca ocurre dentro de la generación.
 * En modo simulación no llama a Alegra: solo registra qué se enviaría.
 */
export async function stampDocument(id: string, expectedMode: DsAlegraMode): Promise<StampResult> {
  await requireDocumentosSoportePermission()
  const mode = dsAlegraMode()
  if (mode !== expectedMode) return { ok: false, error: MODE_MISMATCH }

  const supabase = await createClient()
  const current = await loadDoc(supabase, id)
  if (current.estado !== 'created') return { ok: false, error: 'Solo se pueden sellar documentos con DS creado' }
  if (!current.alegra_ds_id || !current.alegra_payload) {
    return { ok: false, error: 'El documento no tiene el id o el payload del DS guardados' }
  }
  const payload = buildStampPayload(current.alegra_payload as Record<string, unknown>)

  if (mode !== 'live') {
    await logEvent(
      supabase,
      current.id,
      current.estado,
      current.estado,
      `Simulación: se enviaría a sellar el DS ${current.alegra_ds_numero ?? current.alegra_ds_id} (no se envió nada a Alegra)`
    )
    return { ok: true, doc: current, simulated: true, stamped: false }
  }

  // Reclamo: evita dos sellados simultáneos del mismo DS.
  const claim = await claimCreated(supabase, id, ['created'])
  if ('error' in claim) return { ok: false, error: claim.error }

  try {
    const res = await updateBill(claim.alegra_ds_id!, payload)
    const outcome = interpretStampResponse(res, claim.alegra_ds_numero)
    const updated = await transition(
      supabase,
      claim,
      outcome.stamped ? 'stamped' : 'created',
      { estado_dian: outcome.legalStatus },
      outcome.mensaje
    )
    if (!outcome.stamped) await logEvent(supabase, claim.id, 'created', 'created', outcome.mensaje)
    return { ok: true, doc: updated, simulated: false, stamped: outcome.stamped }
  } catch (e) {
    if (e instanceof ConcurrentChangeError) return { ok: false, error: e.message }
    const message = `no se pudo sellar: ${(e as Error).message}`.slice(0, 500)
    const updated = await transition(supabase, claim, 'created', {}, message).catch(() => undefined)
    await logEvent(supabase, claim.id, 'created', 'created', message)
    return { ok: false, error: message, doc: updated }
  }
}
