'use client'

import { useEffect, useState } from 'react'
import { AlertCircle, Loader2 } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { formatCurrency } from '@/lib/currency'
import { previewDocument, type PreviewResult } from '@/actions/purchase-generation.actions'
import type { PurchaseDocument } from '@/actions/purchase-documents.actions'
import { ModeBadge } from './mode-badge'

interface PayloadLine {
  id: string
  price: number
  quantity: number
  tax: Array<{ id: string }>
}

export function PayloadPreviewDialog({ doc, onClose }: { doc: PurchaseDocument | null; onClose: () => void }) {
  const [preview, setPreview] = useState<PreviewResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!doc) return
    let cancelled = false
    setPreview(null)
    setError(null)
    previewDocument(doc.id)
      .then((res) => {
        if (cancelled) return
        if (res.ok) setPreview(res.preview)
        else setError(res.error)
      })
      .catch((e) => !cancelled && setError((e as Error).message))
    return () => {
      cancelled = true
    }
  }, [doc])

  const p = preview?.payload as
    | {
        date: string
        purchases: Record<string, PayloadLine[]>
        paymentType: string
        observations: string
        payments: Array<{ account: { id: string }; amount: number; paymentMethod: string; observations: string }>
        numberTemplate: { id: string }
      }
    | undefined
  const [kind, lines] = p ? Object.entries(p.purchases)[0] ?? ['', []] : ['', []]
  const pay = p?.payments?.[0]

  return (
    <Dialog open={!!doc} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            Vista previa del DS {preview && <ModeBadge mode={preview.mode} />}
          </DialogTitle>
        </DialogHeader>

        {error ? (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : !preview || !p ? (
          <div className="flex justify-center py-10">
            <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
          </div>
        ) : (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-x-6 gap-y-2 rounded-lg border bg-slate-50 p-3">
              <div>
                <p className="text-xs text-slate-500">Proveedor</p>
                <p className="font-medium">{preview.proveedor}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Fecha</p>
                <p className="font-medium">{p.date}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Concepto</p>
                <p className="font-medium">
                  {kind === 'items' ? 'Item' : 'Categoría'} #{(lines as PayloadLine[])[0]?.id}
                  {(lines as PayloadLine[])[0]?.tax?.length ? ' · con impuesto' : ' · sin impuesto'}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Numeración DS</p>
                <p className="font-medium">#{p.numberTemplate.id}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Pago (Comprobante de Egreso)</p>
                <p className="font-medium">
                  {pay?.paymentMethod} · cuenta #{pay?.account.id} · {p.paymentType}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Total</p>
                <p className="text-base font-semibold">
                  {preview.totalCop != null ? formatCurrency(preview.totalCop, 'COP') : '—'}
                </p>
              </div>
              <div className="col-span-2">
                <p className="text-xs text-slate-500">Observaciones del DS</p>
                <p className="font-mono text-xs">{p.observations}</p>
              </div>
            </div>

            <details>
              <summary className="cursor-pointer text-xs font-medium text-slate-600">
                Payload completo que se enviaría a Alegra
              </summary>
              <pre className="mt-2 max-h-72 overflow-auto rounded-md bg-slate-900 p-3 text-xs text-slate-100">
                {JSON.stringify(preview.payload, null, 2)}
              </pre>
            </details>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
