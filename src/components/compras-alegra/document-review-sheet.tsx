'use client'

import { useEffect, useMemo, useState } from 'react'
import { AlertCircle, Ban, BookmarkPlus, Building2, History, Loader2, RotateCcw, Save, Sparkles } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useToast } from '@/hooks/use-toast'
import { formatCurrency } from '@/lib/currency'
import { EDITABLE, ESTADO_UI, EXCLUDABLE, EXTRACTABLE } from '@/lib/purchase-docs/estados'
import { mergeReceiptData, type ExtractedReceipt, type ReceiptCorrections } from '@/lib/purchase-docs/types'
import {
  excludeDocument,
  getDocumentEvents,
  getDocumentFileUrl,
  restoreDocument,
  saveAliasFromDocument,
  updateDocumentCorrections,
  type PurchaseDocument,
  type PurchaseDocumentEvent,
} from '@/actions/purchase-documents.actions'
import { parseLocaleAmount } from '@/lib/purchase-docs/amounts'
import { EstadoBadge } from './estado-badge'
import { ExcludeDialog } from './exclude-dialog'
import { ProviderDialog } from './provider-dialog'

const METODO_LABEL: Record<string, string> = {
  'credit-card': 'Tarjeta de crédito',
  'debit-card': 'Tarjeta débito',
  transfer: 'Transferencia (tarjeta no registrada)',
}

interface FormState {
  vendor_name: string
  vendor_tax_id: string
  vendor_country: string
  receipt_date: string
  currency: string
  subtotal: string
  tax_total: string
  total: string
  card_shown: boolean
  card_type: 'credit' | 'debit' | 'unknown'
  card_last4: string
  reference: string
  description: string
  trm_manual: string
}

function toForm(data: ExtractedReceipt, corrected: ReceiptCorrections | null): FormState {
  const s = (v: unknown) => (v == null ? '' : String(v))
  return {
    vendor_name: s(data.vendor_name),
    vendor_tax_id: s(data.vendor_tax_id),
    vendor_country: s(data.vendor_country),
    receipt_date: s(data.receipt_date),
    currency: s(data.currency),
    subtotal: s(data.subtotal),
    tax_total: s(data.tax_total),
    total: s(data.total),
    card_shown: !!data.card_shown,
    card_type: data.card_type ?? 'unknown',
    card_last4: s(data.card_last4),
    reference: s(data.reference),
    description: s(data.description),
    trm_manual: s(corrected?.trm_manual),
  }
}


function Field({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string | null
  children: React.ReactNode
}) {
  return (
    <div className="space-y-1">
      <Label className="text-xs text-slate-600">{label}</Label>
      {children}
      {hint && <p className="text-[11px] text-amber-700">IA: {hint}</p>}
    </div>
  )
}

export function DocumentReviewSheet({
  doc,
  onClose,
  onUpdated,
  onReextract,
}: {
  doc: PurchaseDocument | null
  onClose: () => void
  onUpdated: (doc: PurchaseDocument) => void
  onReextract: (doc: PurchaseDocument) => void
}) {
  const { toast } = useToast()
  const [fileUrl, setFileUrl] = useState<string | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const [events, setEvents] = useState<PurchaseDocumentEvent[]>([])
  const [form, setForm] = useState<FormState | null>(null)
  const [saving, setSaving] = useState(false)
  const [excludeOpen, setExcludeOpen] = useState(false)
  const [providerOpen, setProviderOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  const extracted = (doc?.datos_extraidos ?? null) as ExtractedReceipt | null
  const corrected = (doc?.datos_corregidos ?? null) as ReceiptCorrections | null
  const editable =
    !!doc && EDITABLE.includes(doc.estado) && !!extracted && !doc.reclamo_id && !doc.alegra_creacion_intentada_en

  // Archivo e historial al abrir otro documento
  useEffect(() => {
    if (!doc) return
    let cancelled = false
    setFileUrl(null)
    setFileError(null)
    getDocumentFileUrl(doc.id)
      .then((url) => !cancelled && setFileUrl(url))
      .catch((e) => !cancelled && setFileError((e as Error).message))
    getDocumentEvents(doc.id)
      .then((ev) => !cancelled && setEvents(ev))
      .catch(() => !cancelled && setEvents([]))
    return () => {
      cancelled = true
    }
    // Solo al cambiar de documento, no en cada actualización de estado
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc?.id])

  // Formulario: se recalcula cuando cambian los datos del documento
  useEffect(() => {
    if (!doc || !extracted) {
      setForm(null)
      return
    }
    setForm(toForm(mergeReceiptData(extracted, corrected), corrected))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc?.id, doc?.updated_at])

  const hints = useMemo(() => {
    const h: Partial<Record<keyof FormState, string>> = {}
    if (!extracted || !corrected) return h
    for (const key of Object.keys(corrected) as Array<keyof ReceiptCorrections>) {
      if (key === 'trm_manual') continue
      const original = (extracted as unknown as Record<string, unknown>)[key]
      h[key as keyof FormState] = original == null || original === '' ? '(vacío)' : String(original)
    }
    return h
  }, [extracted, corrected])

  if (!doc) return null

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((f) => (f ? { ...f, [key]: value } : f))

  async function refreshEvents(id: string) {
    getDocumentEvents(id).then(setEvents).catch(() => {})
  }

  async function handleSave() {
    if (!form || !doc) return
    const labels = { subtotal: 'Subtotal', tax_total: 'Impuestos', total: 'Total cobrado', trm_manual: 'TRM manual' }
    const parsed = {
      subtotal: parseLocaleAmount(form.subtotal),
      tax_total: parseLocaleAmount(form.tax_total),
      total: parseLocaleAmount(form.total),
      trm_manual: parseLocaleAmount(form.trm_manual),
    }
    for (const [key, res] of Object.entries(parsed) as Array<[keyof typeof labels, (typeof parsed)['total']]>) {
      if (!res.ok) {
        toast({ title: `${labels[key]}: valor inválido`, description: res.error, variant: 'destructive' })
        return
      }
    }
    const value = (r: (typeof parsed)['total']) => (r.ok ? r.value : null)
    const amounts = {
      subtotal: value(parsed.subtotal),
      tax_total: value(parsed.tax_total),
      total: value(parsed.total),
      trm_manual: value(parsed.trm_manual),
    }
    setSaving(true)
    try {
      const res = await updateDocumentCorrections(doc.id, {
        vendor_name: form.vendor_name,
        vendor_tax_id: form.vendor_tax_id || null,
        vendor_country: form.vendor_country,
        receipt_date: form.receipt_date,
        currency: form.currency,
        subtotal: amounts.subtotal,
        tax_total: amounts.tax_total,
        total: amounts.total ?? undefined,
        card_shown: form.card_shown,
        card_type: form.card_type,
        card_last4: form.card_last4,
        reference: form.reference || null,
        description: form.description || null,
        trm_manual: form.currency.toUpperCase() === 'USD' ? amounts.trm_manual : null,
      })
      if (!res.ok) {
        toast({ title: 'No se guardó', description: res.error, variant: 'destructive' })
        return
      }
      onUpdated(res.doc)
      refreshEvents(doc.id)
      toast({
        title: res.doc.estado === 'ready' ? 'Listo para generar' : `Guardado: ${ESTADO_UI[res.doc.estado].label}`,
        description: res.doc.mensaje ?? undefined,
      })
    } catch (e) {
      toast({ title: 'Error', description: (e as Error).message, variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  async function handleExclude(motivo: string) {
    if (!doc) return
    const res = await excludeDocument(doc.id, motivo)
    if (!res.ok) {
      toast({ title: 'No se excluyó', description: res.error, variant: 'destructive' })
      return
    }
    setExcludeOpen(false)
    onUpdated(res.doc)
    refreshEvents(doc.id)
    toast({ title: 'Documento excluido' })
  }

  async function handleRestore() {
    if (!doc) return
    setBusy(true)
    try {
      const res = await restoreDocument(doc.id)
      if (!res.ok) toast({ title: 'No se restauró', description: res.error, variant: 'destructive' })
      else {
        onUpdated(res.doc)
        refreshEvents(doc.id)
        toast({ title: 'Documento restaurado', description: res.doc.mensaje ?? undefined })
      }
    } finally {
      setBusy(false)
    }
  }

  async function handleSaveAlias() {
    if (!doc) return
    setBusy(true)
    try {
      const res = await saveAliasFromDocument(doc.id)
      if (!res.ok) toast({ title: 'No se guardó el alias', description: res.error, variant: 'destructive' })
      else toast({ title: 'Regla actualizada', description: res.mensaje })
    } finally {
      setBusy(false)
    }
  }

  const isImage = (doc.archivo_tipo ?? '').startsWith('image/')
  const isUsd = (form?.currency ?? '').toUpperCase() === 'USD'
  const messageTone =
    doc.estado === 'ready' ? 'default' : ['error', 'needs_review', 'needs_provider'].includes(doc.estado) ? 'destructive' : 'default'

  return (
    <Sheet open={!!doc} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-6xl">
        <SheetHeader className="border-b px-5 py-3">
          <SheetTitle className="flex items-center gap-2 pr-8 text-base">
            <span className="truncate">{doc.archivo_nombre}</span>
            <EstadoBadge estado={doc.estado} />
          </SheetTitle>
        </SheetHeader>

        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-2">
          {/* Archivo original */}
          <div className="min-h-[300px] border-b bg-slate-100 lg:border-b-0 lg:border-r">
            {fileError ? (
              <div className="p-6 text-sm text-red-600">{fileError}</div>
            ) : !fileUrl ? (
              <div className="flex h-full items-center justify-center">
                <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
              </div>
            ) : isImage ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={fileUrl} alt={doc.archivo_nombre} className="h-full w-full object-contain" />
            ) : (
              <iframe src={fileUrl} title={doc.archivo_nombre} className="h-full min-h-[300px] w-full" />
            )}
          </div>

          {/* Datos */}
          <div className="min-h-0 space-y-5 overflow-y-auto p-5">
            {doc.mensaje && (
              <Alert variant={messageTone as 'default' | 'destructive'}>
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>{doc.mensaje}</AlertDescription>
              </Alert>
            )}

            {doc.estado === 'excluded' && doc.motivo_exclusion && (
              <p className="text-sm text-slate-600">
                <strong>Motivo de exclusión:</strong> {doc.motivo_exclusion}
              </p>
            )}

            {/* Resultado de la resolución */}
            {doc.alegra_proveedor_id && (
              <div className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-lg border bg-slate-50 p-3 text-sm">
                <div>
                  <p className="text-xs text-slate-500">Proveedor en Alegra</p>
                  <p className="font-medium">{doc.alegra_proveedor_nombre}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Pago</p>
                  <p className="font-medium">
                    {doc.metodo_pago ? METODO_LABEL[doc.metodo_pago] : '—'}
                    {doc.alegra_cuenta_pago_id && (
                      <span className="text-xs text-slate-400"> · cuenta #{doc.alegra_cuenta_pago_id}</span>
                    )}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">TRM</p>
                  <p className="font-medium">
                    {doc.trm != null ? Number(doc.trm).toLocaleString('es-CO') : '—'}
                    {doc.trm_fuente === 'superfinanciera' && doc.trm_vigencia_desde && (
                      <span className="text-xs text-slate-400">
                        {' '}
                        · oficial {doc.trm_vigencia_desde}
                        {doc.trm_vigencia_hasta !== doc.trm_vigencia_desde ? ` a ${doc.trm_vigencia_hasta}` : ''}
                      </span>
                    )}
                    {doc.trm_fuente === 'manual' && <span className="text-xs text-amber-700"> · manual</span>}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Total DS</p>
                  <p className="font-semibold">
                    {doc.total_cop != null ? formatCurrency(Number(doc.total_cop), 'COP') : '—'}
                  </p>
                </div>
              </div>
            )}

            {/* Formulario */}
            {form ? (
              <fieldset disabled={!editable || saving} className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="col-span-2">
                    <Field label="Proveedor (como aparece en el recibo)" hint={hints.vendor_name}>
                      <Input value={form.vendor_name} onChange={(e) => set('vendor_name', e.target.value)} />
                    </Field>
                  </div>
                  <Field label="Identificación fiscal" hint={hints.vendor_tax_id}>
                    <Input value={form.vendor_tax_id} onChange={(e) => set('vendor_tax_id', e.target.value)} />
                  </Field>
                  <Field label="País (código de 2 letras)" hint={hints.vendor_country}>
                    <Input
                      value={form.vendor_country}
                      maxLength={2}
                      onChange={(e) => set('vendor_country', e.target.value.toUpperCase())}
                    />
                  </Field>
                  <Field label="Fecha" hint={hints.receipt_date}>
                    <Input type="date" value={form.receipt_date} onChange={(e) => set('receipt_date', e.target.value)} />
                  </Field>
                  <Field label="Moneda" hint={hints.currency}>
                    <Input
                      value={form.currency}
                      maxLength={3}
                      onChange={(e) => set('currency', e.target.value.toUpperCase())}
                    />
                  </Field>
                  <Field label="Subtotal" hint={hints.subtotal}>
                    <Input inputMode="decimal" value={form.subtotal} onChange={(e) => set('subtotal', e.target.value)} />
                  </Field>
                  <Field label="Impuestos" hint={hints.tax_total}>
                    <Input inputMode="decimal" value={form.tax_total} onChange={(e) => set('tax_total', e.target.value)} />
                  </Field>
                  <Field label="Total cobrado" hint={hints.total}>
                    <Input inputMode="decimal" value={form.total} onChange={(e) => set('total', e.target.value)} />
                  </Field>
                  {isUsd && (
                    <Field label="TRM manual (opcional)">
                      <Input
                        inputMode="decimal"
                        value={form.trm_manual}
                        placeholder="Vacío = oficial · ej. 4123,45"
                        onChange={(e) => set('trm_manual', e.target.value)}
                      />
                    </Field>
                  )}
                </div>

                <div className="grid grid-cols-3 items-end gap-3 rounded-lg border p-3">
                  <div className="flex items-center gap-2 pb-2">
                    <Switch
                      id="card_shown"
                      checked={form.card_shown}
                      onCheckedChange={(v) => set('card_shown', v)}
                    />
                    <Label htmlFor="card_shown" className="text-xs">
                      Muestra tarjeta
                    </Label>
                  </div>
                  <Field label="Últimos 4" hint={hints.card_last4}>
                    <Input
                      inputMode="numeric"
                      maxLength={4}
                      value={form.card_last4}
                      disabled={!form.card_shown}
                      onChange={(e) => set('card_last4', e.target.value.replace(/\D/g, ''))}
                    />
                  </Field>
                  <Field label="Tipo" hint={hints.card_type}>
                    <Select
                      value={form.card_type}
                      onValueChange={(v) => set('card_type', v as FormState['card_type'])}
                      disabled={!editable || !form.card_shown}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="unknown">No indica</SelectItem>
                        <SelectItem value="credit">Crédito</SelectItem>
                        <SelectItem value="debit">Débito</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                </div>

                <Field label="Referencia" hint={hints.reference}>
                  <Input value={form.reference} onChange={(e) => set('reference', e.target.value)} />
                </Field>
                <Field label="Descripción (va a las observaciones del DS)" hint={hints.description}>
                  <Textarea rows={2} value={form.description} onChange={(e) => set('description', e.target.value)} />
                </Field>
              </fieldset>
            ) : (
              <p className="text-sm text-slate-500">
                {doc.estado === 'uploaded' || doc.estado === 'extracting'
                  ? 'El documento aún no se ha extraído.'
                  : 'No hay datos extraídos para mostrar.'}
              </p>
            )}

            {/* Acciones */}
            <div className="flex flex-wrap gap-2 border-t pt-4">
              {editable && (
                <Button onClick={handleSave} disabled={saving}>
                  {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                  Guardar y resolver
                </Button>
              )}
              {doc.estado === 'needs_provider' && (
                <Button variant="outline" onClick={() => setProviderOpen(true)}>
                  <Building2 className="mr-2 h-4 w-4" /> Crear proveedor en Alegra
                </Button>
              )}
              {doc.alegra_proveedor_id && extracted?.vendor_name && (
                <Button variant="outline" onClick={handleSaveAlias} disabled={busy}>
                  <BookmarkPlus className="mr-2 h-4 w-4" /> Guardar nombre como alias
                </Button>
              )}
              {EXTRACTABLE.includes(doc.estado) && !doc.alegra_creacion_intentada_en && (
                <Button variant="outline" onClick={() => onReextract(doc)}>
                  <Sparkles className="mr-2 h-4 w-4" /> Extraer de nuevo
                </Button>
              )}
              {EXCLUDABLE.includes(doc.estado) && (
                <Button variant="ghost" className="text-red-600" onClick={() => setExcludeOpen(true)}>
                  <Ban className="mr-2 h-4 w-4" /> Excluir
                </Button>
              )}
              {doc.estado === 'excluded' && (
                <Button variant="outline" onClick={handleRestore} disabled={busy}>
                  <RotateCcw className="mr-2 h-4 w-4" /> Restaurar
                </Button>
              )}
            </div>

            {/* Historial */}
            {events.length > 0 && (
              <div className="border-t pt-4">
                <p className="mb-2 flex items-center gap-1 text-xs font-semibold uppercase text-slate-500">
                  <History className="h-3.5 w-3.5" /> Historial
                </p>
                <ul className="space-y-1.5 text-xs text-slate-600">
                  {events.map((ev) => (
                    <li key={ev.id} className="flex gap-2">
                      <span className="shrink-0 text-slate-400">
                        {new Date(ev.created_at).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' })}
                      </span>
                      <span>
                        {ev.de && ev.a && ev.de !== ev.a ? (
                          <>
                            {ESTADO_UI[ev.de].label} → {ESTADO_UI[ev.a].label}
                          </>
                        ) : ev.a ? (
                          ESTADO_UI[ev.a].label
                        ) : null}
                        {ev.mensaje && <span className="text-slate-500"> · {ev.mensaje}</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>

        <ExcludeDialog open={excludeOpen} onClose={() => setExcludeOpen(false)} onConfirm={handleExclude} />
        <ProviderDialog
          open={providerOpen}
          documentId={doc.id}
          defaults={{
            name: extracted?.vendor_name ?? '',
            identificationNumber: extracted?.vendor_tax_id ?? '',
            country: extracted?.vendor_country ?? '',
          }}
          onClose={() => setProviderOpen(false)}
          onCreated={(updated) => {
            setProviderOpen(false)
            onUpdated(updated)
            refreshEvents(updated.id)
          }}
        />
      </SheetContent>
    </Sheet>
  )
}
