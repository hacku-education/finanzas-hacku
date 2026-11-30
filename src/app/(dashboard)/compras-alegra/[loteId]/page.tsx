import { notFound } from 'next/navigation'
import { getBatch } from '@/actions/purchase-documents.actions'
import { BatchDetailClient } from '@/components/compras-alegra/batch-detail-client'

// Las server actions invocadas desde esta página (extracción con IA + Alegra) pueden tardar.
export const maxDuration = 60

export const metadata = {
  title: 'Lote de Documentos Soporte',
}

export default async function BatchPage({ params }: { params: { loteId: string } }) {
  const batch = await getBatch(params.loteId)
  if (!batch) notFound()
  return <BatchDetailClient batch={batch} />
}
