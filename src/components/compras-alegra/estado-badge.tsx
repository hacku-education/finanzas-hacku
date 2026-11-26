import { cn } from '@/lib/utils'
import { ESTADO_UI } from '@/lib/purchase-docs/estados'
import type { PurchaseDocEstado } from '@/lib/purchase-docs/types'

export function EstadoBadge({
  estado,
  count,
  className,
}: {
  estado: PurchaseDocEstado
  count?: number
  className?: string
}) {
  const ui = ESTADO_UI[estado]
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium',
        ui.className,
        className
      )}
    >
      {ui.label}
      {count != null && <span className="opacity-80">{count}</span>}
    </span>
  )
}
