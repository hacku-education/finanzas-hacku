'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useDropzone, type FileRejection } from 'react-dropzone'
import {
  ArrowLeft,
  Eye,
  FileSearch,
  FileUp,
  Loader2,
  MoreHorizontal,
  Play,
  RefreshCw,
  Rocket,
  ShieldCheck,
  Sparkles,
  Stamp,
  Wrench,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Progress } from '@/components/ui/progress'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useToast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import { formatCurrency } from '@/lib/currency'
import { createClient } from '@/lib/supabase/client'
import { EXTRACTABLE, ESTADO_ORDER, RESOLVABLE } from '@/lib/purchase-docs/estados'
import { runWithConcurrency } from '@/lib/purchase-docs/queue'
import type { ExtractedReceipt, PurchaseDocEstado } from '@/lib/purchase-docs/types'
import type { DsAlegraMode } from '@/lib/purchase-docs/mode'
import { MAX_FILE_BYTES } from '@/lib/purchase-docs/validate'
import {
  extractDocument,
  getBatchDocuments,
  registerUploadedFile,
  resolveDocumentAgain,
  type PurchaseBatch,
  type PurchaseDocument,
} from '@/actions/purchase-documents.actions'
import { periodoLabel } from './batches-panel'
import { EstadoBadge } from './estado-badge'
import { DocumentReviewSheet } from './document-review-sheet'
import { GenerateConfirmDialog } from './generate-confirm-dialog'
import { ModeBadge } from './mode-badge'
import { PayloadPreviewDialog } from './payload-preview-dialog'
import { StampConfirmDialog } from './stamp-confirm-dialog'
import {
  completeCreatedDocument,
  generateDocument,
  getDsAlegraMode,
  stampDocument,
} from '@/actions/purchase-generation.actions'

const BUCKET = 'purchase-documents'
const UPLOAD_CONCURRENCY = 4
const EXTRACT_CONCURRENCY = 3
const GENERATE_CONCURRENCY = 2
/** Mismos plazos que el servidor para considerar abandonado un proceso. */
const STALE_EXTRACTING_MS = 5 * 60 * 1000
const STALE_PROCESSING_MS = 10 * 60 * 1000

function isStaleRow(doc: PurchaseDocument): boolean {
  const limit = doc.estado === 'extracting' ? STALE_EXTRACTING_MS : doc.estado === 'processing' ? STALE_PROCESSING_MS : 0
  if (!limit) return false
  const since = Date.parse(doc.procesando_desde ?? doc.updated_at)
  return Number.isFinite(since) && Date.now() - since > limit
}

/** DS creado o sellado al que le falta algo (números, adjunto o gasto). */
function hasPendingCompletion(doc: PurchaseDocument): boolean {
  return (
    (doc.estado === 'created' || doc.estado === 'stamped') &&
    (!doc.alegra_ds_numero || !doc.alegra_ce_numero || doc.adjunto_ok !== true || !doc.factura_gasto_id)
  )
}

/** Tipos aceptados en la carga (HEIC no: OpenAI no lo lee). */
const ACCEPT = {
  'application/pdf': ['.pdf'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
}

async function sha256Hex(file: File): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

function extension(name: string): string {
  const m = /\.[a-z0-9]+$/i.exec(name)
  return m ? m[0].toLowerCase() : ''
}

interface QueueProgress {
  label: string
  done: number
  total: number
}

export function BatchDetailClient({ batch }: { batch: PurchaseBatch }) {
  const { toast } = useToast()
  const supabase = useMemo(() => createClient(), [])
  const [docs, setDocs] = useState<PurchaseDocument[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<PurchaseDocEstado | 'all'>('all')
  const [progress, setProgress] = useState<QueueProgress | null>(null)
  const [reviewId, setReviewId] = useState<string | null>(null)
  const [previewId, setPreviewId] = useState<string | null>(null)
  // null = aún no se conoce el modo del servidor: generar y sellar quedan bloqueados.
  const [mode, setMode] = useState<DsAlegraMode | null>(null)
  const [modeError, setModeError] = useState<string | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [confirmIds, setConfirmIds] = useState<string[] | null>(null)
  const [generating, setGenerating] = useState(false)
  const [stampIds, setStampIds] = useState<string[] | null>(null)
  const busy = useRef(false)

  const load = useCallback(async () => {
    try {
      setDocs(await getBatchDocuments(batch.id))
    } catch (e) {
      toast({ title: 'Error', description: (e as Error).message, variant: 'destructive' })
    } finally {
      setLoading(false)
    }
  }, [batch.id, toast])

  useEffect(() => {
    load()
  }, [load])

  const loadMode = useCallback(() => {
    setModeError(null)
    getDsAlegraMode()
      .then(setMode)
      .catch((e) => {
        setMode(null)
        setModeError((e as Error).message)
      })
  }, [])

  useEffect(() => {
    loadMode()
  }, [loadMode])

  const upsertDoc = useCallback((doc: PurchaseDocument) => {
    setDocs((prev) => {
      const i = prev.findIndex((d) => d.id === doc.id)
      if (i === -1) return [...prev, doc]
      const copy = [...prev]
      copy[i] = doc
      return copy
    })
  }, [])

  const markLocal = useCallback((id: string, estado: PurchaseDocEstado) => {
    setDocs((prev) => prev.map((d) => (d.id === id ? { ...d, estado, mensaje: null } : d)))
  }, [])

  /** Extrae con IA y resuelve, con concurrencia limitada. */
  const extractMany = useCallback(
    async (ids: string[]) => {
      if (!ids.length) return
      let done = 0
      setProgress({ label: 'Extrayendo con IA', done, total: ids.length })
      await runWithConcurrency(
        ids,
        EXTRACT_CONCURRENCY,
        async (id) => {
          markLocal(id, 'extracting')
          const updated = await extractDocument(id)
          if (updated) upsertDoc(updated)
          done++
          setProgress({ label: 'Extrayendo con IA', done, total: ids.length })
        },
        (_id, e) => {
          done++
          setProgress({ label: 'Extrayendo con IA', done, total: ids.length })
          toast({ title: 'Error al extraer', description: (e as Error).message, variant: 'destructive' })
        }
      )
      await load()
    },
    [load, markLocal, toast, upsertDoc]
  )

  const onDrop = useCallback(
    async (accepted: File[], rejected: FileRejection[]) => {
      if (rejected.length) {
        toast({
          title: `${rejected.length} archivo(s) rechazado(s)`,
          description: rejected
            .slice(0, 5)
            .map((r) => `${r.file.name}: ${r.file.size > MAX_FILE_BYTES ? 'más de 10 MB' : 'tipo no soportado (PDF, JPG, PNG, WEBP)'}`)
            .join(' · '),
          variant: 'destructive',
        })
      }
      if (!accepted.length || busy.current) return
      busy.current = true

      const toExtract: string[] = []
      let done = 0
      let duplicates = 0
      setProgress({ label: 'Subiendo archivos', done, total: accepted.length })
      try {
        await runWithConcurrency(
          accepted,
          UPLOAD_CONCURRENCY,
          async (file) => {
            const sha = await sha256Hex(file)
            const ruta = `${batch.id}/${crypto.randomUUID()}${extension(file.name)}`
            const { error } = await supabase.storage
              .from(BUCKET)
              .upload(ruta, file, { contentType: file.type, upsert: false })
            if (error) throw new Error(`${file.name}: ${error.message}`)
            const doc = await registerUploadedFile({
              loteId: batch.id,
              ruta,
              nombre: file.name,
              tipo: file.type,
              tamano: file.size,
              sha256: sha,
            })
            upsertDoc(doc)
            if (doc.estado === 'uploaded') toExtract.push(doc.id)
            if (doc.estado === 'duplicate') duplicates++
            done++
            setProgress({ label: 'Subiendo archivos', done, total: accepted.length })
          },
          (file, e) => {
            done++
            setProgress({ label: 'Subiendo archivos', done, total: accepted.length })
            toast({ title: `No se subió ${file.name}`, description: (e as Error).message, variant: 'destructive' })
          }
        )
        if (duplicates) toast({ title: `${duplicates} duplicado(s)`, description: 'Ya estaban cargados; no se procesarán.' })
        await extractMany(toExtract)
      } finally {
        busy.current = false
        setProgress(null)
      }
    },
    [batch.id, extractMany, supabase, toast, upsertDoc]
  )

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: ACCEPT,
    maxSize: MAX_FILE_BYTES,
    multiple: true,
    disabled: !!progress,
  })

  async function runPending() {
    if (busy.current) return
    busy.current = true
    try {
      await extractMany(
        docs
          .filter((d) => d.estado === 'uploaded' || (d.estado === 'error' && !d.alegra_creacion_intentada_en) || (d.estado === 'extracting' && isStaleRow(d)))
          .map((d) => d.id)
      )
    } finally {
      busy.current = false
      setProgress(null)
    }
  }

  async function reextract(doc: PurchaseDocument) {
    if (busy.current) return
    busy.current = true
    try {
      await extractMany([doc.id])
    } finally {
      busy.current = false
      setProgress(null)
    }
  }

  async function resolveAgain(doc: PurchaseDocument) {
    try {
      const updated = await resolveDocumentAgain(doc.id)
      if (updated) upsertDoc(updated)
      else toast({ title: 'No se puede re-resolver', description: 'El estado del documento no lo permite.' })
    } catch (e) {
      toast({ title: 'Error', description: (e as Error).message, variant: 'destructive' })
    }
  }

  /** Genera (o simula) los DS con concurrencia limitada. */
  async function generateMany(ids: string[]) {
    if (!ids.length || busy.current || !mode) return
    busy.current = true
    setGenerating(true)
    let done = 0
    const result = { created: 0, simulated: 0, failed: 0 }
    const label = mode === 'live' ? 'Creando en Alegra' : 'Simulando generación'
    setProgress({ label, done, total: ids.length })
    try {
      await runWithConcurrency(
        ids,
        GENERATE_CONCURRENCY,
        async (id) => {
          markLocal(id, 'processing')
          const res = await generateDocument(id, mode)
          if (res.doc) upsertDoc(res.doc)
          if (res.ok) {
            if (res.simulated) result.simulated++
            else result.created++
          } else {
            result.failed++
          }
          done++
          setProgress({ label, done, total: ids.length })
        },
        () => {
          result.failed++
          done++
          setProgress({ label, done, total: ids.length })
        }
      )
      await load()
      setSelected(new Set())
      const parts = [
        result.created && `${result.created} creado(s) en Alegra`,
        result.simulated && `${result.simulated} simulado(s) OK`,
        result.failed && `${result.failed} con problemas (revisa el detalle)`,
      ].filter(Boolean)
      toast({
        title: mode === 'live' ? 'Generación terminada' : 'Simulación terminada',
        description: parts.join(' · '),
        variant: result.failed ? 'destructive' : 'default',
      })
    } finally {
      busy.current = false
      setGenerating(false)
      setProgress(null)
      setConfirmIds(null)
    }
  }

  /** Sella (o simula el sellado de) los DS creados. */
  async function stampMany(ids: string[]) {
    if (!ids.length || busy.current || !mode) return
    busy.current = true
    setGenerating(true)
    let done = 0
    const result = { stamped: 0, simulated: 0, rejected: 0, failed: 0 }
    const label = mode === 'live' ? 'Sellando ante la DIAN' : 'Simulando sellado'
    setProgress({ label, done, total: ids.length })
    try {
      await runWithConcurrency(
        ids,
        GENERATE_CONCURRENCY,
        async (id) => {
          const res = await stampDocument(id, mode)
          if (res.doc) upsertDoc(res.doc)
          if (!res.ok) result.failed++
          else if (res.simulated) result.simulated++
          else if (res.stamped) result.stamped++
          else result.rejected++
          done++
          setProgress({ label, done, total: ids.length })
        },
        () => {
          result.failed++
          done++
          setProgress({ label, done, total: ids.length })
        }
      )
      await load()
      setSelected(new Set())
      const parts = [
        result.stamped && `${result.stamped} sellado(s)`,
        result.simulated && `${result.simulated} simulado(s)`,
        result.rejected && `${result.rejected} no aceptado(s) por la DIAN`,
        result.failed && `${result.failed} con error`,
      ].filter(Boolean)
      toast({
        title: mode === 'live' ? 'Sellado terminado' : 'Simulación de sellado terminada',
        description: parts.join(' · '),
        variant: result.failed || result.rejected ? 'destructive' : 'default',
      })
    } finally {
      busy.current = false
      setGenerating(false)
      setProgress(null)
      setStampIds(null)
    }
  }

  async function completeCreated(doc: PurchaseDocument) {
    if (!mode) return
    const res = await completeCreatedDocument(doc.id, mode)
    if (res.doc) upsertDoc(res.doc)
    if (!res.ok) toast({ title: 'No se completó', description: res.error, variant: 'destructive' })
    else toast({ title: 'DS actualizado', description: res.doc.mensaje ?? undefined })
  }

  function toggle(id: string, on: boolean) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  }

  const counts = useMemo(() => {
    const c: Partial<Record<PurchaseDocEstado, number>> = {}
    for (const d of docs) c[d.estado] = (c[d.estado] ?? 0) + 1
    return c
  }, [docs])

  const visible = filter === 'all' ? docs : docs.filter((d) => d.estado === filter)
  const pendingCount = docs.filter(
    (d) =>
      d.estado === 'uploaded' ||
      (d.estado === 'error' && !d.alegra_creacion_intentada_en) ||
      (d.estado === 'extracting' && isStaleRow(d))
  ).length
  const readyDocs = docs.filter((d) => d.estado === 'ready')
  const totalCopReady = readyDocs.reduce((a, d) => a + Number(d.total_cop ?? 0), 0)
  const selectedReady = readyDocs.filter((d) => selected.has(d.id))
  const createdDocs = docs.filter((d) => d.estado === 'created')
  const selectedCreated = createdDocs.filter((d) => selected.has(d.id))
  const visibleSelectable = visible.filter((d) => d.estado === 'ready' || d.estado === 'created')
  const allVisibleSelected = visibleSelectable.length > 0 && visibleSelectable.every((d) => selected.has(d.id))
  const confirmTotal = (confirmIds ?? []).reduce(
    (a, id) => a + Number(docs.find((d) => d.id === id)?.total_cop ?? 0),
    0
  )

  return (
    <div className="space-y-5">
      <div>
        <Link href="/compras-alegra" className="inline-flex items-center text-sm text-slate-500 hover:text-slate-800">
          <ArrowLeft className="mr-1 h-4 w-4" /> Lotes
        </Link>
        <div className="mt-1 flex items-end justify-between">
          <div>
            <h1 className="text-2xl font-bold capitalize text-slate-900">{periodoLabel(batch.periodo)}</h1>
            <p className="text-sm text-slate-500">
              {batch.nombre || batch.sociedad} · {docs.length} documentos
              {totalCopReady > 0 && <> · listos por {formatCurrency(totalCopReady, 'COP')}</>}
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => load()} disabled={!!progress}>
              <RefreshCw className="mr-1 h-4 w-4" /> Actualizar
            </Button>
            {pendingCount > 0 && (
              <Button size="sm" onClick={runPending} disabled={!!progress}>
                <Play className="mr-1 h-4 w-4" /> Procesar pendientes ({pendingCount})
              </Button>
            )}
          </div>
        </div>
      </div>

      {mode ? (
        <div
          className={cn(
            'flex items-center gap-2 rounded-lg border px-4 py-2 text-sm',
            mode === 'live' ? 'border-red-200 bg-red-50 text-red-800' : 'border-sky-200 bg-sky-50 text-sky-900'
          )}
        >
          <ShieldCheck className="h-4 w-4 shrink-0" />
          <ModeBadge mode={mode} />
          {mode === 'live'
            ? 'Generar crea documentos reales en Alegra (DS + Comprobante de Egreso).'
            : 'Generar solo simula: valida y arma el DS, pero no envía nada a Alegra.'}
        </div>
      ) : (
        <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">
          <ShieldCheck className="h-4 w-4 shrink-0" />
          {modeError ? (
            <>
              No se pudo verificar el modo de Alegra; generar y sellar están deshabilitados.
              <Button size="sm" variant="outline" className="ml-auto h-7" onClick={loadMode}>
                Reintentar
              </Button>
            </>
          ) : (
            <>
              <Loader2 className="h-4 w-4 animate-spin" /> Verificando el modo de Alegra…
            </>
          )}
        </div>
      )}

      <div
        {...getRootProps()}
        className={cn(
          'cursor-pointer rounded-lg border-2 border-dashed bg-white p-8 text-center transition-colors',
          isDragActive ? 'border-blue-400 bg-blue-50' : 'border-slate-300 hover:border-slate-400',
          progress && 'cursor-not-allowed opacity-60'
        )}
      >
        <input {...getInputProps()} />
        <FileUp className="mx-auto mb-2 h-8 w-8 text-slate-400" />
        <p className="font-medium text-slate-700">
          {isDragActive ? 'Suelta los recibos aquí' : 'Arrastra los recibos del mes o haz clic para elegirlos'}
        </p>
        <p className="mt-1 text-xs text-slate-500">PDF, JPG, PNG o WEBP · máximo 10 MB por archivo</p>
      </div>

      {progress && (
        <div className="rounded-lg border bg-white p-4">
          <div className="mb-2 flex items-center justify-between text-sm">
            <span className="flex items-center gap-2 font-medium text-slate-700">
              <Loader2 className="h-4 w-4 animate-spin" /> {progress.label}
            </span>
            <span className="text-slate-500">
              {progress.done} de {progress.total}
            </span>
          </div>
          <Progress value={(progress.done / Math.max(progress.total, 1)) * 100} />
        </div>
      )}

      {docs.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={cn(
              'rounded-full border px-3 py-1 text-xs font-medium',
              filter === 'all' ? 'border-slate-800 bg-slate-800 text-white' : 'bg-white text-slate-600'
            )}
          >
            Todos {docs.length}
          </button>
          {ESTADO_ORDER.filter((e) => counts[e]).map((e) => (
            <button
              key={e}
              type="button"
              onClick={() => setFilter(e)}
              className={cn('rounded-full', filter === e && 'ring-2 ring-slate-800 ring-offset-1')}
            >
              <EstadoBadge estado={e} count={counts[e]} />
            </button>
          ))}
        </div>
      )}

      {readyDocs.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-white px-4 py-2">
          <span className="text-sm text-slate-600">
            {readyDocs.length} listo(s) por {formatCurrency(totalCopReady, 'COP')}
          </span>
          <div className="ml-auto flex gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={!selectedReady.length || !!progress || !mode}
              onClick={() => setConfirmIds(selectedReady.map((d) => d.id))}
            >
              <Rocket className="mr-1 h-4 w-4" /> Generar seleccionados ({selectedReady.length})
            </Button>
            <Button size="sm" disabled={!!progress || !mode} onClick={() => setConfirmIds(readyDocs.map((d) => d.id))}>
              <Rocket className="mr-1 h-4 w-4" /> Generar todos los listos ({readyDocs.length})
            </Button>
          </div>
        </div>
      )}

      {createdDocs.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-white px-4 py-2">
          <span className="text-sm text-slate-600">{createdDocs.length} DS creado(s) pendientes de sello</span>
          <div className="ml-auto flex gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={!selectedCreated.length || !!progress || !mode}
              onClick={() => setStampIds(selectedCreated.map((d) => d.id))}
            >
              <Stamp className="mr-1 h-4 w-4" /> Sellar seleccionados ({selectedCreated.length})
            </Button>
            <Button size="sm" variant="outline" disabled={!!progress || !mode} onClick={() => setStampIds(createdDocs.map((d) => d.id))}>
              <Stamp className="mr-1 h-4 w-4" /> Sellar todos los creados ({createdDocs.length})
            </Button>
          </div>
        </div>
      )}

      <div className="rounded-lg border bg-white">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <Checkbox
                  checked={allVisibleSelected}
                  disabled={!visibleSelectable.length}
                  onCheckedChange={(v) =>
                    setSelected((prev) => {
                      const next = new Set(prev)
                      for (const d of visibleSelectable) {
                        if (v) next.add(d.id)
                        else next.delete(d.id)
                      }
                      return next
                    })
                  }
                  aria-label="Seleccionar listos y creados"
                />
              </TableHead>
              <TableHead>Archivo</TableHead>
              <TableHead>Estado</TableHead>
              <TableHead>Proveedor</TableHead>
              <TableHead>Fecha</TableHead>
              <TableHead className="text-right">Valor</TableHead>
              <TableHead className="text-right">Total COP</TableHead>
              <TableHead>Tarjeta</TableHead>
              <TableHead>Detalle</TableHead>
              <TableHead className="w-10" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={10} className="py-10 text-center">
                  <Loader2 className="mx-auto h-5 w-5 animate-spin text-slate-500" />
                </TableCell>
              </TableRow>
            ) : visible.length === 0 ? (
              <TableRow>
                <TableCell colSpan={10} className="py-10 text-center text-slate-500">
                  {docs.length === 0 ? 'Aún no hay recibos en este lote.' : 'No hay documentos con este estado.'}
                </TableCell>
              </TableRow>
            ) : (
              visible.map((doc) => {
                const extracted = doc.datos_extraidos as ExtractedReceipt | null
                const stale = isStaleRow(doc)
                const busyRow = (doc.estado === 'extracting' || doc.estado === 'processing') && !stale
                return (
                  <TableRow key={doc.id}>
                    <TableCell>
                      {(doc.estado === 'ready' || doc.estado === 'created') && (
                        <Checkbox
                          checked={selected.has(doc.id)}
                          onCheckedChange={(v) => toggle(doc.id, !!v)}
                          aria-label={`Seleccionar ${doc.archivo_nombre}`}
                        />
                      )}
                    </TableCell>
                    <TableCell className="max-w-[200px] truncate font-medium" title={doc.archivo_nombre}>
                      <button
                        type="button"
                        className="truncate text-left text-blue-700 hover:underline"
                        onClick={() => setReviewId(doc.id)}
                      >
                        {doc.archivo_nombre}
                      </button>
                    </TableCell>
                    <TableCell>
                      <span className="inline-flex items-center gap-1">
                        {busyRow && <Loader2 className="h-3 w-3 animate-spin text-blue-600" />}
                        <EstadoBadge estado={doc.estado} />
                      </span>
                    </TableCell>
                    <TableCell className="max-w-[200px] truncate">
                      {doc.alegra_proveedor_nombre ?? (
                        <span className="text-slate-400">{extracted?.vendor_name ?? '—'}</span>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{doc.fecha ?? '—'}</TableCell>
                    <TableCell className="whitespace-nowrap text-right">
                      {doc.total != null && doc.moneda ? formatCurrency(Number(doc.total), doc.moneda, 2) : '—'}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right">
                      {doc.total_cop != null ? formatCurrency(Number(doc.total_cop), 'COP') : '—'}
                      {doc.trm != null && doc.moneda !== 'COP' && (
                        <div className="text-xs text-slate-400">
                          TRM {Number(doc.trm).toLocaleString('es-CO')}
                          {doc.trm_fuente === 'manual' ? ' (manual)' : ''}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="font-mono text-sm">
                      {doc.tarjeta_ultimos4 ? `****${doc.tarjeta_ultimos4}` : '—'}
                    </TableCell>
                    <TableCell className="max-w-[320px] text-sm text-slate-600">
                      <span className="line-clamp-2" title={doc.mensaje ?? undefined}>
                        {doc.mensaje}
                      </span>
                    </TableCell>
                    <TableCell>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="h-8 w-8" disabled={busyRow || !!progress}>
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => setReviewId(doc.id)}>
                            <Eye className="mr-2 h-4 w-4" /> Revisar
                          </DropdownMenuItem>
                          <DropdownMenuItem disabled={doc.estado !== 'ready'} onClick={() => setPreviewId(doc.id)}>
                            <FileSearch className="mr-2 h-4 w-4" /> Vista previa del DS
                          </DropdownMenuItem>
                          {stale && (
                            <DropdownMenuItem
                              disabled={!mode && doc.estado === 'processing'}
                              onClick={() => (doc.estado === 'extracting' ? reextract(doc) : setConfirmIds([doc.id]))}
                            >
                              <Play className="mr-2 h-4 w-4" /> Retomar proceso abandonado
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem
                            disabled={!mode || !(doc.estado === 'ready' || (doc.estado === 'error' && !!doc.datos_extraidos))}
                            onClick={() => setConfirmIds([doc.id])}
                          >
                            <Rocket className="mr-2 h-4 w-4" />{' '}
                            {doc.estado === 'error'
                              ? doc.alegra_creacion_intentada_en
                                ? 'Reintentar (verificando en Alegra)'
                                : 'Reintentar generación'
                              : 'Generar'}
                          </DropdownMenuItem>
                          {doc.estado === 'created' && (
                            <DropdownMenuItem disabled={!mode} onClick={() => setStampIds([doc.id])}>
                              <Stamp className="mr-2 h-4 w-4" /> Sellar ante la DIAN
                            </DropdownMenuItem>
                          )}
                          {hasPendingCompletion(doc) && (
                            <DropdownMenuItem disabled={!mode} onClick={() => completeCreated(doc)}>
                              <Wrench className="mr-2 h-4 w-4" /> Completar pendientes (números, adjunto, gasto)
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem
                            disabled={!RESOLVABLE.includes(doc.estado) || !doc.datos_extraidos}
                            onClick={() => resolveAgain(doc)}
                          >
                            <RefreshCw className="mr-2 h-4 w-4" /> Volver a resolver
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            disabled={!EXTRACTABLE.includes(doc.estado) || !!doc.alegra_creacion_intentada_en}
                            onClick={() => reextract(doc)}
                          >
                            <Sparkles className="mr-2 h-4 w-4" /> Extraer de nuevo con IA
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                )
              })
            )}
          </TableBody>
        </Table>
      </div>
      <PayloadPreviewDialog doc={docs.find((d) => d.id === previewId) ?? null} onClose={() => setPreviewId(null)} />
      <GenerateConfirmDialog
        open={!!confirmIds && !!mode}
        count={confirmIds?.length ?? 0}
        totalCop={confirmTotal}
        mode={mode ?? 'simulation'}
        running={generating}
        onClose={() => setConfirmIds(null)}
        onConfirm={() => confirmIds && generateMany(confirmIds)}
      />
      <StampConfirmDialog
        open={!!stampIds && !!mode}
        count={stampIds?.length ?? 0}
        mode={mode ?? 'simulation'}
        running={generating}
        onClose={() => setStampIds(null)}
        onConfirm={() => stampIds && stampMany(stampIds)}
      />
      <DocumentReviewSheet
        doc={docs.find((d) => d.id === reviewId) ?? null}
        onClose={() => setReviewId(null)}
        onUpdated={upsertDoc}
        onReextract={reextract}
      />
    </div>
  )
}
