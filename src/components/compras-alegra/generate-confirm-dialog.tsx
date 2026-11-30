'use client'

import { Loader2, Rocket } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { formatCurrency } from '@/lib/currency'
import type { DsAlegraMode } from '@/lib/purchase-docs/mode'
import { ModeBadge } from './mode-badge'

export function GenerateConfirmDialog({
  open,
  count,
  totalCop,
  mode,
  running,
  onClose,
  onConfirm,
}: {
  open: boolean
  count: number
  totalCop: number
  mode: DsAlegraMode
  running: boolean
  onClose: () => void
  onConfirm: () => void
}) {
  const live = mode === 'live'
  return (
    <Dialog open={open} onOpenChange={(o) => !o && !running && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            Generar {count === 1 ? '1 Documento Soporte' : `${count} Documentos Soporte`} <ModeBadge mode={mode} />
          </DialogTitle>
          <DialogDescription>
            {live
              ? 'Se crearán en Alegra el DS y su Comprobante de Egreso, se adjuntará el recibo y se registrará el gasto. Los DS quedan pendientes de sello.'
              : 'Modo simulación: se valida todo y se arma el DS, pero no se envía nada a Alegra ni se crea el gasto.'}
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-lg border bg-slate-50 p-3 text-sm">
          <div className="flex justify-between">
            <span className="text-slate-500">Documentos</span>
            <span className="font-medium">{count}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Total</span>
            <span className="font-semibold">{formatCurrency(totalCop, 'COP')}</span>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={running}>
            Cancelar
          </Button>
          <Button variant={live ? 'destructive' : 'default'} onClick={onConfirm} disabled={running || count === 0}>
            {running ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Rocket className="mr-2 h-4 w-4" />}
            {live ? 'Crear en Alegra' : 'Simular'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
