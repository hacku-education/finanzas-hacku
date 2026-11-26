'use client'

import { useEffect, useState } from 'react'
import { AlertCircle } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import {
  getAlegraAccountOptions,
  getAlegraProviderOptions,
  type AlegraAccountOption,
  type AlegraProviderOption,
} from '@/actions/purchase-config.actions'
import { PaymentCardsManager } from './payment-cards-manager'
import { VendorRulesManager } from './vendor-rules-manager'

/**
 * Configuración de Documentos Soporte (US7): tarjetas y reglas por proveedor.
 * Carga una sola vez los proveedores y cuentas de Alegra para los selectores.
 */
export function ConfigPanel() {
  const [providers, setProviders] = useState<AlegraProviderOption[]>([])
  const [accounts, setAccounts] = useState<AlegraAccountOption[]>([])
  const [loading, setLoading] = useState(true)
  const [alegraError, setAlegraError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    Promise.allSettled([getAlegraProviderOptions(), getAlegraAccountOptions()]).then(([p, a]) => {
      if (cancelled) return
      if (p.status === 'fulfilled') setProviders(p.value)
      if (a.status === 'fulfilled') setAccounts(a.value)
      const failed = [p, a].find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined
      if (failed) setAlegraError(failed.reason instanceof Error ? failed.reason.message : String(failed.reason))
      setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <div className="space-y-8">
      {alegraError && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>No se pudo consultar Alegra</AlertTitle>
          <AlertDescription>
            Los selectores de proveedor y cuenta no estarán disponibles. Detalle: {alegraError}
          </AlertDescription>
        </Alert>
      )}

      <PaymentCardsManager accounts={accounts} loadingAlegra={loading} />
      <VendorRulesManager providers={providers} loadingAlegra={loading} />
    </div>
  )
}
