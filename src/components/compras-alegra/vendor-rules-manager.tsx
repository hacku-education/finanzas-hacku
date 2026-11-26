'use client'

import { useCallback, useEffect, useState } from 'react'
import { BookMarked, Download, ListChecks, Loader2, Pencil, Plus, Trash2, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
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
import { EXPENSE_AREAS, EXPENSE_CATEGORIAS, EXPENSE_TIPOS } from '@/lib/constants'
import { ConceptPicker } from './concept-picker'
import type { ConceptLine } from '@/lib/purchase-docs/types'
import {
  deleteVendorRule,
  getConceptFromLastSupportDocument,
  getVendorRules,
  saveVendorRule,
  setVendorRuleActive,
  type AlegraProviderOption,
  type VendorRule,
} from '@/actions/purchase-config.actions'

const NONE = '__none__'

interface FormState {
  nombre: string
  alegra_proveedor_id: string
  aliasesText: string // separados por coma
  identificacion_fiscal: string
  pais: string
  concepto: ConceptLine | null
  tipo_gasto: string
  area_gasto: string
  categoria_gasto: string
  activo: boolean
}

const EMPTY: FormState = {
  nombre: '',
  alegra_proveedor_id: '',
  aliasesText: '',
  identificacion_fiscal: '',
  pais: '',
  concepto: null,
  tipo_gasto: NONE,
  area_gasto: NONE,
  categoria_gasto: NONE,
  activo: true,
}

function conceptLabel(c: ConceptLine | null | undefined): string {
  if (!c) return ''
  const name = c.nombre ?? `${c.kind === 'items' ? 'Item' : 'Categoría'} #${c.id}`
  const taxes = c.tax.length ? ` · impuesto ${c.tax.map((t) => `${t.percentage}%`).join(' + ')}` : ''
  return name + taxes
}

function providerLabel(providers: AlegraProviderOption[], id: string): string {
  return providers.find((p) => p.id === id)?.name ?? `Proveedor ${id}`
}

const orNull = (v: string) => (v === NONE ? null : v)

export function VendorRulesManager({
  providers,
  loadingAlegra,
}: {
  providers: AlegraProviderOption[]
  loadingAlegra: boolean
}) {
  const { toast } = useToast()
  const [rules, setRules] = useState<VendorRule[]>([])
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState<VendorRule | null>(null)
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState<FormState>(EMPTY)
  const [saving, setSaving] = useState(false)
  const [loadingConcept, setLoadingConcept] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [toDelete, setToDelete] = useState<VendorRule | null>(null)
  const [deleting, setDeleting] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setRules(await getVendorRules())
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
    setPickerOpen(false)
    setEditing(null)
    setForm(EMPTY)
    setOpen(true)
  }

  function openEdit(rule: VendorRule) {
    setPickerOpen(false)
    setEditing(rule)
    setForm({
      nombre: rule.nombre,
      alegra_proveedor_id: rule.alegra_proveedor_id,
      aliasesText: (rule.aliases ?? []).join(', '),
      identificacion_fiscal: rule.identificacion_fiscal ?? '',
      pais: rule.pais ?? '',
      concepto: (rule.concepto as unknown as ConceptLine | null) ?? null,
      tipo_gasto: rule.tipo_gasto ?? NONE,
      area_gasto: rule.area_gasto ?? NONE,
      categoria_gasto: rule.categoria_gasto ?? NONE,
      activo: rule.activo,
    })
    setOpen(true)
  }

  function selectProvider(id: string) {
    const p = providers.find((x) => x.id === id)
    setForm((f) => ({
      ...f,
      alegra_proveedor_id: id,
      // Autocompleta solo lo que esté vacío
      nombre: f.nombre || p?.name || '',
      identificacion_fiscal: f.identificacion_fiscal || p?.identification || '',
      // El concepto depende del proveedor: se limpia si cambia
      concepto: f.alegra_proveedor_id === id ? f.concepto : null,
    }))
  }

  async function loadConceptFromAlegra() {
    setLoadingConcept(true)
    try {
      const res = await getConceptFromLastSupportDocument(
        form.alegra_proveedor_id,
        providerLabel(providers, form.alegra_proveedor_id)
      )
      if ('error' in res) {
        toast({ title: 'Sin concepto', description: res.error, variant: 'destructive' })
      } else {
        setForm((f) => ({ ...f, concepto: res.concept }))
      }
    } catch (e) {
      toast({ title: 'Error', description: (e as Error).message, variant: 'destructive' })
    } finally {
      setLoadingConcept(false)
    }
  }

  async function handleSave() {
    setSaving(true)
    const res = await saveVendorRule(
      {
        nombre: form.nombre,
        alegra_proveedor_id: form.alegra_proveedor_id,
        aliases: form.aliasesText.split(',').map((s) => s.trim()).filter(Boolean),
        identificacion_fiscal: form.identificacion_fiscal,
        pais: form.pais,
        concepto: form.concepto,
        tipo_gasto: orNull(form.tipo_gasto) as never,
        area_gasto: orNull(form.area_gasto) as never,
        categoria_gasto: orNull(form.categoria_gasto) as never,
        activo: form.activo,
      },
      editing?.id
    )
    setSaving(false)
    if (!res.ok) {
      toast({ title: 'No se guardó', description: res.error, variant: 'destructive' })
      return
    }
    toast({ title: editing ? 'Regla actualizada' : 'Regla creada' })
    setOpen(false)
    load()
  }

  async function handleToggle(rule: VendorRule, activo: boolean) {
    setRules((prev) => prev.map((r) => (r.id === rule.id ? { ...r, activo } : r)))
    try {
      await setVendorRuleActive(rule.id, activo)
    } catch (e) {
      toast({ title: 'Error', description: (e as Error).message, variant: 'destructive' })
      load()
    }
  }

  async function handleDelete() {
    if (!toDelete) return
    setDeleting(true)
    try {
      await deleteVendorRule(toDelete.id)
      toast({ title: 'Regla eliminada' })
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
            <BookMarked className="h-5 w-5" /> Reglas por proveedor
          </h2>
          <p className="text-sm text-slate-500">
            Opcionales. Sirven para reconocer proveedores por alias, fijar el concepto contable y clasificar el gasto.
            Sin regla, el proveedor se busca por nombre/NIT y el concepto se copia de su último DS.
          </p>
        </div>
        <Button size="sm" onClick={openCreate}>
          <Plus className="mr-1 h-4 w-4" /> Nueva regla
        </Button>
      </div>

      <div className="rounded-lg border bg-white">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nombre</TableHead>
              <TableHead>Proveedor en Alegra</TableHead>
              <TableHead>Aliases</TableHead>
              <TableHead>Concepto</TableHead>
              <TableHead>Gasto</TableHead>
              <TableHead className="w-20">Activa</TableHead>
              <TableHead className="w-24 text-right">Acciones</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={7} className="py-8 text-center">
                  <Loader2 className="mx-auto h-5 w-5 animate-spin text-slate-500" />
                </TableCell>
              </TableRow>
            ) : rules.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="py-8 text-center text-slate-500">
                  No hay reglas. Créalas cuando un proveedor no se reconozca solo o quieras fijar su concepto.
                </TableCell>
              </TableRow>
            ) : (
              rules.map((rule) => (
                <TableRow key={rule.id} className={rule.activo ? '' : 'opacity-50'}>
                  <TableCell className="font-medium">{rule.nombre}</TableCell>
                  <TableCell>
                    {loadingAlegra ? (
                      <span className="text-slate-400">Proveedor {rule.alegra_proveedor_id}</span>
                    ) : (
                      providerLabel(providers, rule.alegra_proveedor_id)
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {(rule.aliases ?? []).map((a) => (
                        <Badge key={a} variant="secondary">
                          {a}
                        </Badge>
                      ))}
                    </div>
                  </TableCell>
                  <TableCell className="text-sm text-slate-600">
                    {conceptLabel(rule.concepto as unknown as ConceptLine | null) || (
                      <span className="text-slate-400">Del último DS</span>
                    )}
                  </TableCell>
                  <TableCell className="text-sm text-slate-600">
                    {[rule.tipo_gasto, rule.area_gasto, rule.categoria_gasto].filter(Boolean).join(' · ') || (
                      <span className="text-slate-400">—</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <Switch checked={rule.activo} onCheckedChange={(v) => handleToggle(rule, v)} />
                  </TableCell>
                  <TableCell className="text-right">
                    <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => openEdit(rule)}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setToDelete(rule)}>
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
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{editing ? `Editar regla: ${editing.nombre}` : 'Nueva regla de proveedor'}</DialogTitle>
          </DialogHeader>

          <div className="max-h-[65vh] space-y-4 overflow-y-auto pr-1">
            <div className="space-y-1.5">
              <Label>Proveedor en Alegra</Label>
              <ItemSearchSelect
                items={providers}
                value={form.alegra_proveedor_id}
                onSelect={selectProvider}
                loading={loadingAlegra}
                placeholder={
                  form.alegra_proveedor_id ? `Proveedor ${form.alegra_proveedor_id}` : 'Seleccionar proveedor...'
                }
                searchPlaceholder="Buscar por nombre o NIT..."
                emptyText="No se encontraron proveedores."
                getDetail={(p: AlegraProviderOption) => p.identification}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="nombre">Nombre de la regla</Label>
              <Input
                id="nombre"
                value={form.nombre}
                onChange={(e) => setForm({ ...form, nombre: e.target.value })}
                placeholder="Meta"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="aliases">Aliases</Label>
              <Input
                id="aliases"
                value={form.aliasesText}
                onChange={(e) => setForm({ ...form, aliasesText: e.target.value })}
                placeholder="facebook, meta ads"
              />
              <p className="text-xs text-slate-500">
                Separados por coma. Si el nombre del proveedor en el recibo contiene un alias, se usa esta regla.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="identificacion">Identificación fiscal</Label>
                <Input
                  id="identificacion"
                  value={form.identificacion_fiscal}
                  onChange={(e) => setForm({ ...form, identificacion_fiscal: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pais">País</Label>
                <Input
                  id="pais"
                  value={form.pais}
                  onChange={(e) => setForm({ ...form, pais: e.target.value })}
                  placeholder="Irlanda"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Concepto contable</Label>
              <div className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm">
                <span className={form.concepto ? 'flex-1' : 'flex-1 text-slate-400'}>
                  {form.concepto ? conceptLabel(form.concepto) : 'Se copiará del último DS al generar'}
                </span>
                {form.concepto && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    onClick={() => setForm({ ...form, concepto: null })}
                    title="Quitar concepto fijo"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                )}
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={loadConceptFromAlegra}
                disabled={!form.alegra_proveedor_id || loadingConcept}
              >
                {loadingConcept ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Download className="mr-2 h-4 w-4" />
                )}
                Tomar del último DS en Alegra
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => setPickerOpen((v) => !v)}>
                <ListChecks className="mr-2 h-4 w-4" /> {pickerOpen ? 'Cerrar selector' : 'Elegir manualmente'}
              </Button>
              {pickerOpen && (
                <ConceptPicker
                  onPick={(concept) => {
                    setForm((f) => ({ ...f, concepto: concept }))
                    setPickerOpen(false)
                  }}
                />
              )}
              <p className="text-xs text-slate-500">
                Para un proveedor nuevo sin DS previos, elige el concepto manualmente.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label>Clasificación en Facturas Gasto</Label>
              <div className="grid grid-cols-3 gap-2">
                <Select value={form.tipo_gasto} onValueChange={(v) => setForm({ ...form, tipo_gasto: v })}>
                  <SelectTrigger>
                    <SelectValue placeholder="Tipo" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Tipo: sin definir</SelectItem>
                    {EXPENSE_TIPOS.map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={form.area_gasto} onValueChange={(v) => setForm({ ...form, area_gasto: v })}>
                  <SelectTrigger>
                    <SelectValue placeholder="Área" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Área: sin definir</SelectItem>
                    {EXPENSE_AREAS.map((a) => (
                      <SelectItem key={a} value={a}>
                        {a}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={form.categoria_gasto} onValueChange={(v) => setForm({ ...form, categoria_gasto: v })}>
                  <SelectTrigger>
                    <SelectValue placeholder="Categoría" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Categoría: sin definir</SelectItem>
                    {EXPENSE_CATEGORIAS.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <p className="text-xs text-slate-500">Se usa para crear el registro en Facturas Gasto al generar el DS.</p>
            </div>

            <div className="flex items-center gap-2">
              <Switch id="activo-rule" checked={form.activo} onCheckedChange={(v) => setForm({ ...form, activo: v })} />
              <Label htmlFor="activo-rule">Activa</Label>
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
        title={`¿Eliminar la regla "${toDelete?.nombre ?? ''}"?`}
        description="Los documentos ya cargados conservan sus datos. Si solo quieres pausarla, desactívala."
        confirmLabel="Eliminar"
      />
    </section>
  )
}
