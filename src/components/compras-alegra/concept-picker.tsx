'use client'

import { useEffect, useState } from 'react'
import { Check, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ItemSearchSelect } from '@/components/shared/item-search-select'
import { useToast } from '@/hooks/use-toast'
import type { ConceptLine } from '@/lib/purchase-docs/types'
import { getAlegraConceptOptions, getAlegraTaxOptions } from '@/actions/purchase-config.actions'

type Kind = ConceptLine['kind']

interface Option {
  id: string
  name: string
  detail?: string | null
}

interface TaxOption {
  id: string
  name: string
  percentage: number
}

/**
 * Elige el concepto contable de un proveedor sin DS previos: categoría contable o item de
 * Alegra, con sus impuestos. Los catálogos se cargan solo al abrir el selector.
 */
export function ConceptPicker({ onPick }: { onPick: (concept: ConceptLine) => void }) {
  const { toast } = useToast()
  const [kind, setKind] = useState<Kind>('categories')
  const [options, setOptions] = useState<Option[]>([])
  const [taxes, setTaxes] = useState<TaxOption[]>([])
  const [loading, setLoading] = useState(false)
  const [selectedId, setSelectedId] = useState('')
  const [taxIds, setTaxIds] = useState<Set<string>>(new Set())

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setSelectedId('')
    Promise.all([getAlegraConceptOptions(kind), taxes.length ? Promise.resolve(taxes) : getAlegraTaxOptions()])
      .then(([opts, tx]) => {
        if (cancelled) return
        setOptions(opts)
        setTaxes(tx)
      })
      .catch((e) => {
        if (!cancelled) toast({ title: 'No se pudo consultar Alegra', description: (e as Error).message, variant: 'destructive' })
      })
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind])

  function use() {
    const option = options.find((o) => o.id === selectedId)
    if (!option) return
    onPick({
      kind,
      id: option.id,
      nombre: option.name,
      tax: taxes.filter((t) => taxIds.has(t.id)).map((t) => ({ id: t.id, percentage: t.percentage })),
    })
  }

  return (
    <div className="space-y-3 rounded-md border bg-slate-50 p-3">
      <div className="grid grid-cols-3 gap-2">
        <div className="space-y-1">
          <Label className="text-xs">Tipo</Label>
          <Select value={kind} onValueChange={(v) => setKind(v as Kind)}>
            <SelectTrigger className="h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="categories">Categoría contable</SelectItem>
              <SelectItem value="items">Item</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="col-span-2 space-y-1">
          <Label className="text-xs">{kind === 'items' ? 'Item' : 'Categoría'}</Label>
          <ItemSearchSelect
            items={options}
            value={selectedId}
            onSelect={setSelectedId}
            loading={loading}
            placeholder={kind === 'items' ? 'Seleccionar item...' : 'Seleccionar categoría...'}
            searchPlaceholder="Buscar..."
            emptyText="Sin resultados."
            getDetail={(o: Option) => o.detail}
          />
        </div>
      </div>

      <div className="space-y-1">
        <Label className="text-xs">Impuestos del concepto</Label>
        {loading && !taxes.length ? (
          <Loader2 className="h-4 w-4 animate-spin text-slate-400" />
        ) : taxes.length === 0 ? (
          <p className="text-xs text-slate-500">Sin impuestos disponibles.</p>
        ) : (
          <div className="flex flex-wrap gap-3">
            {taxes.map((t) => (
              <label key={t.id} className="flex items-center gap-1.5 text-xs">
                <Checkbox
                  checked={taxIds.has(t.id)}
                  onCheckedChange={(v) =>
                    setTaxIds((prev) => {
                      const next = new Set(prev)
                      if (v) next.add(t.id)
                      else next.delete(t.id)
                      return next
                    })
                  }
                />
                {t.name} ({t.percentage}%)
              </label>
            ))}
          </div>
        )}
        <p className="text-[11px] text-slate-500">Sin marcar = el DS va sin impuesto (lo usual para proveedores del exterior).</p>
      </div>

      <Button type="button" size="sm" onClick={use} disabled={!selectedId}>
        <Check className="mr-1 h-4 w-4" /> Usar este concepto
      </Button>
    </div>
  )
}
