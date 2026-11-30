import type { PurchaseDocEstado } from './types'

/** Etiqueta y estilo (clases Tailwind) por estado, para la UI. */
export const ESTADO_UI: Record<PurchaseDocEstado, { label: string; className: string }> = {
  uploaded: { label: 'Subido', className: 'bg-slate-100 text-slate-700' },
  extracting: { label: 'Extrayendo', className: 'bg-blue-100 text-blue-700' },
  needs_review: { label: 'Revisar', className: 'bg-amber-100 text-amber-800' },
  needs_provider: { label: 'Falta proveedor', className: 'bg-orange-100 text-orange-800' },
  ready: { label: 'Listo', className: 'bg-emerald-100 text-emerald-800' },
  processing: { label: 'Generando', className: 'bg-blue-100 text-blue-700' },
  error: { label: 'Error', className: 'bg-red-100 text-red-700' },
  created: { label: 'DS creado', className: 'bg-green-600 text-white' },
  stamped: { label: 'Sellado DIAN', className: 'bg-green-800 text-white' },
  duplicate: { label: 'Duplicado', className: 'bg-slate-200 text-slate-600' },
  not_receipt: { label: 'No es recibo', className: 'bg-slate-200 text-slate-600' },
  manual: { label: 'DS manual', className: 'bg-purple-100 text-purple-800' },
  excluded: { label: 'Excluido', className: 'bg-slate-200 text-slate-500 line-through' },
}

/** Orden de los filtros/contadores en la UI. */
export const ESTADO_ORDER: PurchaseDocEstado[] = [
  'ready',
  'needs_review',
  'needs_provider',
  'error',
  'uploaded',
  'extracting',
  'processing',
  'created',
  'stamped',
  'manual',
  'duplicate',
  'not_receipt',
  'excluded',
]

/** Estados desde los que se puede (re)extraer con IA. */
export const EXTRACTABLE: PurchaseDocEstado[] = [
  'uploaded',
  'error',
  'needs_review',
  'needs_provider',
  'ready',
  'manual',
  'not_receipt',
]

/** Estados que se pueden re-resolver sin volver a llamar a la IA. */
export const RESOLVABLE: PurchaseDocEstado[] = ['needs_review', 'needs_provider', 'ready', 'error', 'manual']

/** Estados en los que se pueden corregir los datos del recibo. */
export const EDITABLE: PurchaseDocEstado[] = ['needs_review', 'needs_provider', 'ready', 'error', 'manual']

/** Estados que se pueden excluir del lote (no en curso ni ya creados en Alegra). */
export const EXCLUDABLE: PurchaseDocEstado[] = [
  'uploaded',
  'needs_review',
  'needs_provider',
  'ready',
  'error',
  'manual',
  'not_receipt',
  'duplicate',
]
