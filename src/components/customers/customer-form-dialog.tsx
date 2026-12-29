'use client'

import { useState, useEffect } from 'react'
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
import { Loader2 } from 'lucide-react'
import { Checkbox } from '@/components/ui/checkbox'
import { customerSchema, type CustomerFormData } from '@/lib/validations/customer.schema'
import { createCustomer, updateCustomer, type AlegraSyncResult } from '@/actions/customers.actions'
import type { ModelSyncResult } from '@/lib/customer-model-sync'
import { AlegraFiscalFields } from '@/components/customers/alegra-fiscal-fields'
import { requiresAlegra, mustRequireFiscal, validateFiscal, alegraResultMessage, TIPOS_ID_EXTRANJEROS as TIPOS_EXT, TIPOS_IDENTIFICACION, type CustomerFiscal } from '@/lib/alegra-fiscal'
import { validateCollectionsContact, validateBillingEmail } from '@/lib/customer-contact'
import { useToast } from '@/hooks/use-toast'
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

export interface CustomerSavedResult {
  /** Customer id (the new one on create, the edited one on update). */
  id: string
  created: boolean
  data: CustomerFormData
  alegra: AlegraSyncResult
  sheet: ModelSyncResult
}

interface CustomerFormDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Customer being edited; null to create a new one. */
  customer: Customer | null
  /** Initial values when creating (e.g. the sociedad picked in an invoice request). */
  defaults?: Partial<CustomerFormData>
  onSaved: (result: CustomerSavedResult) => void | Promise<void>
}

const EMPTY_NEW_CUSTOMER: Partial<CustomerFormData> = {
  tiene_factoraje: false,
  contacto_cobranza_nombre: '',
  contacto_cobranza_email: '',
  contacto_cobranza_celular: '',
}

function customerToFormValues(c: Customer): Partial<CustomerFormData> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const extra = c as any
  return {
    nombre_cliente: c.nombre_cliente,
    sociedad_cliente: c.sociedad_cliente ?? undefined,
    pais: c.pais ?? undefined,
    ciudad: c.ciudad ?? undefined,
    industria: c.industria ?? undefined,
    kam_responsable: c.kam_responsable ?? undefined,
    plan_actual: c.plan_actual ?? undefined,
    tiene_factoraje: c.tiene_factoraje,
    comentarios_factoraje: c.comentarios_factoraje ?? undefined,
    email: c.email ?? undefined,
    tipo_identificacion: c.tipo_identificacion ?? undefined,
    numero_identificacion: c.numero_identificacion ?? undefined,
    dv: c.dv ?? undefined,
    tipo_persona: c.tipo_persona ?? undefined,
    regimen: c.regimen ?? undefined,
    direccion: c.direccion ?? undefined,
    departamento: c.departamento ?? undefined,
    contacto_cobranza_nombre: extra.contacto_cobranza_nombre ?? '',
    contacto_cobranza_email: extra.contacto_cobranza_email ?? '',
    contacto_cobranza_celular: extra.contacto_cobranza_celular ?? '',
    hunter_responsable: c.hunter_responsable ?? '',
    dias_pago: c.dias_pago ?? undefined,
  }
}

/**
 * Create/edit customer form, shared by the Clientes page and the invoice
 * request ("¿Es cliente nuevo?", spec 006) so both create customers the same
 * way: app + Alegra (hackÜ SAS) + Customer List, with the same validations
 * and messages.
 */
export function CustomerFormDialog({ open, onOpenChange, customer, defaults, onSaved }: CustomerFormDialogProps) {
  const [formLoading, setFormLoading] = useState(false)
  const [vendedores, setVendedores] = useState<MasterListItem[]>([])
  const [planes, setPlanes] = useState<MasterListItem[]>([])
  const { toast } = useToast()

  const form = useForm<CustomerFormData>({
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    resolver: zodResolver(customerSchema) as any,
    defaultValues: { tiene_factoraje: false },
  })

  // Reset the form every time the dialog opens, from the edited customer or
  // from the create defaults.
  useEffect(() => {
    if (!open) return
    form.reset(customer ? customerToFormValues(customer) : { ...EMPTY_NEW_CUSTOMER, ...defaults })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, customer])

  // Load master lists
  useEffect(() => {
    if (!open) return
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
      }
    }
    loadLists()
  }, [open])

  function handleOpenChange(next: boolean) {
    if (formLoading) return
    onOpenChange(next)
  }

  function sheetSyncErrorToast(sheet: ModelSyncResult) {
    if (sheet.status !== 'error') return
    toast({
      title: 'Cliente guardado, pero no se pudo sincronizar con el modelo',
      description: sheet.error,
      variant: 'destructive',
    })
  }

  async function handleSubmit(formData: CustomerFormData) {
    // Collect fiscal, billing-email and collections errors together so the
    // user sees every invalid field in one pass.
    const fiscalErrors = mustRequireFiscal(formData, customer) ? validateFiscal(formData) : {}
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
      if (customer) {
        const { alegra, sheet } = await updateCustomer(customer.id, formData as CustomerInsert)
        toast(alegraResultMessage('Cliente actualizado', alegra))
        sheetSyncErrorToast(sheet)
        await onSaved({ id: customer.id, created: false, data: formData, alegra, sheet })
      } else {
        const { id, alegra, sheet } = await createCustomer(formData as CustomerInsert)
        toast(alegraResultMessage(`Cliente "${formData.nombre_cliente}" creado`, alegra))
        sheetSyncErrorToast(sheet)
        await onSaved({ id, created: true, data: formData, alegra, sheet })
      }
      onOpenChange(false)
    } catch (e) {
      toast({ title: 'Error', description: (e as Error).message, variant: 'destructive' })
    } finally {
      setFormLoading(false)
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
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{customer ? 'Editar Cliente' : 'Nuevo Cliente'}</DialogTitle>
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
                  <Select onValueChange={(val) => field.onChange(val === '__none__' ? '' : val)} value={field.value || '__none__'}>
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
                  <Select onValueChange={(val) => field.onChange(val === '__none__' ? '' : val)} value={field.value || '__none__'}>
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
                  <Select onValueChange={(val) => field.onChange(val === '__none__' ? '' : val)} value={field.value || '__none__'}>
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
                      <Select onValueChange={(val) => field.onChange(val === '__none__' ? '' : val)} value={field.value || '__none__'}>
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
                <FormItem>
                  <FormLabel>Correo de cobranza *</FormLabel>
                  <FormControl><Input type="text" inputMode="email" autoComplete="off" placeholder="ana@cliente.com, pagos@cliente.com" {...field} value={field.value ?? ''} /></FormControl>
                  <p className="text-xs text-muted-foreground">Puedes poner varios, separados por coma.</p>
                  <FormMessage />
                </FormItem>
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
              <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>Cancelar</Button>
              <Button type="submit" disabled={formLoading}>
                {formLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {customer ? 'Guardar' : 'Crear'}
              </Button>
            </div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>  )
}
