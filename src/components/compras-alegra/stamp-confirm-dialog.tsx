'use client'

import { AlertTriangle, Loader2, Stamp } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import type { DsAlegraMode } from '@/lib/purchase-docs/mode'
import { ModeBadge } from './mode-badge'

export function StampConfirmDialog({
  open,
  count,
  mode,
  running,
  onClose,
  onConfirm,
}: {
  open: boolean
  count: number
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
            Sellar ante la DIAN {count === 1 ? '1 DS' : `${count} DS`} <ModeBadge mode={mode} />
          </DialogTitle>
          <DialogDescription>
            {live
              ? 'Alegra enviará los documentos a la DIAN. El sellado no se puede deshacer: revisa que los DS estén correctos en Alegra antes de continuar.'
              : 'Modo simulación: no se envía nada a Alegra ni a la DIAN; solo se registra en el historial qué se enviaría.'}
          </DialogDescription>
        </DialogHeader>

        {live && (
          <div className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            Acción irreversible.
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={running}>
            Cancelar
          </Button>
          <Button variant={live ? 'destructive' : 'default'} onClick={onConfirm} disabled={running || count === 0}>
            {running ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Stamp className="mr-2 h-4 w-4" />}
            {live ? 'Sellar ante la DIAN' : 'Simular sellado'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
