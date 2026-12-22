// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any */
'use client'

import { useState, useEffect, useRef } from 'react'
import { useForm, useFieldArray } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import {
  alegraInvoiceRequestSchema,
  type AlegraInvoiceRequestFormData,
  type AlegraInvoiceItem,
} from '@/lib/validations/alegra-invoice.schema'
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Separator } from '@/components/ui/separator'
import { Checkbox } from '@/components/ui/checkbox'
import { Loader2, Plus, Trash2, Search } from 'lucide-react'
import { SOCIEDADES, MONEDAS, SOCIEDAD_CURRENCY_MAP } from '@/lib/constants'
import { convertToUSDClient } from '@/lib/currency-client'
import { useToast } from '@/hooks/use-toast'
import {
  getAlegraContacts,
  getLocalClients,
  createAlegraInvoiceDraft,
  createAlegraRemission,
  createAlegraInvoiceRequest,
  uploadOCFile,
  sendDiferidoToSheets,
  sendSlackNewRequestNotification,
} from '@/actions/alegra.actions'
import { getCustomerBillingEmail, applyBillingEmailChange } from '@/actions/customers.actions'
import { validateBillingEmail } from '@/lib/customer-contact'
import { shouldSendRequestToAlegra, isRealAlegraContactId } from '@/lib/alegra-request-routing'
import { CustomerFormDialog, type CustomerSavedResult } from '@/components/customers/customer-form-dialog'
import { getVendedores, getAliados, getPlanes } from '@/actions/master-lists.actions'
// eslint-disable-next-line @typescript-eslint/no-unused-vars
import { getActiveItems } from '@/actions/item-commission-config.actions'
import { createRecurringTemplate } from '@/actions/recurring-invoices.actions'
import { createStripePaymentLink } from '@/actions/stripe.actions'
// eslint-disable-next-line @typescript-eslint/no-unused-vars
import { addParticipant as addParticipantAction } from '@/actions/commissions.actions'
import { calculateItemCommissions } from '@/actions/item-commissions.actions'
import { CommissionParticipantsEditor } from '@/components/comisiones/commission-participants-editor'
import { ItemSearchSelect } from '@/components/shared/item-search-select'

interface AlegraInvoiceRequestFormProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSuccess?: () => void
  userEmail: string
  userName: string
}

export function AlegraInvoiceRequestForm({
  open,
  onOpenChange,
  onSuccess,
  userEmail,
  userName,
}: AlegraInvoiceRequestFormProps) {
  const { toast } = useToast()
  const [submitting, setSubmitting] = useState(false)

  // Client search state
  const [clientSearch, setClientSearch] = useState('')
  const [clients, setClients] = useState<any[]>([])
  const [clientsLoading, setClientsLoading] = useState(false)
  const [showClientResults, setShowClientResults] = useState(false)

  // Items catalog (pre-loaded)
  const [availableItems, setAvailableItems] = useState<any[]>([])
  const [itemsLoaded, setItemsLoaded] = useState(false)

  // Exchange rate
  const [exchangeRateInfo, setExchangeRateInfo] = useState<string>('')
  const [totalUSD, setTotalUSD] = useState<number | null>(null)

  // Vendedores & Aliados
  const [vendedores, setVendedores] = useState<any[]>([])
  const [aliados, setAliados] = useState<any[]>([])
  const [selectedVendedorNombre, setSelectedVendedorNombre] = useState('')
  const [selectedAliado, setSelectedAliado] = useState<any>(null)

  // OC file
  const [ocFile, setOcFile] = useState<File | null>(null)

  // Ref to suppress client search after selection
  const clientJustSelectedRef = useRef(false)

  // Billing email preloaded on client selection (spec 005, US3): compared at
  // submit time (trim + lowercase) to detect whether the user changed it.
  const precargadoCorreoRef = useRef('')
  // Ignores a billing-email preload that resolves after another client was picked.
  const billingEmailLookupRef = useRef(0)

  // Tipo de documento Alegra
  const [tipoDocumento, setTipoDocumento] = useState<'factura' | 'orden_servicio'>('factura')

  // Cliente nuevo state
  const [esClienteNuevo, setEsClienteNuevo] = useState(false)
  const [nombreClienteNuevo, setNombreClienteNuevo] = useState('')
  // "¿Es cliente nuevo?" opens the Clientes form (spec 006); the request uses
  // the customer created there.
  const [showNewCustomerDialog, setShowNewCustomerDialog] = useState(false)

  // Commission participants state
  const [commissionParticipants, setCommissionParticipants] = useState<Array<{ beneficiario_nombre: string; rol: string; porcentaje: number }>>([])

  // Recurrente state
  const [esRecurrente, setEsRecurrente] = useState(false)
  const [diaRecurrencia, setDiaRecurrencia] = useState<number>(1)
  const [diasVencimiento, setDiasVencimiento] = useState<number>(30)

  // Link de cobro Stripe
  const [generarLinkPago, setGenerarLinkPago] = useState(false)

  // Diferido (installment) state - local only, not sent to Alegra
  const [esDiferido, setEsDiferido] = useState(false)
  const [numeroCuotas, setNumeroCuotas] = useState<number>(1)
  const [cuotas, setCuotas] = useState<Array<{ mes: string; monto: number }>>([])

  // Item commission preview
  const [itemCommissionPreview, setItemCommissionPreview] = useState<Array<any>>([])

  // Item nuevo requires observaciones
  const [hasItemNuevo, setHasItemNuevo] = useState(false)

  // Origen del negocio para cliente nuevo. La tasa (20/25, +bump 6m; one-time
  // 10/15) la resuelve el servidor a partir de estas flags — nunca se teclea a
  // mano (FR-015). Ver specs/001-comisiones-por-origen.
  const [canalOrigen, setCanalOrigen] = useState<'hacku' | 'hunter' | ''>('')
  const [mesesFacturados, setMesesFacturados] = useState<number | ''>('')

  // Load vendedores, aliados, items, and planes on mount
  useEffect(() => {
    getVendedores().then((data) => setVendedores(data || [])).catch(console.error)
    getAliados().then((data) => setAliados(data || [])).catch(console.error)
    getPlanes().then((planes) => {
      const mappedPlanes = (planes || []).map((p: any) => ({
        id: `plan_${p.id}`,
        name: p.nombre,
        moneda: '',
        precio_default: 0,
        alegra_item_id: p.alegra_item_id || null,
        commission_ranges: (p.plan_commission_ranges || []).map((r: any) => ({
          precio_desde: r.precio_desde,
          precio_hasta: r.precio_hasta,
          porcentaje_comision: r.porcentaje_comision,
          moneda: r.moneda || 'COP',
        })),
        // Default para el selector "Tipo de negocio" por ítem (spec 002):
        // derivado de la frecuencia del plan, editable por el usuario.
        tipo_negocio_default: p.frecuencia_recurrencia === 'one-time' ? 'one_time' : 'recurrente',
        _type: 'plan',
      }))
      setAvailableItems([
        { id: '__nuevo__', name: '+ Item nuevo (detallar en observaciones)', moneda: '', precio_default: 0, commission_ranges: [], _type: 'special' },
        ...mappedPlanes,
      ])
      setItemsLoaded(true)
    }).catch(console.error)
  }, [])

  const form = useForm<AlegraInvoiceRequestFormData>({
    resolver: zodResolver(alegraInvoiceRequestSchema),
    defaultValues: {
      alegra_client_id: '',
      alegra_client_name: '',
      sociedad: SOCIEDADES[0],
      moneda: 'COP',
      fecha_emision: new Date().toISOString().split('T')[0],
      fecha_vencimiento: '',
      observaciones: '',
      anotaciones: 'Por favor pagar a la cuenta de ahorros Bancolombia N°24599671591',
      items: [],
      solicitante_email: userEmail,
      solicitante_nombre: userName,
      oc_numero: '',
      correo_factura: '',
    },
  })

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: 'items',
  })

  const watchedItems = form.watch('items')
  const watchedMoneda = form.watch('moneda')
  const watchedFechaEmision = form.watch('fecha_emision')
  const watchedSociedad = form.watch('sociedad')
  const watchedClientId = form.watch('alegra_client_id')
  const isSAS = watchedSociedad === 'hackÜ SAS'
  // A new customer only goes to Alegra once it has a real Alegra contact; an
  // existing hackÜ SAS client always shows the Alegra options (spec 006, FR-009).
  const showAlegraOptions =
    isSAS && !generarLinkPago && (!esClienteNuevo || isRealAlegraContactId(watchedClientId))

  // Debounced client search
  useEffect(() => {
    if (clientJustSelectedRef.current) {
      clientJustSelectedRef.current = false
      return
    }
    const timer = setTimeout(async () => {
      if (clientSearch.length >= 2) {
        setClientsLoading(true)
        try {
          if (isSAS) {
            const result = await getAlegraContacts(clientSearch)
            setClients(result.data || result || [])
          } else {
            const result = await getLocalClients(watchedSociedad, clientSearch)
            setClients(result || [])
          }
          setShowClientResults(true)
        } catch (e) {
          console.error(e)
        } finally {
          setClientsLoading(false)
        }
      } else {
        setClients([])
        setShowClientResults(false)
      }
    }, 300)
    return () => clearTimeout(timer)
  }, [clientSearch, isSAS, watchedSociedad])

  // Reset client and auto-set currency when sociedad changes
  useEffect(() => {
    form.setValue('alegra_client_id', '')
    billingEmailLookupRef.current++
    form.setValue('correo_factura', '')
    precargadoCorreoRef.current = ''
    form.setValue('alegra_client_name', '')
    form.setValue('correo_factura', '')
    precargadoCorreoRef.current = ''
    setClientSearch('')
    setClients([])
    setShowClientResults(false)
    setEsClienteNuevo(false)
    setNombreClienteNuevo('')
    const defaultCurrency = SOCIEDAD_CURRENCY_MAP[watchedSociedad as keyof typeof SOCIEDAD_CURRENCY_MAP]
    if (defaultCurrency) {
      form.setValue('moneda', defaultCurrency)
    }
  }, [watchedSociedad])


  // Calculate totals
  const calculateSubtotal = (item: AlegraInvoiceItem) => {
    const base = (item.quantity || 0) * (item.price || 0)
    const discount = item.discount || 0
    return base * (1 - discount / 100)
  }

  const grandTotal = (watchedItems || []).reduce(
    (acc, item) => acc + calculateSubtotal(item),
    0
  )

  // Convert to USD when moneda or total changes.
  // `cancelled` descarta respuestas de totales intermedios (p. ej. mientras se
  // escribe el precio): sin esto una respuesta vieja que llega tarde pisaba el
  // USD del total final y se guardaba/mandaba a Slack un total_usd erróneo.
  useEffect(() => {
    let cancelled = false
    async function convert() {
      if (watchedMoneda && watchedMoneda !== 'USD' && grandTotal > 0) {
        try {
          const result = await convertToUSDClient(
            grandTotal,
            watchedMoneda,
            watchedFechaEmision || undefined
          )
          if (cancelled) return
          setTotalUSD(result.amountUSD)
          setExchangeRateInfo(`Tasa: 1 USD = ${result.rate} ${watchedMoneda} (${result.source})`)
        } catch {
          if (cancelled) return
          setTotalUSD(null)
          setExchangeRateInfo('')
        }
      } else if (watchedMoneda === 'USD') {
        setTotalUSD(grandTotal)
        setExchangeRateInfo('')
      }
    }
    convert()
    return () => { cancelled = true }
  }, [grandTotal, watchedMoneda, watchedFechaEmision])

  // Auto-calculate installments when diferido params change
  useEffect(() => {
    if (!esDiferido || numeroCuotas <= 0 || grandTotal <= 0) {
      setCuotas([])
      return
    }
    const montoPorCuota = Math.round((grandTotal / numeroCuotas) * 100) / 100
    const fechaBase = form.getValues('fecha_emision')
      ? new Date(form.getValues('fecha_emision') + 'T00:00:00')
      : new Date()

    const nuevasCuotas = Array.from({ length: numeroCuotas }, (_, i) => {
      const fecha = new Date(fechaBase)
      fecha.setMonth(fecha.getMonth() + i)
      const mesNombre = fecha.toLocaleDateString('es-CO', { month: 'long', year: 'numeric' })
      return {
        mes: mesNombre.charAt(0).toUpperCase() + mesNombre.slice(1),
        monto: i === numeroCuotas - 1
          ? Math.round((grandTotal - montoPorCuota * (numeroCuotas - 1)) * 100) / 100
          : montoPorCuota,
      }
    })
    setCuotas(nuevasCuotas)
  }, [esDiferido, numeroCuotas, grandTotal])

  // Auto-calculate item commissions preview
  useEffect(() => {
    const validParticipants = commissionParticipants.filter(p => p.beneficiario_nombre && p.porcentaje > 0)
    const validItems = (watchedItems || []).filter((item: any) => item.alegra_item_id && item.price > 0)

    if (validParticipants.length === 0 || validItems.length === 0) {
      setItemCommissionPreview([])
      return
    }

    const itemsWithRanges = validItems.map((item: any) => {
      const catalogItem = availableItems.find((ai: any) => String(ai.id) === String(item.alegra_item_id))
      return {
        alegra_item_id: item.alegra_item_id,
        name: item.name || catalogItem?.name || '',
        price: item.price,
        quantity: item.quantity || 1,
        discount: item.discount || 0,
        costo_directo: item.costo_directo || 0,
        moneda: catalogItem?.moneda || watchedMoneda,
        commission_ranges: catalogItem?.commission_ranges || [],
        // Tipo de negocio por ítem (spec 002): manda el valor del form; si no
        // hay, el default del catálogo. El motor server-side decide la tasa.
        tipo_negocio: item.tipo_negocio || catalogItem?.tipo_negocio_default || 'recurrente',
        proyecto_corto_hunter: !!item.proyecto_corto_hunter,
      }
    })

    calculateItemCommissions({
      items: itemsWithRanges,
      participants: validParticipants,
      totalUSD: totalUSD,
      grandTotal: grandTotal,
      moneda: watchedMoneda,
      // Origen del negocio: cuando es cliente nuevo, la tasa la resuelve el motor
      // por canal (hackÜ 20% / Hunter 25%, +bump 6m) en vez de los rangos.
      es_cliente_nuevo: esClienteNuevo,
      canal_origen: esClienteNuevo && (canalOrigen === 'hacku' || canalOrigen === 'hunter') ? canalOrigen : null,
      meses_facturados: esClienteNuevo && mesesFacturados !== '' ? Number(mesesFacturados) : null,
    }).then(setItemCommissionPreview).catch(console.error)
  }, [watchedItems, commissionParticipants, totalUSD, grandTotal, watchedMoneda, availableItems, esClienteNuevo, canalOrigen, mesesFacturados])

  // Auto-add vendedor as participant (the "owner" of the invoice)
  // % comes from plan ranges - shown as default, commission calculation uses ranges per item
  useEffect(() => {
    if (selectedVendedorNombre && commissionParticipants.length === 0) {
      setCommissionParticipants([{ beneficiario_nombre: selectedVendedorNombre, rol: 'closer', porcentaje: 100 }])
    }
  }, [selectedVendedorNombre])

  // Sociedades sin Alegra (LLC/MEX…): permitir facturar a un nombre escrito a mano
  // que aún no existe en facturas de ingreso ni solicitudes, sin marcarlo como
  // "cliente nuevo" (que implica canal de origen/comisión de cliente nuevo).
  const trimmedClientSearch = clientSearch.trim()
  const canUseFreeClientName =
    !isSAS &&
    !clientsLoading &&
    trimmedClientSearch.length >= 2 &&
    !clients.some((c: any) => String(c.name).trim().toLowerCase() === trimmedClientSearch.toLowerCase())

  async function handleSelectClient(client: any) {
    form.setValue('alegra_client_id', String(client.id))
    form.setValue('alegra_client_name', client.name)
    clientJustSelectedRef.current = true
    setClientSearch(client.name)
    setShowClientResults(false)
    setClients([])

    // Preload the billing email (spec 005, US3/FR-007): from the Alegra
    // contact search result for hackÜ SAS, falling back to the linked app
    // customer; by app customer name for other sociedades.
    form.setValue('correo_factura', '')
    precargadoCorreoRef.current = ''
    const lookupId = ++billingEmailLookupRef.current
    const isRealClient = client.id && client.id !== 'manual' && client.id !== 'nuevo'
    try {
      let email = ''
      if (isSAS) {
        email = client.email || ''
        if (!email && isRealClient) {
          email = await getCustomerBillingEmail({ alegraContactId: String(client.id) })
        }
      } else {
        email = await getCustomerBillingEmail({ name: client.name })
      }
      // Stale: another client was picked, or the user already typed an email.
      if (lookupId !== billingEmailLookupRef.current || form.getValues('correo_factura')) return
      form.setValue('correo_factura', email)
      precargadoCorreoRef.current = email
    } catch (e) {
      console.error('[BillingEmail] preload failed:', e)
    }
  }

  function clearSelectedClient() {
    billingEmailLookupRef.current++
    form.setValue('alegra_client_id', '')
    form.setValue('alegra_client_name', '')
    form.setValue('correo_factura', '')
    precargadoCorreoRef.current = ''
    setClientSearch('')
    setNombreClienteNuevo('')
  }

  function handleClienteNuevoChange(checked: boolean) {
    clearSelectedClient()
    setEsClienteNuevo(checked)
    setShowNewCustomerDialog(checked)
  }

  // Closing the Clientes form without creating the customer leaves the
  // request as it was: no client and "¿Es cliente nuevo?" unchecked (FR-004).
  function handleNewCustomerDialogChange(open: boolean) {
    setShowNewCustomerDialog(open)
    // Read from the form, not state: on save the dialog closes in the same
    // tick the customer is set, before the state update re-renders.
    if (!open && !form.getValues('alegra_client_name')) setEsClienteNuevo(false)
  }

  // The customer was created through the Clientes flow (app + Alegra for
  // hackÜ SAS + Customer List): the request now points to it (FR-003). Without
  // an Alegra contact the id stays 'nuevo', so the request is not sent to Alegra.
  function handleNewCustomerSaved(result: CustomerSavedResult) {
    const nombre = result.data.nombre_cliente.trim()
    const hasAlegraContact = result.alegra.status === 'created' || result.alegra.status === 'linked'
    form.setValue('alegra_client_id', hasAlegraContact ? result.alegra.contactId : 'nuevo')
    form.setValue('alegra_client_name', nombre)
    const email = result.data.email?.trim() ?? ''
    form.setValue('correo_factura', email)
    precargadoCorreoRef.current = email
    setNombreClienteNuevo(nombre)
  }

  function handleSelectItem(index: number, itemId: string) {
    const item = availableItems.find((i: any) => String(i.id) === itemId)
    if (!item) return
    form.setValue(`items.${index}.alegra_item_id`, String(item.id))
    form.setValue(`items.${index}.name`, item.name)
    form.setValue(`items.${index}.description`, item.description || '')
    // Use default price from config if available
    const defaultPrice = item.precio_default || item.price?.[0]?.price || item.price || 0
    form.setValue(`items.${index}.price`, defaultPrice)
    // Default del tipo de negocio derivado del catálogo (spec 002), editable.
    form.setValue(`items.${index}.tipo_negocio`, item.tipo_negocio_default || 'recurrente')

    // Track if any item is "nuevo"
    const allItems = form.getValues('items') || []
    allItems[index] = { ...allItems[index], alegra_item_id: String(item.id) }
    setHasItemNuevo(allItems.some((i: any) => i.alegra_item_id === '__nuevo__'))
  }

  function handleAddItem() {
    append({
      alegra_item_id: '',
      name: '',
      description: '',
      quantity: 1,
      price: 0,
      discount: 0,
      tax: [],
    })
  }

  async function handleSubmit(data: AlegraInvoiceRequestFormData) {
    // shouldSendToAlegra determines whether correo_factura is mandatory (FR-010) and
    // whether a draft/remission gets created in Alegra — computed once, reused below.
    const isHackuSAS = data.sociedad === 'hackÜ SAS'
    const shouldSendToAlegra = shouldSendRequestToAlegra({
      sociedad: data.sociedad,
      generarLinkPago,
      alegraClientId: data.alegra_client_id,
    })

    // A new customer must be created in Clientes before the request (spec 006).
    if (esClienteNuevo && !nombreClienteNuevo) {
      toast({
        title: 'Falta crear el cliente nuevo',
        description: 'Usa «Crear cliente» para registrarlo antes de enviar la solicitud.',
        variant: 'destructive',
      })
      return
    }

    // Validate the billing email (spec 005, FR-010/US3-AC4/AC5).
    const correoFacturaError = validateBillingEmail(data.correo_factura, shouldSendToAlegra)
    if (correoFacturaError) {
      form.setError('correo_factura', { type: 'manual', message: correoFacturaError })
      toast({
        title: 'Correo de factura electrónica',
        description: correoFacturaError,
        variant: 'destructive',
      })
      return
    }

    // Validate: if "item nuevo" is selected, observaciones is required
    if (hasItemNuevo && (!data.observaciones || data.observaciones.trim().length < 10)) {
      toast({
        title: 'Observaciones requeridas',
        description: 'Cuando seleccionas "Item nuevo", debes detallar los items en las observaciones (mínimo 10 caracteres).',
        variant: 'destructive',
      })
      return
    }

    // Validate: cliente nuevo requires a canal de origen (decides the 20/25% rate).
    if (esClienteNuevo && canalOrigen !== 'hacku' && canalOrigen !== 'hunter') {
      toast({
        title: 'Canal de origen requerido',
        description: 'Para un cliente nuevo, selecciona si el negocio fue traído por hackÜ (20%) o por el Hunter (25%).',
        variant: 'destructive',
      })
      return
    }

    // Validate: los shares de reparto de comisión deben sumar 100% (spec 003).
    const validParticipants = commissionParticipants.filter(p => p.beneficiario_nombre && p.porcentaje > 0)
    if (validParticipants.length > 0) {
      const sumaShares = validParticipants.reduce((acc, p) => acc + (p.porcentaje || 0), 0)
      if (Math.abs(sumaShares - 100) >= 0.01) {
        toast({
          title: 'El reparto de comisiones debe sumar 100%',
          description: `Los porcentajes de los participantes suman ${sumaShares}%. Ajústalos para que repartan el 100% de la comisión.`,
          variant: 'destructive',
        })
        return
      }
    }

    // Billing-email change (spec 005, US3-AC6/7, FR-009): applied BEFORE anything
    // else is created. For hackÜ SAS going to Alegra, this updates the Alegra
    // contact first; if that fails, abort the whole submit (nothing is created,
    // the form stays intact so the user can retry).
    // Lock the submit button before the first network call: a second click
    // while Alegra is answering must not start a second submit.
    setSubmitting(true)
    const normalizedPrecargado = precargadoCorreoRef.current.trim().toLowerCase()
    const normalizedCorreo = (data.correo_factura ?? '').trim().toLowerCase()
    if (normalizedCorreo && normalizedCorreo !== normalizedPrecargado) {
      try {
        await applyBillingEmailChange({
          sociedad: data.sociedad,
          alegraContactId: isHackuSAS ? data.alegra_client_id : undefined,
          clientName: data.alegra_client_name,
          email: data.correo_factura as string,
        })
      } catch (e: any) {
        toast({
          title: 'No se pudo actualizar el correo en Alegra',
          description: e?.message || 'Error al actualizar el contacto en Alegra. Intenta de nuevo.',
          variant: 'destructive',
        })
        setSubmitting(false)
        return
      }
    }

    try {
      // 1. Upload OC file if present
      let ocUrl: string | undefined
      if (ocFile) {
        const fd = new FormData()
        fd.append('file', ocFile)
        const uploadResult = await uploadOCFile(fd)
        // uploadOCFile returns the public URL string directly
        ocUrl = typeof uploadResult === 'string' ? uploadResult : uploadResult?.publicUrl || uploadResult?.url || undefined
      }

      // 2. Only create draft in Alegra for hackÜ SAS and non-new clients
      let alegraInvoiceId: string | null = null

      let alegraError = ''
      let slackWarning = ''
      if (shouldSendToAlegra) {
        try {
          let currencyPayload: { code: string; exchangeRate: string } | undefined
          if (data.moneda !== 'COP') {
            const { rate } = await convertToUSDClient(1, 'COP', data.fecha_emision)
            currencyPayload = { code: data.moneda, exchangeRate: String(rate) }
          }

          // Build Alegra items — resolve plan's alegra_item_id if configured
          const alegraItems = data.items
            .filter((item) => item.alegra_item_id && item.alegra_item_id !== '__nuevo__')
            .map((item) => {
              let alegraId = item.alegra_item_id
              // If it's a plan, look up the plan's alegra_item_id
              if (alegraId.startsWith('plan_')) {
                const planItem = availableItems.find((ai: any) => ai.id === alegraId)
                alegraId = planItem?.alegra_item_id || null
              }
              if (!alegraId || isNaN(Number(alegraId))) return null
              return {
                id: Number(alegraId),
                price: item.price,
                quantity: item.quantity,
                description: item.description || item.name || undefined,
                discount: item.discount || 0,
              }
            })
            .filter(Boolean)

          // Skip Alegra if no valid Alegra items (all are plans/nuevo)
          if (alegraItems.length === 0) {
            alegraError = 'Items son planes internos — no se envió a Alegra'
          } else if (tipoDocumento === 'orden_servicio') {
            const remissionResult = await createAlegraRemission({
              clientId: data.alegra_client_id,
              date: data.fecha_emision,
              dueDate: data.fecha_vencimiento,
              items: alegraItems,
              documentName: 'serviceOrder',
              currency: currencyPayload,
              observations: data.observaciones || undefined,
              anotation: data.anotaciones || undefined,
              purchaseOrderNumber: data.oc_numero || undefined,
            })
            if (remissionResult.success) {
              alegraInvoiceId = String(remissionResult.data?.id ?? '') || null
            } else {
              alegraError = remissionResult.error || 'Error en Alegra'
            }
          } else {
            const draftResult = await createAlegraInvoiceDraft({
              clientId: data.alegra_client_id,
              date: data.fecha_emision,
              dueDate: data.fecha_vencimiento,
              items: alegraItems,
              currency: currencyPayload,
              observations: data.observaciones || undefined,
              anotation: data.anotaciones || undefined,
              purchaseOrderNumber: data.oc_numero || undefined,
            })
            if (draftResult.success) {
              alegraInvoiceId = String(draftResult.data?.id ?? '') || null
            } else {
              alegraError = draftResult.error || 'Error en Alegra'
            }
          }
        } catch (alegraErr: any) {
          console.error('[Alegra] Unexpected error:', alegraErr)
          alegraError = alegraErr?.message || 'Error inesperado en Alegra'
        }
      }

      // Append diferido info to observaciones if applicable
      let finalObservaciones = data.observaciones || ''
      if (alegraError) {
        finalObservaciones += `\n\n⚠️ Error al crear en Alegra: ${alegraError}`
      }
      if (esDiferido && cuotas.length > 0) {
        const cuotasText = cuotas.map(c => `${c.mes}: ${new Intl.NumberFormat('es-CO').format(c.monto)}`).join(' | ')
        finalObservaciones += `\n\nPago diferido en ${numeroCuotas} cuotas: ${cuotasText}`
      }

      // Append recurrente info to observaciones
      if (esRecurrente) {
        finalObservaciones += `\n\n[Recurrente: día ${diaRecurrencia} de cada mes, vencimiento +${diasVencimiento} días]`
      }

      // Append commission info to observaciones using item commission preview (real % from plan ranges)
      if (itemCommissionPreview.length > 0) {
        const comLines = itemCommissionPreview.map((c: any) =>
          `${c.beneficiario_nombre} (${c.rol}) — ${c.item_nombre}: ${c.porcentaje}% = ${new Intl.NumberFormat('es-CO').format(c.monto_comision_local || c.monto_comision)} ${data.moneda}`
        )
        const totalComLocal = itemCommissionPreview.reduce((s: number, c: any) => s + (c.monto_comision_local || c.monto_comision || 0), 0)
        finalObservaciones += `\n\nComisiones:\n${comLines.join('\n')}\nTotal: ${new Intl.NumberFormat('es-CO').format(totalComLocal)} ${data.moneda}`
      } else if (commissionParticipants.length > 0 && grandTotal > 0) {
        // Fallback if no item preview
        const comText = commissionParticipants
          .filter(p => p.beneficiario_nombre && p.porcentaje > 0)
          .map(p => `${p.beneficiario_nombre} (${p.rol}): ${p.porcentaje}%`)
          .join(' | ')
        finalObservaciones += `\n\nComisiones: ${comText}`
      }

      // 3. Save in our DB
      await createAlegraInvoiceRequest({
        alegra_invoice_id: alegraInvoiceId,
        alegra_client_id: data.alegra_client_id,
        alegra_client_name: data.alegra_client_name,
        sociedad: data.sociedad,
        moneda: data.moneda,
        fecha_emision: data.fecha_emision,
        fecha_vencimiento: data.fecha_vencimiento,
        observaciones: finalObservaciones || null,
        anotaciones: data.anotaciones || null,
        items: data.items as any,
        subtotal: grandTotal,
        impuestos: 0,
        total: grandTotal,
        total_usd: totalUSD || null,
        solicitante_email: data.solicitante_email,
        solicitante_nombre: data.solicitante_nombre,
        oc_numero: data.oc_numero || null,
        oc_url: ocUrl || null,
        vendedor_nombre: selectedVendedorNombre || null,
        status: shouldSendToAlegra ? 'borrador' : 'pendiente_aprobacion',
        // Origen del negocio (migración 046) — se propaga al flujo de income invoice
        es_cliente_nuevo: esClienteNuevo,
        canal_origen: esClienteNuevo && (canalOrigen === 'hacku' || canalOrigen === 'hunter') ? canalOrigen : null,
        meses_facturados: esClienteNuevo && mesesFacturados !== '' ? Number(mesesFacturados) : null,
        correo_factura: data.correo_factura || null,
      })

      // Save razón social → hackÜ cliente mapping (if cliente nuevo)
      if (esClienteNuevo && data.alegra_client_name && nombreClienteNuevo) {
        import('@/actions/client-mapping.actions').then(({ saveClientMapping }) =>
          saveClientMapping(data.alegra_client_name, nombreClienteNuevo).catch(console.error)
        )
      }

      // NOTE: Solicitud is INFORMATIVE only — commissions are NOT created here.
      // Commissions are created when the invoice is registered in Facturas de Ingreso.

      // Save recurring template if applicable
      if (esRecurrente) {
        await createRecurringTemplate({
          alegra_client_id: data.alegra_client_id || undefined,
          alegra_client_name: data.alegra_client_name,
          sociedad: data.sociedad,
          moneda: data.moneda,
          dia_recurrencia: diaRecurrencia,
          dias_vencimiento: diasVencimiento,
          observaciones: data.observaciones || undefined,
          anotaciones: data.anotaciones || undefined,
          items: data.items as any,
          total: grandTotal,
          total_usd: totalUSD || null,
          solicitante_email: data.solicitante_email,
          solicitante_nombre: data.solicitante_nombre,
          vendedor_nombre: selectedVendedorNombre || undefined,
          oc_numero: data.oc_numero || undefined,
          porcentaje_comision: commissionParticipants.reduce((sum, p) => sum + (p.porcentaje || 0), 0),
          tipo_documento: tipoDocumento,
        }).catch(console.error)
      }

      // Generate Stripe payment link if requested
      let stripePaymentUrl = ''
      if (generarLinkPago && grandTotal > 0) {
        const stripeResult = await createStripePaymentLink({
          clientName: data.alegra_client_name,
          description: `Factura ${data.alegra_client_name} - ${data.sociedad}`,
          amount: grandTotal,
          currency: data.moneda,
          sociedad: data.sociedad,
          invoiceNumber: alegraInvoiceId || undefined,
        })
        if (stripeResult.success && stripeResult.paymentUrl) {
          stripePaymentUrl = stripeResult.paymentUrl
          // Auto-create 2% link de pago commission
          if (selectedVendedorNombre) {
            import('@/actions/recurring-commissions.actions').then(({ createLinkPagoCommission }) =>
              createLinkPagoCommission({
                vendedor_nombre: selectedVendedorNombre,
                monto_base_usd: totalUSD || grandTotal,
                sociedad: data.sociedad,
                cliente_nombre: data.alegra_client_name,
              }).catch(console.error)
            )
          }
        } else {
          alegraError = `Stripe: ${stripeResult.error || 'No se generó el link'}`
        }
      }

      // 4. Send to Google Sheets Income Segmentation (always)
      {
        let cuotasToSend: Array<{ mes: string; monto: number; monto_usd?: number }>

        if (esDiferido && cuotas.length > 0) {
          // Diferido: send each installment as a row
          cuotasToSend = cuotas.map((c) => ({
            mes: c.mes,
            monto: c.monto,
            monto_usd: watchedMoneda !== 'USD' && totalUSD && grandTotal > 0
              ? Math.round((c.monto / grandTotal) * totalUSD * 100) / 100
              : c.monto,
          }))
        } else {
          // No diferido: send as 1 single row with the full total
          const fechaBase = new Date(data.fecha_emision + 'T00:00:00')
          const mesNombre = fechaBase.toLocaleDateString('es-CO', { month: 'long', year: 'numeric' })
          cuotasToSend = [{
            mes: mesNombre.charAt(0).toUpperCase() + mesNombre.slice(1),
            monto: grandTotal,
            monto_usd: totalUSD ?? (watchedMoneda === 'USD' ? grandTotal : undefined),
          }]
        }

        // Fire and forget
        sendDiferidoToSheets({
          client_name: data.alegra_client_name,
          sociedad: data.sociedad,
          vendedor: selectedVendedorNombre || data.solicitante_nombre,
          fecha_emision: data.fecha_emision,
          numero_factura: alegraInvoiceId ? String(alegraInvoiceId) : undefined,
          cuotas: cuotasToSend,
        }).catch(console.error)
      }

      // 5. Send Slack notification (awaited to ensure it completes)
      try {
        const slackResult = await sendSlackNewRequestNotification({
          client_name: data.alegra_client_name,
          sociedad: data.sociedad,
          moneda: data.moneda,
          total: grandTotal,
          total_usd: totalUSD,
          vendedor: selectedVendedorNombre || '',
          solicitante: data.solicitante_nombre,
          fecha_emision: data.fecha_emision,
          es_cliente_nuevo: esClienteNuevo,
          es_diferido: esDiferido,
          num_cuotas: esDiferido ? numeroCuotas : undefined,
          stripe_payment_url: stripePaymentUrl || undefined,
        })
        // sendSlackNewRequestNotification nunca lanza (siempre resuelve un objeto),
        // pero puede indicar el fallo con { ok: false, error } — sin esto quedaba
        // invisible: la solicitud se guardaba bien y nadie se enteraba de que el
        // aviso de Slack no había salido.
        if (!slackResult || slackResult.ok === false) {
          slackWarning = slackResult?.error || 'Error desconocido al notificar a Slack'
        }
      } catch (slackErr: any) {
        console.error('[Slack] Failed:', slackErr)
        slackWarning = slackErr?.message || 'Error inesperado al notificar a Slack'
      }

      const hasWarning = alegraError || slackWarning
      const warningParts = [
        alegraError && `Alegra falló: ${alegraError.substring(0, 100)}`,
        slackWarning && `Slack falló: ${slackWarning.substring(0, 100)}`,
      ].filter(Boolean)

      toast({
        title: hasWarning ? 'Solicitud creada (con advertencia)' : 'Solicitud creada',
        description: hasWarning
          ? `Solicitud guardada, pero ${warningParts.join(' | ')}`
          : shouldSendToAlegra
            ? tipoDocumento === 'orden_servicio'
              ? 'Orden de servicio creada en Alegra y solicitud registrada.'
              : 'Borrador enviado a Alegra y solicitud registrada.'
            : esClienteNuevo
              ? isHackuSAS && !generarLinkPago
                ? 'Solicitud registrada con cliente nuevo. No se envió a Alegra porque el cliente no quedó creado allá (pendiente de aprobación).'
                : 'Solicitud registrada con cliente nuevo (pendiente de aprobación).'
              : 'Solicitud registrada (pendiente de facturación).',
        variant: hasWarning ? 'destructive' : 'default',
      })
      form.reset()
      precargadoCorreoRef.current = ''
      setClientSearch('')
      setOcFile(null)
      setEsClienteNuevo(false)
      setNombreClienteNuevo('')
      setCommissionParticipants([])
      setGenerarLinkPago(false)
      setEsRecurrente(false)
      setDiaRecurrencia(1)
      setDiasVencimiento(30)
      onOpenChange(false)
      onSuccess?.()
    } catch (e) {
      toast({
        title: 'Error',
        description: e instanceof Error ? e.message : 'Error al crear la solicitud',
        variant: 'destructive',
      })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Solicitar Factura</DialogTitle>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(handleSubmit, (errors) => {
            console.error('Form validation errors:', JSON.stringify(errors, null, 2))
            const messages: string[] = []
            for (const [key, val] of Object.entries(errors)) {
              if (val?.message) messages.push(`${key}: ${val.message}`)
              else if (Array.isArray(val)) {
                val.forEach((item: any, i: number) => {
                  if (item) Object.entries(item).forEach(([k, v]: any) => {
                    if (v?.message) messages.push(`Item ${i + 1} ${k}: ${v.message}`)
                  })
                })
              }
            }
            toast({
              title: 'Errores en el formulario',
              description: messages.join('. ') || 'Revisa los campos requeridos',
              variant: 'destructive',
            })
          })} className="space-y-6">
            {/* Link de cobro Stripe */}
            <div className="flex items-center gap-3">
              <Checkbox
                id="generar_link_pago"
                checked={generarLinkPago}
                onCheckedChange={(checked) => setGenerarLinkPago(checked === true)}
              />
              <label htmlFor="generar_link_pago" className="text-sm font-medium cursor-pointer">
                💳 Generar link de cobro (Stripe)
              </label>
            </div>

            {generarLinkPago && (
              <p className="text-xs font-semibold text-blue-600 bg-blue-50 border border-blue-200 rounded-md px-3 py-2">
                Se generará un link de pago en Stripe. No se enviará borrador a Alegra.
              </p>
            )}

            {/* Cliente Nuevo Checkbox */}
            <div className="flex items-center gap-3">
              <Checkbox
                id="cliente_nuevo"
                checked={esClienteNuevo}
                onCheckedChange={(checked) => handleClienteNuevoChange(checked === true)}
              />
              <label htmlFor="cliente_nuevo" className="text-sm font-medium cursor-pointer">
                ¿Es cliente nuevo?
              </label>
            </div>

            {/* Sociedad & Moneda */}
            <div className="grid grid-cols-2 gap-4">
              <FormField
                control={form.control}
                name="sociedad"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Sociedad *</FormLabel>
                    <Select onValueChange={field.onChange} defaultValue={field.value}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Seleccionar sociedad" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {SOCIEDADES.map((s) => (
                          <SelectItem key={s} value={s}>{s}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="moneda"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Moneda *</FormLabel>
                    {/* Controlled: changing the sociedad sets the currency from code. */}
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Moneda" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {MONEDAS.map((m) => (
                          <SelectItem key={m} value={m}>{m}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            {showAlegraOptions && (
              <div>
                <label className="text-sm font-medium">Tipo de documento en Alegra</label>
                <Select value={tipoDocumento} onValueChange={(v) => setTipoDocumento(v as 'factura' | 'orden_servicio')}>
                  <SelectTrigger className="mt-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="factura">Factura (Borrador)</SelectItem>
                    <SelectItem value="orden_servicio">Orden de Servicio (Remisión)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}

            {showAlegraOptions && (
              <p className="text-xs font-semibold text-red-600 bg-red-50 border border-red-200 rounded-md px-3 py-2">
                ⚠️ ATENCIÓN: Se creará {tipoDocumento === 'factura' ? 'un borrador de factura' : 'una orden de servicio'} en Alegra.
              </p>
            )}

            {/* Client Search or New Client Input */}
            {esClienteNuevo ? (
              <div>
                <label className="text-sm font-medium">Cliente nuevo *</label>
                {nombreClienteNuevo ? (
                  <div className="mt-1 rounded-md border px-3 py-2 text-sm">
                    <p className="font-medium">{nombreClienteNuevo}</p>
                    <p className="text-xs text-muted-foreground">
                      {!isSAS
                        ? 'Creado en Clientes.'
                        : isRealAlegraContactId(watchedClientId)
                          ? 'Creado en Clientes y en Alegra.'
                          : 'Creado en Clientes, pero no en Alegra: la solicitud no se enviará a Alegra.'}
                    </p>
                  </div>
                ) : (
                  <Button type="button" variant="outline" className="mt-1 w-full" onClick={() => setShowNewCustomerDialog(true)}>
                    <Plus className="mr-2 h-4 w-4" /> Crear cliente
                  </Button>
                )}
              </div>
            ) : (
              <div className="relative">
                <FormField
                  control={form.control}
                  name="alegra_client_id"
                  render={() => (
                    <FormItem>
                      <FormLabel>{isSAS ? 'Cliente Alegra *' : 'Cliente *'}</FormLabel>
                      <FormControl>
                        <div className="relative">
                          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                          <Input
                            placeholder="Buscar cliente..."
                            value={clientSearch}
                            onChange={(e) => setClientSearch(e.target.value)}
                            className="pl-9"
                          />
                          {clientsLoading && (
                            <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 animate-spin" />
                          )}
                        </div>
                      </FormControl>
                      {showClientResults && (clients.length > 0 || canUseFreeClientName) && (
                        <div className="absolute z-50 w-full mt-1 bg-white border rounded-md shadow-lg max-h-48 overflow-y-auto">
                          {clients.map((client) => (
                            <button
                              key={client.id}
                              type="button"
                              className="w-full text-left px-3 py-2 hover:bg-slate-100 text-sm"
                              onClick={() => handleSelectClient(client)}
                            >
                              {client.name} {isSAS && client.identification ? `- ${client.identification}` : ''}
                            </button>
                          ))}
                          {canUseFreeClientName && (
                            <button
                              type="button"
                              className="w-full text-left px-3 py-2 hover:bg-slate-100 text-sm border-t text-blue-700"
                              onClick={() => handleSelectClient({ id: 'manual', name: clientSearch.trim() })}
                            >
                              <Plus className="inline mr-1 h-3 w-3" />
                              Usar «{clientSearch.trim()}» como cliente
                            </button>
                          )}
                        </div>
                      )}
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            )}

            {/* Billing email (spec 005, US3/FR-007): prefilled when the client is
                picked, editable. Required only when the request goes to Alegra. */}
            <FormField
              control={form.control}
              name="correo_factura"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    Correo de factura electrónica{showAlegraOptions ? ' *' : ''}
                  </FormLabel>
                  <FormControl>
                    <Input type="email" placeholder="correo@cliente.com" {...field} value={field.value ?? ''} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {/* Fechas */}
            <div className="grid grid-cols-2 gap-4">
              <FormField
                control={form.control}
                name="fecha_emision"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Fecha Emisión *</FormLabel>
                    <FormControl>
                      <Input type="date" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <div className="space-y-2">
                <FormField
                  control={form.control}
                  name="fecha_vencimiento"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Fecha Vencimiento *</FormLabel>
                      <FormControl>
                        <Input type="date" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <div className="flex flex-wrap gap-1">
                  {[5, 8, 10, 15, 20, 30, 35, 45].map((days) => (
                    <button
                      key={days}
                      type="button"
                      className="px-2 py-0.5 text-[11px] rounded-md border hover:bg-slate-100 text-muted-foreground"
                      onClick={() => {
                        const emision = form.getValues('fecha_emision')
                        if (emision) {
                          const date = new Date(emision + 'T00:00:00')
                          date.setDate(date.getDate() + days)
                          form.setValue('fecha_vencimiento', date.toISOString().split('T')[0])
                        }
                      }}
                    >
                      {days}d
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Vendedor & Aliado */}
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-sm font-medium">Vendedor / KAM</label>
                <Select
                  value={selectedVendedorNombre}
                  onValueChange={(val) => setSelectedVendedorNombre(val)}
                >
                  <SelectTrigger className="mt-1">
                    <SelectValue placeholder="Seleccionar vendedor" />
                  </SelectTrigger>
                  <SelectContent>
                    {vendedores.map((v) => (
                      <SelectItem key={v.id} value={v.nombre}>
                        {v.nombre} ({v.rol || 'KAM'})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="text-sm font-medium">Aliado / Reseller</label>
                <Select
                  value={selectedAliado?.id || '__none__'}
                  onValueChange={(val) => {
                    if (val === '__none__') {
                      setSelectedAliado(null)
                      return
                    }
                    const aliado = aliados.find((a: any) => a.id === val)
                    setSelectedAliado(aliado || null)
                    // Auto-add aliado as commission participant
                    if (aliado && !commissionParticipants.some(p => p.beneficiario_nombre === aliado.nombre)) {
                      setCommissionParticipants(prev => [...prev, {
                        beneficiario_nombre: aliado.nombre,
                        rol: 'aliado',
                        porcentaje: aliado.porcentaje_comision || 5,
                      }])
                    }
                  }}
                >
                  <SelectTrigger className="mt-1">
                    <SelectValue placeholder="Sin aliado" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">Sin aliado</SelectItem>
                    {aliados.map((a: any) => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.nombre} ({a.porcentaje_comision || 0}%)
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Cliente nuevo → origen del negocio (comisión por canal).
                Solo aparece cuando "¿Es cliente nuevo?" está marcado. La tasa la
                resuelve el servidor: hackÜ 20% / Hunter 25%, +10% si 6+ meses
                (recurrente); one-time 10%/15%. No hay % editable (FR-015). */}
            {esClienteNuevo && (
              <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 space-y-2">
                <p className="text-sm font-medium">Origen del negocio (cliente nuevo)</p>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-medium">Canal de origen *</label>
                    <Select value={canalOrigen} onValueChange={(val) => setCanalOrigen(val as 'hacku' | 'hunter')}>
                      <SelectTrigger className="mt-1 h-8"><SelectValue placeholder="Seleccionar canal..." /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="hacku">Traído por hackÜ (20%)</SelectItem>
                        <SelectItem value="hunter">Traído por Hunter (25%)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <label className="text-xs font-medium">Meses facturados</label>
                    <Input
                      type="number" min="1" step="1"
                      value={mesesFacturados}
                      onChange={(e) => setMesesFacturados(e.target.value === '' ? '' : parseInt(e.target.value, 10) || '')}
                      placeholder="Ej. 12"
                      className="mt-1 h-8"
                    />
                    <p className="text-[11px] text-muted-foreground mt-1">6+ meses sube la comisión a 30%/35%.</p>
                  </div>
                </div>
              </div>
            )}

            <Separator />

            {/* Items Section */}
            <div>
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold">Items de Factura</h3>
                <Button type="button" variant="outline" size="sm" onClick={handleAddItem}>
                  <Plus className="mr-1 h-4 w-4" />
                  Agregar Item
                </Button>
              </div>

              {fields.length === 0 && (
                <p className="text-sm text-muted-foreground text-center py-4">
                  No hay items. Haz clic en &quot;Agregar Item&quot; para comenzar.
                </p>
              )}

              {fields.map((field, index) => (
                <div key={field.id} className="border rounded-lg p-4 mb-3 space-y-3">
                  {/* Item select with search */}
                  <div>
                    <label className="text-xs font-medium">Item</label>
                    <div className="mt-1">
                      <ItemSearchSelect
                        items={availableItems}
                        value={watchedItems?.[index]?.alegra_item_id || ''}
                        onSelect={(val) => handleSelectItem(index, val)}
                        loading={!itemsLoaded}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-5 gap-3 items-end">
                    <FormField
                      control={form.control}
                      name={`items.${index}.quantity`}
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-xs">Cantidad</FormLabel>
                          <FormControl>
                            <Input type="number" min="1" step="1" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name={`items.${index}.price`}
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-xs">Precio</FormLabel>
                          <FormControl>
                            <Input type="number" min="0" step="0.01" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name={`items.${index}.discount`}
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-xs">Descuento %</FormLabel>
                          <FormControl>
                            <Input type="number" min="0" max="100" step="0.01" {...field} value={field.value ?? 0} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <div>
                      <p className="text-xs text-muted-foreground mb-1">Subtotal</p>
                      <p className="text-sm font-medium h-10 flex items-center">
                        {new Intl.NumberFormat('es-CO', { minimumFractionDigits: 2 }).format(
                          calculateSubtotal(watchedItems?.[index] || { quantity: 0, price: 0 })
                        )}
                      </p>
                    </div>
                    <div className="flex justify-end">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="text-red-500 hover:text-red-700"
                        onClick={() => remove(index)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                  {/* Item description + costo directo */}
                  <div className="flex gap-2">
                    <FormField
                      control={form.control}
                      name={`items.${index}.description`}
                      render={({ field }) => (
                        <FormItem className="flex-1">
                          <FormControl>
                            <Input placeholder="Comentarios del item..." {...field} value={field.value ?? ''} className="text-xs h-8" />
                          </FormControl>
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name={`items.${index}.costo_directo`}
                      render={({ field }) => (
                        <FormItem className="w-32">
                          <FormControl>
                            <Input type="number" min="0" step="0.01" placeholder="Costo directo" {...field} value={field.value ?? ''} className="text-xs h-8" />
                          </FormControl>
                        </FormItem>
                      )}
                    />
                  </div>
                  {/* Tipo de negocio por ítem (spec 002) — solo para cliente nuevo:
                      one-time comisiona 10/15% (+3% proyecto corto) en vez de 20/25%. */}
                  {esClienteNuevo && (
                    <div className="flex items-center gap-3 bg-amber-50/60 border border-amber-100 rounded-md px-2 py-1.5">
                      <div className="flex items-center gap-2">
                        <label className="text-[11px] font-medium text-amber-900">Tipo de negocio</label>
                        <Select
                          value={watchedItems?.[index]?.tipo_negocio || 'recurrente'}
                          onValueChange={(val) => form.setValue(`items.${index}.tipo_negocio`, val as 'recurrente' | 'one_time')}
                        >
                          <SelectTrigger className="h-7 w-40 text-xs"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="recurrente">Recurrente (20/25%)</SelectItem>
                            <SelectItem value="one_time">One-time (10/15%)</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      {watchedItems?.[index]?.tipo_negocio === 'one_time' && (
                        <div className="flex items-center gap-1.5">
                          <Checkbox
                            id={`proyecto_corto_${index}`}
                            checked={!!watchedItems?.[index]?.proyecto_corto_hunter}
                            onCheckedChange={(checked) => form.setValue(`items.${index}.proyecto_corto_hunter`, checked === true)}
                          />
                          <label htmlFor={`proyecto_corto_${index}`} className="text-[11px] text-amber-900 cursor-pointer">
                            Proyecto corto (Hunter) +3%
                          </label>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}

              {fields.length > 0 && (
                <FormField
                  control={form.control}
                  name="items"
                  render={() => (
                    <FormItem>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}
            </div>

            {/* Totals */}
            {fields.length > 0 && (
              <div className="bg-slate-50 rounded-lg p-4 space-y-1">
                <div className="flex justify-between text-sm">
                  <span>Total ({watchedMoneda})</span>
                  <span className="font-semibold">
                    {new Intl.NumberFormat('es-CO', { minimumFractionDigits: 2 }).format(grandTotal)}
                  </span>
                </div>
                {totalUSD !== null && watchedMoneda !== 'USD' && (
                  <div className="flex justify-between text-sm text-muted-foreground">
                    <span>Total USD (estimado)</span>
                    <span>{new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(totalUSD)}</span>
                  </div>
                )}
                {exchangeRateInfo && (
                  <p className="text-xs text-muted-foreground">{exchangeRateInfo}</p>
                )}
              </div>
            )}

            {/* Commission Participants */}
            {fields.length > 0 && (
              <div className="bg-blue-50 rounded-lg p-4">
                <CommissionParticipantsEditor
                  vendedores={vendedores}
                  participants={commissionParticipants}
                  onChange={setCommissionParticipants}
                />
                {/* Item-level commission preview */}
                {itemCommissionPreview.length > 0 && (
                  <div className="mt-3 border-t border-blue-200 pt-3">
                    <p className="text-xs font-semibold text-blue-800 mb-2">Desglose de comisiones por item</p>
                    <div className="space-y-2">
                      {/* Group by item */}
                      {Array.from(new Set(itemCommissionPreview.map((c: any) => c.alegra_item_id))).map(itemId => {
                        const itemComms = itemCommissionPreview.filter((c: any) => c.alegra_item_id === itemId)
                        const firstComm = itemComms[0]
                        const itemTotalLocal = itemComms.reduce((sum: number, c: any) => sum + (c.monto_comision_local || 0), 0)
                        const itemTotalUSD = itemComms.reduce((sum: number, c: any) => sum + c.monto_comision_usd, 0)
                        return (
                          <div key={itemId} className="bg-white/60 rounded p-2">
                            <div className="flex justify-between items-center mb-1">
                              <span className="text-xs font-medium text-blue-900">{firstComm.item_nombre}</span>
                              <span className="text-[10px] text-blue-600">
                                {firstComm.item_cantidad}x {new Intl.NumberFormat('es-CO').format(firstComm.item_precio)} = {new Intl.NumberFormat('es-CO').format(firstComm.item_subtotal)} {watchedMoneda}
                              </span>
                            </div>
                            {itemComms.map((c: any, i: number) => (
                              <div key={i} className="flex justify-between text-[11px] pl-2">
                                <span className="text-slate-600">{c.beneficiario_nombre} ({c.rol}) — reparto {c.share_reparto ?? 100}% de {c.porcentaje}%</span>
                                <span className="font-medium text-green-700">
                                  {new Intl.NumberFormat('es-CO').format(c.monto_comision_local)} {watchedMoneda}
                                  {watchedMoneda !== 'USD' && (
                                    <span className="text-slate-400 ml-1">(~{new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(c.monto_comision_usd)})</span>
                                  )}
                                </span>
                              </div>
                            ))}
                            <div className="flex justify-end text-[10px] text-blue-700 font-semibold mt-0.5">
                              Subtotal: {new Intl.NumberFormat('es-CO').format(itemTotalLocal)} {watchedMoneda}
                              {watchedMoneda !== 'USD' && ` (~${new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(itemTotalUSD)})`}
                            </div>
                          </div>
                        )
                      })}
                      {/* Grand total */}
                      <div className="flex justify-between items-center pt-2 border-t border-blue-200">
                        <span className="text-xs font-bold text-blue-900">Total comisiones</span>
                        <div className="text-right">
                          <span className="text-sm font-bold text-green-700">
                            {new Intl.NumberFormat('es-CO').format(
                              itemCommissionPreview.reduce((sum: number, c: any) => sum + (c.monto_comision_local || 0), 0)
                            )} {watchedMoneda}
                          </span>
                          {watchedMoneda !== 'USD' && (
                            <span className="text-xs text-slate-500 ml-2">
                              (~{new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(
                                itemCommissionPreview.reduce((sum: number, c: any) => sum + c.monto_comision_usd, 0)
                              )})
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
                {/* Fallback: sin desglose por item aún, solo mostramos el reparto.
                    El monto se calcula al resolver la tasa del item (no se puede
                    inferir aquí sin tasa), así que no mostramos pesos fabricados. */}
                {itemCommissionPreview.length === 0 && commissionParticipants.length > 0 && grandTotal > 0 && (
                  <div className="mt-2 space-y-1">
                    {commissionParticipants.filter(p => p.beneficiario_nombre && p.porcentaje > 0).map((p, i) => (
                      <div key={i} className="flex justify-between text-xs">
                        <span>{p.beneficiario_nombre} ({p.rol})</span>
                        <span className="font-medium text-slate-500">reparto {p.porcentaje}%</span>
                      </div>
                    ))}
                    <p className="text-[10px] text-muted-foreground">Selecciona items con comisión configurada para ver los montos.</p>
                  </div>
                )}
              </div>
            )}

            <Separator />

            {/* OC Section */}
            <div className="grid grid-cols-2 gap-4">
              <FormField
                control={form.control}
                name="oc_numero"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>N° Orden de Compra</FormLabel>
                    <FormControl>
                      <Input placeholder="Ej: OC-2024-001" {...field} value={field.value ?? ''} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <div>
                <label className="text-sm font-medium">Archivo OC</label>
                <Input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg"
                  className="mt-2"
                  onChange={(e) => setOcFile(e.target.files?.[0] || null)}
                />
                {ocFile && (
                  <p className="text-xs text-muted-foreground mt-1">{ocFile.name}</p>
                )}
              </div>
            </div>

            {/* Observaciones & Anotaciones */}
            <FormField
              control={form.control}
              name="observaciones"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    Observaciones
                    {hasItemNuevo && <span className="text-red-600 ml-1">* (obligatorio - detallar items nuevos)</span>}
                  </FormLabel>
                  <FormControl>
                    <Textarea
                      placeholder={hasItemNuevo ? "OBLIGATORIO: Detalla los items nuevos que no existen en Alegra..." : "Observaciones internas..."}
                      rows={hasItemNuevo ? 4 : 2}
                      {...field}
                      value={field.value ?? ''}
                      className={hasItemNuevo && !field.value ? 'border-red-400 bg-red-50' : ''}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            {showAlegraOptions && (
              <FormField
                control={form.control}
                name="anotaciones"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Anotaciones (para el PDF de Alegra)</FormLabel>
                    <FormControl>
                      <Textarea
                        placeholder="Notas que aparecerán en la factura..."
                        rows={2}
                        {...field}
                        value={field.value ?? ''}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}

            <Separator />

            {/* Diferido Section - NO viaja a Alegra, solo queda en la app */}
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <Checkbox
                  id="es_diferido"
                  checked={esDiferido}
                  onCheckedChange={(checked) => setEsDiferido(checked === true)}
                />
                <label htmlFor="es_diferido" className="text-sm font-medium cursor-pointer">
                  ¿Es diferido? (pago en cuotas)
                </label>
                <span className="text-xs text-muted-foreground">(no viaja a Alegra)</span>
              </div>

              {esDiferido && (
                <div className="space-y-3 pl-7">
                  <div className="flex items-center gap-3">
                    <label className="text-sm font-medium whitespace-nowrap">N° de cuotas (meses)</label>
                    <Input
                      type="number"
                      min="1"
                      max="36"
                      value={numeroCuotas}
                      onChange={(e) => setNumeroCuotas(parseInt(e.target.value) || 1)}
                      className="w-24"
                    />
                  </div>

                  {cuotas.length > 0 && (
                    <div className="border rounded-lg overflow-hidden">
                      <div className="grid grid-cols-3 gap-0 bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-600">
                        <span>Mes</span>
                        <span className="text-right">Monto ({watchedMoneda})</span>
                        {watchedMoneda !== 'USD' && totalUSD !== null && (
                          <span className="text-right">Monto USD</span>
                        )}
                      </div>
                      {cuotas.map((cuota, i) => {
                        const cuotaUSD = watchedMoneda !== 'USD' && totalUSD !== null && grandTotal > 0
                          ? Math.round((cuota.monto / grandTotal) * totalUSD * 100) / 100
                          : null
                        return (
                          <div key={i} className={`grid ${watchedMoneda !== 'USD' && totalUSD !== null ? 'grid-cols-3' : 'grid-cols-2'} gap-0 px-3 py-2 border-t items-center`}>
                            <span className="text-sm">{cuota.mes}</span>
                            <Input
                              type="number"
                              min="0"
                              step="0.01"
                              value={cuota.monto}
                              onChange={(e) => {
                                const newCuotas = [...cuotas]
                                newCuotas[i] = { ...newCuotas[i], monto: parseFloat(e.target.value) || 0 }
                                setCuotas(newCuotas)
                              }}
                              className="h-8 text-right text-sm"
                            />
                            {cuotaUSD !== null && (
                              <span className="text-sm text-muted-foreground text-right">
                                {new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cuotaUSD)}
                              </span>
                            )}
                          </div>
                        )
                      })}
                      <div className={`grid ${watchedMoneda !== 'USD' && totalUSD !== null ? 'grid-cols-3' : 'grid-cols-2'} gap-0 px-3 py-2 border-t bg-slate-50`}>
                        <span className="text-sm font-semibold">Total cuotas</span>
                        <span className="text-sm font-semibold text-right">
                          {new Intl.NumberFormat('es-CO', { minimumFractionDigits: 2 }).format(
                            cuotas.reduce((sum, c) => sum + c.monto, 0)
                          )}
                        </span>
                        {watchedMoneda !== 'USD' && totalUSD !== null && (
                          <span className="text-sm font-semibold text-right">
                            {new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(totalUSD)}
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            <Separator />

            {/* Recurrente */}
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <Checkbox
                  id="es_recurrente"
                  checked={esRecurrente}
                  onCheckedChange={(checked) => setEsRecurrente(checked === true)}
                />
                <label htmlFor="es_recurrente" className="text-sm font-medium cursor-pointer">
                  ¿Es recurrente? (se crea automáticamente cada mes)
                </label>
              </div>

              {esRecurrente && (
                <div className="pl-7 space-y-3">
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="text-sm font-medium">Día del mes</label>
                      <Input
                        type="number"
                        min="1"
                        max="28"
                        value={diaRecurrencia}
                        onChange={(e) => setDiaRecurrencia(parseInt(e.target.value) || 1)}
                        className="mt-1"
                      />
                      <p className="text-[10px] text-muted-foreground mt-1">Se creará automáticamente este día cada mes (1-28)</p>
                    </div>
                    <div>
                      <label className="text-sm font-medium">Días para vencimiento</label>
                      <Input
                        type="number"
                        min="1"
                        max="90"
                        value={diasVencimiento}
                        onChange={(e) => setDiasVencimiento(parseInt(e.target.value) || 30)}
                        className="mt-1"
                      />
                      <p className="text-[10px] text-muted-foreground mt-1">Días después de emisión para el vencimiento</p>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Submit */}
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Crear Solicitud
              </Button>
            </div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
    <CustomerFormDialog
      open={showNewCustomerDialog}
      onOpenChange={handleNewCustomerDialogChange}
      customer={null}
      defaults={{ sociedad_cliente: watchedSociedad }}
      onSaved={handleNewCustomerSaved}
    />
    </>
  )
}
