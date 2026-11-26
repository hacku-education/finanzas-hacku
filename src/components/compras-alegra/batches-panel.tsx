'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { CalendarPlus, ChevronRight, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useToast } from '@/hooks/use-toast'
import { createBatch, getBatches, type BatchSummary } from '@/actions/purchase-documents.actions'
import { ESTADO_ORDER } from '@/lib/purchase-docs/estados'
import { EstadoBadge } from './estado-badge'

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

export function periodoLabel(periodo: string): string {
  const [y, m] = periodo.split('-').map(Number)
  return `${MESES[m - 1] ?? periodo} ${y}`
}

function currentMonth(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export function BatchesPanel() {
  const { toast } = useToast()
  const router = useRouter()
  const [batches, setBatches] = useState<BatchSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [open, setOpen] = useState(false)
  const [periodo, setPeriodo] = useState(currentMonth())
  const [nombre, setNombre] = useState('')
  const [creating, setCreating] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setBatches(await getBatches())
    } catch (e) {
      toast({ title: 'Error', description: (e as Error).message, variant: 'destructive' })
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    load()
  }, [load])

  async function handleCreate() {
    setCreating(true)
    const res = await createBatch(periodo, nombre)
    setCreating(false)
    if (!res.ok) {
      toast({ title: 'No se creó el lote', description: res.error, variant: 'destructive' })
      return
    }
    setOpen(false)
    router.push(`/compras-alegra/${res.batch.id}`)
  }

  return (
    <section>
      <div className="mb-3 flex items-end justify-between">
        <p className="text-sm text-slate-500">Un lote por mes. Entra a un lote para cargar los recibos.</p>
        <Button size="sm" onClick={() => setOpen(true)}>
          <CalendarPlus className="mr-1 h-4 w-4" /> Nuevo lote
        </Button>
      </div>

      {loading ? (
        <div className="flex justify-center rounded-lg border bg-white py-10">
          <Loader2 className="h-5 w-5 animate-spin text-slate-500" />
        </div>
      ) : batches.length === 0 ? (
        <div className="rounded-lg border border-dashed bg-white p-10 text-center text-slate-500">
          Aún no hay lotes. Crea el del mes para empezar a cargar recibos.
        </div>
      ) : (
        <div className="divide-y rounded-lg border bg-white">
          {batches.map((b) => (
            <Link
              key={b.id}
              href={`/compras-alegra/${b.id}`}
              className="flex items-center gap-4 px-4 py-3 transition-colors hover:bg-slate-50"
            >
              <div className="w-44">
                <p className="font-medium capitalize text-slate-900">{periodoLabel(b.periodo)}</p>
                <p className="text-xs text-slate-500">{b.nombre || b.sociedad}</p>
              </div>
              <div className="flex flex-1 flex-wrap gap-1.5">
                {b.total === 0 ? (
                  <span className="text-sm text-slate-400">Sin documentos</span>
                ) : (
                  ESTADO_ORDER.filter((e) => b.counts[e]).map((e) => (
                    <EstadoBadge key={e} estado={e} count={b.counts[e]} />
                  ))
                )}
              </div>
              <span className="text-sm text-slate-500">{b.total} docs</span>
              <ChevronRight className="h-4 w-4 text-slate-400" />
            </Link>
          ))}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Nuevo lote</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="periodo">Mes</Label>
              <Input id="periodo" type="month" value={periodo} onChange={(e) => setPeriodo(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="nombre-lote">Nombre (opcional)</Label>
              <Input
                id="nombre-lote"
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                placeholder="Meta noviembre"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={creating}>
              Cancelar
            </Button>
            <Button onClick={handleCreate} disabled={creating || !periodo}>
              {creating && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Crear
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}

