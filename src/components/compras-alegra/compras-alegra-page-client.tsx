'use client'

import { useState } from 'react'
import { PageHeader } from '@/components/shared/page-header'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { BatchesPanel } from './batches-panel'
import { ConfigPanel } from './config-panel'

export function ComprasAlegraPageClient() {
  const [tab, setTab] = useState('lotes')

  return (
    <div>
      <PageHeader
        title="Documentos Soporte"
        description="Recibos de proveedores del exterior → Documento Soporte + Comprobante de Egreso en Alegra"
      />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="lotes">Lotes</TabsTrigger>
          <TabsTrigger value="configuracion">Configuración</TabsTrigger>
        </TabsList>

        <TabsContent value="lotes" className="mt-4">
          <BatchesPanel />
        </TabsContent>

        <TabsContent value="configuracion" className="mt-4">
          {/* Se monta solo al abrir la pestaña para no consultar Alegra innecesariamente */}
          {tab === 'configuracion' && <ConfigPanel />}
        </TabsContent>
      </Tabs>
    </div>
  )
}
