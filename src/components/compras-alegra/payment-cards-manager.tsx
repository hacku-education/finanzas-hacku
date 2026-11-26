'use client'

import { useCallback, useEffect, useState } from 'react'
import { CreditCard, Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { ItemSearchSelect } from '@/components/shared/item-search-select'
import { useToast } from '@/hooks/use-toast'
import {
  deletePaymentCard,
  getPaymentCards,
  savePaymentCard,
  setPaymentCardActive,
  type AlegraAccountOption,
  type PaymentCardRow,
} from '@/actions/purchase-config.actions'

const AUTO = 'auto'

const TIPO_LABEL: Record<string, string> = {
  credit: 'Crédito',
  debit: 'Débito',
}

interface FormState {
  ultimos4: string
  alegra_cuenta_id: string
  tipo: string // 'auto' | 'credit' | 'debit'
  descripcion: string
  activo: boolean
}

const EMPTY: FormState = { ultimos4: '', alegra_cuenta_id: '', tipo: AUTO, descripcion: '', activo: true }

function accountLabel(accounts: AlegraAccountOption[], id: string): string {
  const acc = accounts.find((a) => a.id === id)
  return acc ? acc.name : `Cuenta ${id}`
}

export function PaymentCardsManager({
  accounts,
  loadingAlegra,
}: {
  accounts: AlegraAccountOption[]
  loadingAlegra: boolean
}) {
  const { toast } = useToast()
  const [cards, setCards] = useState<PaymentCardRow[]>([])
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState<PaymentCardRow | null>(null)
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState<FormState>(EMPTY)
  const [saving, setSaving] = useState(false)
  const [toDelete, setToDelete] = useState<PaymentCardRow | null>(null)
  const [deleting, setDeleting] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setCards(await getPaymentCards())
    } catch (e) {
      toast({ title: 'Error', description: (e as Error).message, variant: 'destructive' })
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    load()
  }, [load])

  function openCreate() {
    setEditing(null)
    setForm(EMPTY)
    setOpen(true)
  }

  function openEdit(card: PaymentCardRow) {
    setEditing(card)
    setForm({
      ultimos4: card.ultimos4,
      alegra_cuenta_id: card.alegra_cuenta_id,
      tipo: card.tipo ?? AUTO,
      descripcion: card.descripcion ?? '',
      activo: card.activo,
    })
    setOpen(true)
  }

  async function handleSave() {
    setSaving(true)
    const res = await savePaymentCard(
      {
        ultimos4: form.ultimos4.trim(),
        alegra_cuenta_id: form.alegra_cuenta_id,
        tipo: form.tipo === AUTO ? null : (form.tipo as 'credit' | 'debit'),
        descripcion: form.descripcion,
        activo: form.activo,
      },
      editing?.id
    )
    setSaving(false)
    if (!res.ok) {
      toast({ title: 'No se guardó', description: res.error, variant: 'destructive' })
      return
    }
    toast({ title: editing ? 'Tarjeta actualizada' : 'Tarjeta registrada' })
    setOpen(false)
    load()
  }

  async function handleToggle(card: PaymentCardRow, activo: boolean) {
    setCards((prev) => prev.map((c) => (c.id === card.id ? { ...c, activo } : c)))
    try {
      await setPaymentCardActive(card.id, activo)
    } catch (e) {
      toast({ title: 'Error', description: (e as Error).message, variant: 'destructive' })
      load()
    }
  }

  async function handleDelete() {
    if (!toDelete) return
    setDeleting(true)
    try {
      await deletePaymentCard(toDelete.id)
      toast({ title: 'Tarjeta eliminada' })
      setToDelete(null)
      load()
    } catch (e) {
      toast({ title: 'Error', description: (e as Error).message, variant: 'destructive' })
    } finally {
      setDeleting(false)
    }
  }

  return (
    <section>
      <div className="mb-3 flex items-end justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900">
            <CreditCard className="h-5 w-5" /> Tarjetas
          </h2>
          <p className="text-sm text-slate-500">
            Últimos 4 dígitos → cuenta de Alegra donde se registra el pago (Comprobante de Egreso).
          </p>
        </div>
        <Button size="sm" onClick={openCreate}>
          <Plus className="mr-1 h-4 w-4" /> Nueva tarjeta
        </Button>
      </div>

      <div className="rounded-lg border bg-white">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Tarjeta</TableHead>
              <TableHead>Cuenta en Alegra</TableHead>
              <TableHead>Tipo</TableHead>
              <TableHead>Descripción</TableHead>
              <TableHead className="w-20">Activa</TableHead>
              <TableHead className="w-24 text-right">Acciones</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={6} className="py-8 text-center text-slate-500">
                  <Loader2 className="mx-auto h-5 w-5 animate-spin" />
                </TableCell>
              </TableRow>
            ) : cards.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="py-8 text-center text-slate-500">
                  No hay tarjetas registradas.
                </TableCell>
              </TableRow>
            ) : (
              cards.map((card) => (
                <TableRow key={card.id} className={card.activo ? '' : 'opacity-50'}>
                  <TableCell className="font-mono">****{card.ultimos4}</TableCell>
                  <TableCell>
                    {loadingAlegra ? (
                      <span className="text-slate-400">Cuenta {card.alegra_cuenta_id}</span>
                    ) : (
                      <>
                        {accountLabel(accounts, card.alegra_cuenta_id)}
                        <span className="ml-1 text-xs text-slate-400">#{card.alegra_cuenta_id}</span>
                      </>
                    )}
                  </TableCell>
                  <TableCell>
                    {card.tipo ? TIPO_LABEL[card.tipo] : <span className="text-slate-500">Según la cuenta</span>}
                  </TableCell>
                  <TableCell className="text-slate-600">{card.descripcion}</TableCell>
                  <TableCell>
                    <Switch checked={card.activo} onCheckedChange={(v) => handleToggle(card, v)} />
                  </TableCell>
                  <TableCell className="text-right">
                    <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => openEdit(card)}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setToDelete(card)}>
                      <Trash2 className="h-4 w-4 text-red-500" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? `Editar tarjeta ****${editing.ultimos4}` : 'Nueva tarjeta'}</DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="ultimos4">Últimos 4 dígitos</Label>
              <Input
                id="ultimos4"
                inputMode="numeric"
                maxLength={4}
                value={form.ultimos4}
                onChange={(e) => setForm({ ...form, ultimos4: e.target.value.replace(/\D/g, '') })}
                placeholder="4613"
              />
            </div>

            <div className="space-y-1.5">
              <Label>Cuenta en Alegra</Label>
              <ItemSearchSelect
                items={accounts}
                value={form.alegra_cuenta_id}
                onSelect={(id: string) => setForm({ ...form, alegra_cuenta_id: id })}
                loading={loadingAlegra}
                placeholder={form.alegra_cuenta_id ? `Cuenta ${form.alegra_cuenta_id}` : 'Seleccionar cuenta...'}
                searchPlaceholder="Buscar cuenta..."
                emptyText="No se encontraron cuentas."
                getDetail={(a: AlegraAccountOption) =>
                  [a.type, a.status === 'inactive' ? 'inactiva' : null].filter(Boolean).join(' · ')
                }
              />
            </div>

            <div className="space-y-1.5">
              <Label>Tipo</Label>
              <Select value={form.tipo} onValueChange={(v) => setForm({ ...form, tipo: v })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={AUTO}>Según la cuenta de Alegra</SelectItem>
                  <SelectItem value="credit">Crédito</SelectItem>
                  <SelectItem value="debit">Débito</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-slate-500">
                Si el recibo dice explícitamente crédito o débito, se usa lo del recibo.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="descripcion">Descripción</Label>
              <Input
                id="descripcion"
                value={form.descripcion}
                onChange={(e) => setForm({ ...form, descripcion: e.target.value })}
                placeholder="Visa corporativa"
              />
            </div>

            <div className="flex items-center gap-2">
              <Switch id="activo-card" checked={form.activo} onCheckedChange={(v) => setForm({ ...form, activo: v })} />
              <Label htmlFor="activo-card">Activa</Label>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={saving}>
              Cancelar
            </Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Guardar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!toDelete}
        onClose={() => setToDelete(null)}
        onConfirm={handleDelete}
        loading={deleting}
        title={`¿Eliminar la tarjeta ****${toDelete?.ultimos4 ?? ''}?`}
        description="Los recibos con esta tarjeta se buscarán entre las cuentas de Alegra o quedarán como transferencia. Si solo quieres pausarla, desactívala."
        confirmLabel="Eliminar"
      />
    </section>
  )
}
