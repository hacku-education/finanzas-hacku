'use client'

import { useState, useEffect } from 'react'
import { DataTable } from '@/components/shared/data-table'
import { ColumnDef } from '@tanstack/react-table'
import { PageHeader } from '@/components/shared/page-header'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { customerSchema, type CustomerFormData } from '@/lib/validations/customer.schema'
import { Plus, Pencil, Trash2, Loader2, ArrowUpDown, RefreshCw, UploadCloud } from 'lucide-react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { MoreHorizontal } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { getCustomers, createCustomer, updateCustomer, deleteCustomer, syncAlegraCustomers, syncCustomerToAlegra, type AlegraSyncResult } from '@/actions/customers.actions'
import { retryCustomerModelSync } from '@/actions/customer-list.actions'
import type { ModelSyncResult } from '@/lib/customer-model-sync'
import { AlegraFiscalFields } from '@/components/customers/alegra-fiscal-fields'
import { requiresAlegra, mustRequireFiscal, validateFiscal, alegraResultMessage, TIPOS_ID_EXTRANJEROS as TIPOS_EXT, TIPOS_IDENTIFICACION, type CustomerFiscal } from '@/lib/alegra-fiscal'
import { validateCollectionsContact, validateBillingEmail } from '@/lib/customer-contact'
import { useToast } from '@/hooks/use-toast'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { getVendedores, getPlanes } from '@/actions/master-lists.actions'
import { SOCIEDADES } from '@/lib/constants'
import { validateDiasPago, defaultDialCodeForSociedad } from '@/lib/customer-billing-terms'
import { PhoneWithDialCodeInput } from '@/components/customers/phone-with-dial-code-input'
import type { Database } from '@/types/database.types'

type Customer = Database['public']['Tables']['customers']['Row']
type CustomerInsert = Database['public']['Tables']['customers']['Insert']

interface MasterListItem {
  id: string
  nombre: string
  rol?: string
}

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
  const [formLoading, setFormLoading] = useState(false)
  const [deleteLoading, setDeleteLoading] = useState(false)
  const [syncLoading, setSyncLoading] = useState(false)
  const [vendedores, setVendedores] = useState<MasterListItem[]>([])
  const [planes, setPlanes] = useState<MasterListItem[]>([])
  const [, setLoadingLists] = useState(true)
  const { toast } = useToast()

  // Load master lists
  useEffect(() => {
    const loadLists = async () => {
      try {
        const [vendedoresData, planesData] = await Promise.all([
          getVendedores(),
          getPlanes(),
        ])
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        setVendedores((vendedoresData || []) as any)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        setPlanes((planesData || []) as any)
      } catch (error) {
        console.error('Error loading master lists:', error)
      } finally {
        setLoadingLists(false)
      }
    }

    if (showForm) {
      loadLists()
    }
  }, [showForm])

  const form = useForm<CustomerFormData>({
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    resolver: zodResolver(customerSchema) as any,
    defaultValues: { tiene_factoraje: false },
  })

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
              form.reset({
                nombre_cliente: row.original.nombre_cliente,
                sociedad_cliente: row.original.sociedad_cliente ?? undefined,
                pais: row.original.pais ?? undefined,
                ciudad: row.original.ciudad ?? undefined,
                industria: row.original.industria ?? undefined,
                kam_responsable: row.original.kam_responsable ?? undefined,
                plan_actual: row.original.plan_actual ?? undefined,
                tiene_factoraje: row.original.tiene_factoraje,
                comentarios_factoraje: row.original.comentarios_factoraje ?? undefined,
                email: row.original.email ?? undefined,
                tipo_identificacion: row.original.tipo_identificacion ?? undefined,
                numero_identificacion: row.original.numero_identificacion ?? undefined,
                dv: row.original.dv ?? undefined,
                tipo_persona: row.original.tipo_persona ?? undefined,
                regimen: row.original.regimen ?? undefined,
                direccion: row.original.direccion ?? undefined,
                departamento: row.original.departamento ?? undefined,
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                contacto_cobranza_nombre: (row.original as any).contacto_cobranza_nombre ?? '',
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                contacto_cobranza_email: (row.original as any).contacto_cobranza_email ?? '',
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                contacto_cobranza_celular: (row.original as any).contacto_cobranza_celular ?? '',
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                hunter_responsable: (row.original as any).hunter_responsable ?? '',
                dias_pago: row.original.dias_pago ?? undefined,
              })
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

  async function handleSubmit(formData: CustomerFormData) {
    // Collect fiscal, billing-email and collections errors together so the
    // user sees every invalid field in one pass.
    const fiscalErrors = mustRequireFiscal(formData, editCustomer) ? validateFiscal(formData) : {}
    const billingEmailError = validateBillingEmail(formData.email, false)
    const diasPagoError = validateDiasPago(formData.dias_pago)
    const allErrors: Record<string, string> = {
      ...(billingEmailError ? { email: billingEmailError } : {}),
      ...(diasPagoError ? { dias_pago: diasPagoError } : {}),
      ...fiscalErrors,
      ...validateCollectionsContact(formData),
    }
    if (Object.keys(allErrors).length > 0) {
      for (const [field, message] of Object.entries(allErrors)) {
        form.setError(field as keyof CustomerFormData, { type: 'manual', message })
      }
      return
    }
    setFormLoading(true)
    try {
      if (editCustomer) {
        const { alegra, sheet } = await updateCustomer(editCustomer.id, formData as CustomerInsert)
        setData((prev) => prev.map((c) => c.id === editCustomer.id ? {
          ...c,
          ...formData,
          dias_pago: Number(formData.dias_pago),
          ...(alegra.status === 'created' || alegra.status === 'linked' ? { alegra_contact_id: alegra.contactId, alegra_sync_error: null } : {}),
          ...(alegra.status === 'error' ? { alegra_sync_error: alegra.error } : {}),
        } : c))
        alegraToast('Cliente actualizado', alegra)
        sheetSyncErrorToast(sheet)
      } else {
        const { alegra, sheet } = await createCustomer(formData as CustomerInsert)
        // Refrescar la tabla sin recargar la página: un reload borraba el
        // mensaje de éxito antes de que el usuario alcanzara a verlo.
        alegraToast(`Cliente "${formData.nombre_cliente}" creado`, alegra)
        sheetSyncErrorToast(sheet)
        try {
          setData(await getCustomers())
        } catch {
          // el cliente ya se creó; si falla el refresco, se verá al recargar
        }
      }
      setShowForm(false)
      setEditCustomer(null)
    } catch (e) {
      toast({ title: 'Error', description: (e as Error).message, variant: 'destructive' })
    } finally {
      setFormLoading(false)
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

  const hunters = vendedores.filter((v) => v.rol === 'Hunter')
  const tieneFactoraje = form.watch('tiene_factoraje')
  const watchedValues = form.watch()
  const esSAS = requiresAlegra(watchedValues)
  const fiscalErrors = Object.fromEntries(
    Object.entries(form.formState.errors).map(([k, v]) => [k, (v as { message?: string })?.message])
  )
  function handleFiscalChange(patch: Partial<CustomerFiscal>) {
    for (const [k, v] of Object.entries(patch)) {
      form.setValue(k as keyof CustomerFormData, (v ?? undefined) as never)
      form.clearErrors(k as keyof CustomerFormData)
    }
  }

  return (
    <div>
      <PageHeader
        title="Clientes"
        description={`${filtered.length} clientes`}
        actions={
          <div className="flex gap-2">
            <Button variant="outline" onClick={handleSyncAlegra} disabled={syncLoading}>
              {syncLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
              Sincronizar Alegra
            </Button>
            <Button onClick={() => {
              setEditCustomer(null)
              form.reset({
                tiene_factoraje: false,
                contacto_cobranza_nombre: '',
                contacto_cobranza_email: '',
                contacto_cobranza_celular: '',
              })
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

      <Dialog open={showForm} onOpenChange={setShowForm}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editCustomer ? 'Editar Cliente' : 'Nuevo Cliente'}</DialogTitle>
          </DialogHeader>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <FormField control={form.control} name="nombre_cliente" render={({ field }) => (
                  <FormItem><FormLabel>Nombre *</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="sociedad_cliente" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Sociedad</FormLabel>
                    <Select onValueChange={(val) => field.onChange(val === '__none__' ? '' : val)} defaultValue={field.value || '__none__'}>
                      <FormControl>
                        <SelectTrigger><SelectValue placeholder="Seleccionar sociedad" /></SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="__none__">Sin sociedad</SelectItem>
                        {SOCIEDADES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="pais" render={({ field }) => (
                  <FormItem><FormLabel>País{esSAS && TIPOS_EXT.includes(watchedValues.tipo_identificacion ?? '') ? ' *' : ''}</FormLabel><FormControl><Input {...field} value={field.value ?? ''} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="ciudad" render={({ field }) => (
                  <FormItem><FormLabel>Ciudad{esSAS ? ' *' : ''}</FormLabel><FormControl><Input {...field} value={field.value ?? ''} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="industria" render={({ field }) => (
                  <FormItem><FormLabel>Industria</FormLabel><FormControl><Input {...field} value={field.value ?? ''} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="kam_responsable" render={({ field }) => (
                  <FormItem>
                    <FormLabel>KAM Responsable</FormLabel>
                    <Select onValueChange={(val) => field.onChange(val === '__none__' ? '' : val)} defaultValue={field.value || '__none__'}>
                      <FormControl>
                        <SelectTrigger><SelectValue placeholder="Seleccionar KAM" /></SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="__none__">Sin KAM</SelectItem>
                        {vendedores.map((v) => <SelectItem key={v.id} value={v.nombre}>{v.nombre}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="plan_actual" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Plan Actual</FormLabel>
                    <Select onValueChange={(val) => field.onChange(val === '__none__' ? '' : val)} defaultValue={field.value || '__none__'}>
                      <FormControl>
                        <SelectTrigger><SelectValue placeholder="Seleccionar plan" /></SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="__none__">Sin plan</SelectItem>
                        {planes.map((p) => <SelectItem key={p.id} value={p.nombre}>{p.nombre}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="hunter_responsable" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Hunter responsable</FormLabel>
                    <Select onValueChange={(val) => field.onChange(val === '__none__' ? '' : val)} value={field.value || '__none__'}>
                      <FormControl>
                        <SelectTrigger><SelectValue placeholder="Seleccionar Hunter" /></SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="__none__">Sin Hunter</SelectItem>
                        {hunters.map((v) => <SelectItem key={v.id} value={v.nombre}>{v.nombre}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="dias_pago" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Días de pago *</FormLabel>
                    <FormControl>
                      <Input type="number" inputMode="numeric" placeholder="30" {...field} value={field.value ?? ''} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
              </div>
              {esSAS && (
                <AlegraFiscalFields
                  value={watchedValues}
                  onChange={handleFiscalChange}
                  errors={fiscalErrors}
                />
              )}
              {!esSAS && (
                <div className="rounded-lg border p-3 space-y-3">
                  <p className="text-sm font-medium">Datos de facturación (opcionales)</p>
                  <div className="grid grid-cols-2 gap-3">
                    <FormField control={form.control} name="tipo_identificacion" render={({ field }) => (
                      <FormItem>
                        <FormLabel>Tipo de identificación</FormLabel>
                        <Select onValueChange={(val) => field.onChange(val === '__none__' ? '' : val)} defaultValue={field.value || '__none__'}>
                          <FormControl>
                            <SelectTrigger><SelectValue placeholder="Seleccionar..." /></SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="__none__">Sin especificar</SelectItem>
                            {TIPOS_IDENTIFICACION.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="numero_identificacion" render={({ field }) => (
                      <FormItem><FormLabel>Identificación fiscal</FormLabel><FormControl><Input {...field} value={field.value ?? ''} /></FormControl><FormMessage /></FormItem>
                    )} />
                  </div>
                  <FormField control={form.control} name="email" render={({ field }) => (
                    <FormItem><FormLabel>Correo de factura electrónica</FormLabel><FormControl><Input type="email" {...field} value={field.value ?? ''} /></FormControl><FormMessage /></FormItem>
                  )} />
                </div>
              )}
              <div className="rounded-lg border border-blue-200 bg-blue-50/60 p-3 space-y-3">
                <div>
                  <p className="text-sm font-medium">Contacto de cobranza *</p>
                  <p className="text-xs text-muted-foreground">A quién se le cobra: siempre obligatorio.</p>
                </div>
                <FormField control={form.control} name="contacto_cobranza_nombre" render={({ field }) => (
                  <FormItem><FormLabel>Nombre completo *</FormLabel><FormControl><Input {...field} value={field.value ?? ''} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="contacto_cobranza_email" render={({ field }) => (
                  <FormItem><FormLabel>Correo de cobranza *</FormLabel><FormControl><Input type="email" {...field} value={field.value ?? ''} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="contacto_cobranza_celular" render={({ field, fieldState }) => (
                  <FormItem>
                    <FormLabel>Celular *</FormLabel>
                    <FormControl>
                      <PhoneWithDialCodeInput
                        value={field.value}
                        onChange={field.onChange}
                        defaultDialCode={defaultDialCodeForSociedad(watchedValues.sociedad_cliente)}
                        aria-invalid={!!fieldState.error}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
              </div>
              <FormField control={form.control} name="tiene_factoraje" render={({ field }) => (
                <FormItem className="flex items-center gap-3">
                  <FormControl><Checkbox checked={field.value} onCheckedChange={field.onChange} /></FormControl>
                  <FormLabel className="!mt-0">¿Tiene Factoraje?</FormLabel>
                </FormItem>
              )} />
              {tieneFactoraje && (
                <FormField control={form.control} name="comentarios_factoraje" render={({ field }) => (
                  <FormItem><FormLabel>Comentarios Factoraje</FormLabel><FormControl><Input {...field} value={field.value ?? ''} /></FormControl><FormMessage /></FormItem>
                )} />
              )}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setShowForm(false)}>Cancelar</Button>
                <Button type="submit" disabled={formLoading}>
                  {formLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {editCustomer ? 'Guardar' : 'Crear'}
                </Button>
              </div>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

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
