'use client'

import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useToast } from '@/hooks/use-toast'
import { createProviderForDocument, type PurchaseDocument } from '@/actions/purchase-documents.actions'

type IdType = 'FOREIGN_NIT' | 'DIE' | 'PP'

interface FormState {
  name: string
  identificationType: IdType
  identificationNumber: string
  country: string
  city: string
  address: string
  email: string
}

export function ProviderDialog({
  open,
  documentId,
  defaults,
  onClose,
  onCreated,
}: {
  open: boolean
  documentId: string
  defaults: { name: string; identificationNumber: string; country: string }
  onClose: () => void
  onCreated: (doc: PurchaseDocument) => void
}) {
  const { toast } = useToast()
  const [form, setForm] = useState<FormState>({
    name: '',
    identificationType: 'FOREIGN_NIT',
    identificationNumber: '',
    country: '',
    city: '',
    address: '',
    email: '',
  })
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (open) {
      setForm({
        name: defaults.name,
        identificationType: 'FOREIGN_NIT',
        identificationNumber: defaults.identificationNumber,
        country: defaults.country,
        city: '',
        address: '',
        email: '',
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setForm((f) => ({ ...f, [k]: v }))

  async function handleCreate() {
    setSaving(true)
    try {
      const res = await createProviderForDocument(documentId, form)
      if (!res.ok) {
        toast({ title: 'No se creó el proveedor', description: res.error, variant: 'destructive' })
        return
      }
      toast({ title: 'Proveedor listo en Alegra', description: res.doc.mensaje ?? undefined })
      onCreated(res.doc)
    } catch (e) {
      toast({ title: 'Error', description: (e as Error).message, variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Crear proveedor del exterior en Alegra</DialogTitle>
          <DialogDescription>
            Se crea como persona jurídica no responsable de IVA. Si ya existe un contacto con esa identificación,
            se usa el existente.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-1">
            <Label>Razón social</Label>
            <Input value={form.name} onChange={(e) => set('name', e.target.value)} />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <Label>Tipo de identificación</Label>
              <Select value={form.identificationType} onValueChange={(v) => set('identificationType', v as IdType)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="FOREIGN_NIT">NIT de otro país</SelectItem>
                  <SelectItem value="DIE">Doc. extranjero</SelectItem>
                  <SelectItem value="PP">Pasaporte</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="col-span-2 space-y-1">
              <Label>Número</Label>
              <Input
                value={form.identificationNumber}
                onChange={(e) => set('identificationNumber', e.target.value)}
                placeholder="IE9692928F"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>País</Label>
              <Input value={form.country} onChange={(e) => set('country', e.target.value)} placeholder="Irlanda" />
            </div>
            <div className="space-y-1">
              <Label>Ciudad</Label>
              <Input value={form.city} onChange={(e) => set('city', e.target.value)} placeholder="Dublín" />
            </div>
          </div>
          <div className="space-y-1">
            <Label>Dirección</Label>
            <Input value={form.address} onChange={(e) => set('address', e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>Email (opcional)</Label>
            <Input type="email" value={form.email} onChange={(e) => set('email', e.target.value)} />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button onClick={handleCreate} disabled={saving || !form.name.trim() || !form.identificationNumber.trim()}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Crear en Alegra
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
