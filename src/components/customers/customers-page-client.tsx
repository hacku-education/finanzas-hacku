'use client'

import { useState } from 'react'
import { DataTable } from '@/components/shared/data-table'
import { ColumnDef } from '@tanstack/react-table'
import { PageHeader } from '@/components/shared/page-header'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Plus, Pencil, Trash2, Loader2, ArrowUpDown, RefreshCw, UploadCloud } from 'lucide-react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { MoreHorizontal } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { getCustomers, deleteCustomer, syncAlegraCustomers, syncCustomerToAlegra, type AlegraSyncResult } from '@/actions/customers.actions'
import { retryCustomerModelSync } from '@/actions/customer-list.actions'
import type { ModelSyncResult } from '@/lib/customer-model-sync'
import { CustomerFormDialog, type CustomerSavedResult } from '@/components/customers/customer-form-dialog'
import { requiresAlegra, alegraResultMessage } from '@/lib/alegra-fiscal'
import { validateCollectionsContact } from '@/lib/customer-contact'
import { useToast } from '@/hooks/use-toast'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import type { Database } from '@/types/database.types'

type Customer = Database['public']['Tables']['customers']['Row']

interface CustomersPageClientProps {
  initialData: Customer[]
}

/** "Sin cobranza" badge: shown when any of the 3 collections contact fields is missing (FR-004). */
function hasMissingCollectionsContact(c: Customer): boolean {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return Object.keys(validateCollectionsContact(c as any)).length > 0
}

export function CustomersPageClient({ initialData }: CustomersPageClientProps) {
  const [data, setData] = useState(initialData)
  const [search, setSearch] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [editCustomer, setEditCustomer] = useState<Customer | null>(null)
  const [deleteCustomerItem, setDeleteCustomerItem] = useState<Customer | null>(null)
  const [deleteLoading, setDeleteLoading] = useState(false)
  const [syncLoading, setSyncLoading] = useState(false)
  const { toast } = useToast()

  const filtered = data.filter((c) =>
    search
      ? c.nombre_cliente.toLowerCase().includes(search.toLowerCase()) ||
        (c.kam_responsable ?? '').toLowerCase().includes(search.toLowerCase())
      : true
  )

  const columns: ColumnDef<Customer>[] = [
    {
      accessorKey: 'nombre_cliente',
      header: ({ column }) => (
        <Button variant="ghost" size="sm" className="-ml-3 h-8" onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}>
          Cliente <ArrowUpDown className="ml-1 h-3 w-3" />
        </Button>
      ),
    },
    { accessorKey: 'sociedad_cliente', header: 'Sociedad', cell: ({ getValue }) => getValue() ?? '—' },
    { accessorKey: 'pais', header: 'País', cell: ({ getValue }) => getValue() ?? '—' },
    { accessorKey: 'industria', header: 'Industria', cell: ({ getValue }) => getValue() ?? '—' },
    { accessorKey: 'kam_responsable', header: 'KAM', cell: ({ getValue }) => getValue() ?? '—' },
    { accessorKey: 'plan_actual', header: 'Plan', cell: ({ getValue }) => getValue() ? <Badge variant="outline">{getValue() as string}</Badge> : null },
    {
      accessorKey: 'tiene_factoraje',
      header: 'Factoraje',
      cell: ({ getValue }) => getValue() ? <Badge className="bg-purple-100 text-purple-800 text-xs">Sí</Badge> : null,
    },
    {
      id: 'cobranza',
      header: 'Cobranza',
      cell: ({ row }) =>
        hasMissingCollectionsContact(row.original)
          ? <Badge className="bg-amber-100 text-amber-800 text-xs">Sin cobranza</Badge>
          : null,
    },
    {
      id: 'alegra',
      header: 'Alegra',
      cell: ({ row }) => {
        const c = row.original
        if (!requiresAlegra(c)) return null
        if (c.alegra_contact_id) return <Badge className="bg-green-100 text-green-800 text-xs">Creado</Badge>
        return (
          <Badge
            className="bg-red-100 text-red-800 text-xs"
            title={c.alegra_sync_error ?? 'Pendiente de crear en Alegra'}
          >
            {c.alegra_sync_error ? 'Error' : 'Pendiente'}
          </Badge>
        )
      },
    },
    {
      id: 'actions',
      cell: ({ row }) => (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="h-8 w-8"><MoreHorizontal className="h-4 w-4" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => {
              setEditCustomer(row.original)
              setShowForm(true)
            }}>
              <Pencil className="mr-2 h-4 w-4" /> Editar
            </DropdownMenuItem>
            {requiresAlegra(row.original) && !row.original.alegra_contact_id && (
              <DropdownMenuItem onClick={() => handleRetryAlegra(row.original)}>
                <UploadCloud className="mr-2 h-4 w-4" /> Crear en Alegra
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onClick={() => handleRetrySheetSync(row.original)}>
              <RefreshCw className="mr-2 h-4 w-4" /> Sincronizar con modelo
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setDeleteCustomerItem(row.original)} className="text-red-600">
              <Trash2 className="mr-2 h-4 w-4" /> Eliminar
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ),
    },
  ]

  function alegraToast(title: string, alegra: AlegraSyncResult) {
    toast(alegraResultMessage(title, alegra))
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function sheetSyncErrorToast(sheet: ModelSyncResult) {
    if (sheet.status !== 'error') return
    toast({
      title: 'Cliente guardado, pero no se pudo sincronizar con el modelo',
      description: sheet.error,
      variant: 'destructive',
    })
  }

  async function handleRetryAlegra(customer: Customer) {
    try {
      const alegra = await syncCustomerToAlegra(customer.id)
      alegraToast(customer.nombre_cliente, alegra)
      if (alegra.status === 'created' || alegra.status === 'linked') {
        setData((prev) => prev.map((c) => c.id === customer.id ? { ...c, alegra_contact_id: alegra.contactId, alegra_sync_error: null } : c))
      } else if (alegra.status === 'error') {
        setData((prev) => prev.map((c) => c.id === customer.id ? { ...c, alegra_sync_error: alegra.error } : c))
      }
    } catch (e) {
      toast({ title: 'Error', description: (e as Error).message, variant: 'destructive' })
    }
  }

  async function handleRetrySheetSync(customer: Customer) {
    try {
      const result = await retryCustomerModelSync(customer.id)
      if (result.status === 'synced') {
        toast({ title: 'Sincronizado con el modelo' })
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        setData((prev) => prev.map((c) => c.id === customer.id ? { ...c, modelo_sync_error: null } as any : c))
      } else {
        sheetSyncErrorToast(result)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        setData((prev) => prev.map((c) => c.id === customer.id ? { ...c, modelo_sync_error: result.error } as any : c))
      }
    } catch (e) {
      toast({ title: 'Error', description: (e as Error).message, variant: 'destructive' })
    }
  }

  async function handleSaved(result: CustomerSavedResult) {
    if (!result.created) {
      const { alegra } = result
      setData((prev) => prev.map((c) => c.id === result.id ? {
        ...c,
        ...result.data,
        dias_pago: Number(result.data.dias_pago),
        ...(alegra.status === 'created' || alegra.status === 'linked' ? { alegra_contact_id: alegra.contactId, alegra_sync_error: null } : {}),
        ...(alegra.status === 'error' ? { alegra_sync_error: alegra.error } : {}),
      } : c))
      return
    }
    // Refresh the table without reloading the page: a reload cleared the
    // success message before the user could see it.
    try {
      setData(await getCustomers())
    } catch {
      // The customer is already created; a failed refresh shows on reload.
    }
  }

  async function handleDelete() {
    if (!deleteCustomerItem) return
    setDeleteLoading(true)
    try {
      await deleteCustomer(deleteCustomerItem.id)
      setData((prev) => prev.filter((c) => c.id !== deleteCustomerItem.id))
      toast({ title: 'Cliente eliminado' })
    } catch (e) {
      toast({ title: 'Error', description: (e as Error).message, variant: 'destructive' })
    } finally {
      setDeleteLoading(false)
      setDeleteCustomerItem(null)
    }
  }

  async function handleSyncAlegra() {
    setSyncLoading(true)
    try {
      const result = await syncAlegraCustomers()
      toast({
        title: 'Sincronización completada',
        description: `${result.synced} contactos procesados, ${result.created} creados, ${result.updated} actualizados.`,
      })
      window.location.reload()
    } catch (e) {
      toast({ title: 'Error al sincronizar', description: (e as Error).message, variant: 'destructive' })
    } finally {
      setSyncLoading(false)
    }
  }

  return (
    <div>
      <PageHeader
        title="Clientes"
        description={`${filtered.length} clientes`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={handleSyncAlegra} disabled={syncLoading}>
              {syncLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
              Sincronizar Alegra
            </Button>
            <Button onClick={() => {
              setEditCustomer(null)
              setShowForm(true)
            }}>
              <Plus className="mr-2 h-4 w-4" /> Nuevo Cliente
            </Button>
          </div>
        }
      />

      <div className="mb-4">
        <Input placeholder="Buscar cliente o KAM..." value={search} onChange={(e) => setSearch(e.target.value)} className="max-w-xs" />
      </div>

      <DataTable columns={columns} data={filtered} />

      <CustomerFormDialog
        open={showForm}
        onOpenChange={(open) => {
          setShowForm(open)
          if (!open) setEditCustomer(null)
        }}
        customer={editCustomer}
        onSaved={handleSaved}
      />

      <ConfirmDialog
        open={!!deleteCustomerItem}
        onClose={() => setDeleteCustomerItem(null)}
        onConfirm={handleDelete}
        title="Eliminar Cliente"
        description={`¿Eliminar "${deleteCustomerItem?.nombre_cliente}"?`}
        loading={deleteLoading}
      />
    </div>
  )
}
